import assert from "node:assert/strict";
import test from "node:test";
import { PendingWorkouts } from "../src/domain/PendingWorkouts";
import type { Workout } from "../src/lib/types";
import { ApiError } from "../src/services/ApiClient";

const mine: Workout = { id: "original", revision: 1, date: "2026-11-02", name: "Спина", notes: "моя правка", duration: 71,
  exercises: [{ exerciseId: "bench", sets: [{ id: "s", done: true, warmup: false, weight: 67.5, reps: 6, rir: 2 }] }] };
const remote = { ...mine, revision: 2, notes: "серверная правка", duration: 48 };
const denied = (current: Workout | null) => async () => { throw new ApiError("Конфликт", 409, { current }); };
const unexpected = () => assert.fail("неожиданный вызов");
function memory() {
  const data = new Map<string, string>();
  const faults = { read: false, write: false };
  const storage = { getItem(key: string) { if (faults.read) throw Error(); return data.get(key) ?? null; },
    setItem(key: string, value: string) { if (faults.write) throw Error(); data.set(key, value); },
    removeItem(key: string) { if (faults.write) throw Error(); data.delete(key); } };
  const open = (id = "alice") => new PendingWorkouts(() => storage, id);
  return { open, faults };
}

test("409 survives reload, is linked to exactly one edit, and is never blindly retried", async () => {
  const { open } = memory();
  const q = open();
  q.add(mine);
  q.add({ ...mine, id: "other" });
  const ok: string[] = [];
  await q.send(async (w) => w.id === mine.id ? denied(remote)() : w, (w) => ok.push(w.id));
  assert.deepEqual(ok, ["other"]);
  const [item] = open().list();
  assert.deepEqual(item.workout, mine);
  assert.deepEqual(item.conflict?.current, remote);
  assert.deepEqual(open("bob").list(), []);
  await open().send(unexpected, unexpected, true);
  assert.equal(open().resolve(item, "server"), "saved");
  assert.equal(open().resolve(item, "copy"), "stale");
  assert.deepEqual(open().list(), []);
});

for (const current of [remote, null]) test(`copy from ${current ? "updated" : "deleted"} record is durable before sending, retries identical PUT after lost response`, async () => {
  const { open, faults } = memory();
  const q = open();
  q.add(mine);
  await q.send(denied(current), unexpected);
  const original = open().list()[0];
  assert.deepEqual(original.conflict?.current, current);
  faults.write = true;
  assert.equal(open().resolve(original, "copy"), "failed");
  assert.equal(open().resolve(original, "server"), "failed");
  assert.deepEqual(open().list(), [original]);
  faults.write = false;
  assert.equal(open().resolve(original, "copy"), "saved");
  assert.equal(open().resolve(original, "copy"), "stale");
  const [copy] = open().list();
  assert.notEqual(copy.workout.id, mine.id);
  assert.deepEqual(copy.workout, { ...mine, id: original.conflict!.copyId, revision: 0, name: "Спина (копия)", createdAt: original.queuedAt });
  const bodies: Workout[] = [];
  await open().send(async (w) => { bodies.push(w); throw new TypeError("lost response"); }, unexpected);
  assert.deepEqual(open().list(), [copy]);
  // Even a lost local acknowledgement after a committed PUT must not invent another request body.
  faults.write = true;
  const failure = await open().send(async (w) => { bodies.push(w); return { ...w, revision: 1 }; }, unexpected);
  assert.equal(failure.storageError, true);
  assert.deepEqual(open().list(), [copy]);
  faults.write = false;
  const ack: Workout[] = [];
  await open().send(async (w) => { bodies.push(w); return { ...w, revision: 1 }; }, (w) => ack.push(w));
  assert.deepEqual(bodies, [copy.workout, copy.workout, copy.workout]);
  assert.equal(ack.length, 1);
  assert.deepEqual(open().list(), []);
  await open().send(unexpected, unexpected);
});

test("an explicitly deleted server record can be kept deleted without PUT; missing current is not deletion", async () => {
  const q = memory().open(); q.add(mine);
  await q.send(async () => { throw new ApiError("409", 409, {}); }, unexpected);
  assert.equal(q.list()[0].conflict, undefined);
  await q.send(denied(null), unexpected, true);
  assert.equal(q.list()[0].conflict?.current, null);
  assert.equal(q.resolve(q.list()[0], "server"), "saved");
  await q.send(unexpected, unexpected, true);
});

test("a late 409 or stale dialog cannot change a newer edit, and read failures cannot erase the queue", async () => {
  const { open, faults } = memory(); const q = open(); const now = new Date();
  q.add(mine, now);
  const newer = { ...mine, notes: "более свежая" };
  await q.send(async () => { open().add(newer, now); return denied(remote)(); }, unexpected);
  assert.equal(q.list()[0].conflict, undefined);
  await q.send(denied(remote), unexpected);
  const stale = q.list()[0];
  assert.equal(open().add(mine, now), false);
  assert.equal(open().remove(mine.id, stale.queuedAt), "stale");
  assert.deepEqual(open().list(), [stale]);
  assert.equal(open().resolve(stale, "server"), "saved");
  open().add(mine, now);
  assert.equal(q.resolve(stale, "server"), "stale");
  faults.read = true; assert.equal(open().add(newer), false);
  assert.equal(open().resolve(stale, "copy"), "failed");
  faults.read = false; assert.deepEqual(q.list()[0].workout, mine);
});
