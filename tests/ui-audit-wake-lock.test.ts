import assert from "node:assert/strict";
import { test } from "node:test";
import { startWakeLockSession } from "../src/hooks/useWakeLock";

function setup() {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const visibility = (state: DocumentVisibilityState) => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  const locks: Array<ReturnType<typeof makeLock>> = [];
  function makeLock() {
    const lock = Object.assign(new EventTarget(), {
      released: false,
      async release() {
        this.released = true;
        lock.dispatchEvent(new Event("release"));
      },
    });
    let grant!: () => void;
    const request = new Promise<typeof lock>((resolve) => { grant = () => resolve(lock); });
    return { lock, request, grant };
  }
  let active = false;
  const stop = startWakeLockSession(page, () => {
    const entry = makeLock();
    locks.push(entry);
    return entry.request;
  }, (value) => { active = value; });
  return { visibility, locks, stop, active: () => active };
}

test("Repeated foreground notifications do not leak screen locks during or after acquisition", async () => {
  const { visibility, locks, stop, active } = setup();
  visibility("visible");
  assert.equal(locks.length, 1);
  locks[0].grant();
  await locks[0].request;
  visibility("visible");
  assert.equal(locks.length, 1);
  assert.equal(active(), true);
  stop();
  assert.equal(locks[0].lock.released, true);
  assert.equal(active(), false);
  visibility("visible");
  assert.equal(locks.length, 1);
});

test("A late wake lock cannot supersede the current session or survive workout exit", async () => {
  const { visibility, locks, stop, active } = setup();
  visibility("hidden");
  visibility("visible");
  locks[1].grant();
  await locks[1].request;
  locks[0].grant();
  await locks[0].request;
  assert.equal(locks[0].lock.released, true);
  assert.equal(locks[1].lock.released, false);
  assert.equal(active(), true);
  visibility("hidden");
  assert.equal(locks[1].lock.released, true);
  visibility("visible");
  stop();
  locks[2].grant();
  await locks[2].request;
  assert.equal(locks[2].lock.released, true);
  assert.equal(active(), false);
});
