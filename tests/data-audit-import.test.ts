import test from "node:test";
import assert from "node:assert/strict";
import { canonicalHash } from "../server/ImportReceiptService";
import { MachineRegistry } from "../src/domain/MachineRegistry";
import type { MachineInstance, ProductData, Workout } from "../src/lib/types";
import { setup } from "./fixtures/api";

function session(id: string, machine?: MachineInstance) {
  return {
    sourceKey: "tyaga|" + id, name: "Тренировка " + id, date: "2025-01-31",
    duration: 30, notes: "", timeZone: "UTC",
    exercises: [{
      exerciseId: "row", sourceName: "Тяга", type: "reps", catalogRevision: 3,
      ...(machine ? { machineInstanceId: machine.id, machineSnapshot: machine } : {}),
      sets: [{ weight: 30, reps: 8, rir: 2, done: true, warmup: false }],
    }],
  };
}

function stations() {
  const first = MachineRegistry.create();
  first.model.model = "Ряд 100";
  first.nickname = "У двери";
  const second = { ...first, id: crypto.randomUUID(), nickname: "У окна" };
  return [first, second];
}

async function splitRun(workouts: ReturnType<typeof session>[]) {
  const hash = (entries: typeof workouts) =>
    canonicalHash({ format: "tyaga", workouts: entries, replace: false });
  const run = {
    format: "tyaga", runId: crypto.randomUUID(),
    manifestHash: await hash(workouts), parts: workouts.length,
  };
  const chunks = await Promise.all(workouts.map(async (workout, part) => ({
    ...run, part, totalWorkouts: workouts.length, workouts: [workout],
    chunkHash: await hash([workout]),
  })));
  return { chunks, finalize: { ...run, finalize: true } };
}

test("a shorter finalize request cannot publish a prefix of a staged import", async () => {
  const { call } = await setup();
  const post = (body: unknown) => call("a", "/api/import", "POST", body);
  const { chunks, finalize } = await splitRun(["a", "b", "c"].map((id) => session(id)));
  for (const chunk of chunks.slice(0, 2)) assert.equal((await post(chunk)).status, 200);
  assert.equal((await post({ ...finalize, parts: 2 })).status, 400);
  assert.equal((await call<{ workouts: Workout[] }>("a", "/api/data")).data.workouts.length, 0);
  assert.equal((await post(chunks[2])).status, 200);
  assert.equal((await post(finalize)).data.imported, 3);
  assert.equal((await post(finalize)).data.imported, 3);
  assert.equal((await call<{ workouts: Workout[] }>("a", "/api/data")).data.workouts.length, 3);
});

test("two imported stations may share an immutable machine model", async () => {
  const { call, db } = await setup();
  const machines = stations();
  const workouts = machines.map((m) => session(m.id, m));
  const result = await call("a", "/api/import", "POST", { format: "tyaga", workouts });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.imported, 2);
  assert.equal(db.exec("SELECT count(*) FROM machine_models")[0].values[0][0], 1);
  const product = (await call<ProductData>("a", "/api/product")).data;
  assert.deepEqual(product.machines?.map((m) => m.id).sort(), machines.map((m) => m.id).sort());
});

test("conflicting descriptions of a shared machine model never enter the registry", async () => {
  const { call } = await setup();
  const [a, b] = stations();
  b.model = { ...b.model, model: "Другая модель" };
  const { chunks } = await splitRun([session("a", a), session("b", b)]);
  const post = (body: unknown) => call("a", "/api/import", "POST", body);
  assert.equal((await post({ format: "tyaga", workouts: [session("a", a), session("b", b)], dryRun: true })).status, 400);
  assert.equal((await post(chunks[0])).status, 200);
  assert.equal((await post(chunks[1])).status, 400);
  assert.equal((await call<ProductData>("a", "/api/product")).data.machines?.length, 0);
});

test("a backup with contradictory model data is rejected before restoring metadata", async () => {
  const { call } = await setup();
  const [a, b] = stations();
  b.model = { ...a.model, manufacturer: "Разные данные" };
  const result = await call("a", "/api/import/metadata", "POST", { kind: "machines", items: [a, b] });
  assert.equal(result.status, 400);
  assert.equal((await call<ProductData>("a", "/api/product")).data.machines?.length, 0);
});

test("finalization also checks the declared source workout count, not just part numbers", async () => {
  const { call } = await setup();
  const post = (body: unknown) => call("a", "/api/import", "POST", body);
  const { chunks, finalize } = await splitRun([session("a"), session("b")]);
  for (const chunk of chunks) assert.equal((await post({ ...chunk, totalWorkouts: 3 })).status, 200);
  assert.equal((await post(finalize)).status, 400);
  assert.equal((await call<{ workouts: Workout[] }>("a", "/api/data")).data.workouts.length, 0);
});
