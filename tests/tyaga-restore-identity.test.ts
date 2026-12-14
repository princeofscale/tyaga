import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import initSqlJs from "sql.js";
import { HistoryImportService } from "../server/HistoryImportService";
import { PersonalExerciseFactory } from "../server/PersonalExerciseFactory";
import { ImportReceiptService } from "../server/ImportReceiptService";
import { SyncService, type SyncDoc } from "../server/SyncService";
import { LocalD1 } from "../src/device/LocalD1";
import { WorkoutImport } from "../src/domain/WorkoutImport";
import { RestorePlan } from "../src/domain/RestorePlan";
import { ImportService } from "../src/services/ImportService";
import { makeWorkout, type Workout } from "../src/lib/model";

async function journal(t: import("node:test").TestContext, owner: string) {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  t.after(() => raw.close());
  raw.exec("PRAGMA foreign_keys=ON");
  for (const file of (await readdir("drizzle")).filter((f) => f.endsWith(".sql")).sort())
    raw.exec(await readFile(`drizzle/${file}`, "utf8"));
  const db = new LocalD1(raw) as unknown as D1Database;
  return { db, sync: new SyncService(db, owner), history: new HistoryImportService(db, owner),
    receipts: new ImportReceiptService(db, owner),
    async all() {
      const rows = await db.prepare("SELECT payload FROM workouts WHERE owner_id=? ORDER BY id").bind(owner).all<{payload: string}>();
      return rows.results.map((r) => JSON.parse(r.payload) as Workout);
    } };
}
function workout(id = "source-workout") {
  const w = makeWorkout(["bench"], [], "UTC");
  w.id = id;
  w.date = "2025-01-21";
  w.name = "Жим";
  w.notes = "Из файла";
  w.exercises[0].sets = [{ id: "source-set", weight: 85, reps: 8, rir: 2, done: true, warmup: false }];
  return w;
}
const parse = (...rows: Workout[]) => new WorkoutImport({ timeZone: "UTC", dateOrder: "dmy", weightUnit: "kg", distanceUnit: "km" })
  .parse(JSON.stringify({version: 3, workouts: rows}), "tyaga");
const doc = (w: Workout, versionAt = "2025-06-03T11:11:11.111Z"): SyncDoc => ({
  id: w.id, kind: "workout", deleted: false, versionAt,
  row: {id: w.id, date: w.date, updated_at: versionAt, payload: JSON.stringify(w), revision: 1},
});
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const alias = (owner: string, id: string) => `import:${hash(owner)}:${hash(`tyaga|${id}`)}`;

for (const order of ["JSON first", "sync first"]) test(`Tyaga v3 + two independent owners converge in either direction: ${order}`, async (t) => {
  const local = await journal(t, "device");
  const remote = await journal(t, "cloud");
  const original = workout();
  await remote.sync.apply({ docs: [doc(original)] });
  const send = async (from: SyncService, to: SyncService) => to.apply(await from.changes(0));
  if (order === "sync first") await send(remote.sync, local.sync);
  const run = await local.history.import(parse(original));
  assert.equal(run.imported, order === "sync first" ? 0 : 1);
  const [restored] = await local.all();
  assert.equal(restored.id, original.id);
  assert.equal(restored.exercises[0].exerciseId, original.exercises[0].exerciseId);
  assert.equal(restored.exercises[0].sets[0].id, "source-set");
  assert.deepEqual(RestorePlan.workouts(parse(original).workouts, [restored]), {total: 1, same: 1, differs: 0, added: 0});
  assert.equal((await local.history.import(parse(original))).imported, 0);
  for (let i=0; i<2; i++) {
    await send(local.sync, remote.sync);
    await send(remote.sync, local.sync);
    for (const j of [local, remote]) assert.deepEqual((await j.all()).map(w=>w.id), [original.id]);
  }
  await local.receipts.undo({ runId: run.runId });
  assert.equal((await local.all()).length, 1, "undo must not delete an independently synced original");
});

test("same time, same contents, different id: both survive; global id belonging to another account is never claimed", async (t) => {
  const owner = await journal(t, "first");
  const a = workout("a"), b = {...a, id: "b"};
  await owner.history.import(parse(a,b));
  assert.deepEqual((await owner.all()).map(w=>w.id), ["a", "b"]);
  const second = new HistoryImportService(owner.db, "second");
  const imported = await second.import(parse(a));
  assert.deepEqual(imported.addedIds, [alias("second", "a")]);
  assert.equal((await second.import(parse(a))).imported, 0);
  const copy = new SyncService(owner.db, "second");
  await copy.apply({docs: [doc(a)]});
  assert.equal((await copy.changes(0)).docs.length, 1);
  assert.deepEqual((await owner.all()).map(w=>w.id), ["a", "b"]);
  const bad = parse(a);
  bad.workouts[0].sourceKey = "tyaga|b";
  await assert.rejects(second.import(bad));
});

test("custom exercise identity is recomputed from approved fields and cannot reuse a foreign exercise", async t => {
  const j = await journal(t, "device");
  const custom = await new PersonalExerciseFactory().create({
    familyId: "family-id", name: "Мой жим", aliases: ["Жим"], notes: "Узкий хват", equipment: "gym",
    declaredZones: ["chest"], recording: {type: "reps", loadMode: "total_external", implementCount: 1, laterality: "bilateral"},
  });
  const w = workout();
  Object.assign(w.exercises[0], { exerciseId: custom.id, catalogRevision: 3, displayNameSnapshot: custom.name, externalDefinition: custom });
  const result = await j.history.import(parse(w));
  assert.equal(result.exerciseIdMap[custom.id], custom.id);
  assert.equal((await j.all())[0].exercises[0].exerciseId, custom.id);
  const foreign = await new HistoryImportService(j.db, "other").import(parse(w));
  assert.notEqual(foreign.exerciseIdMap[custom.id], custom.id);
  const bad = parse({...w, id: "bad"});
  const sets = bad.workouts[0].exercises[0].sets;
  sets.push({ ...sets[0] });
  await assert.rejects(j.history.import(bad), /ID подхода/);
  assert.equal((await j.all()).length, 1);
});

test("legacy owner-hashed ID: preview and both sync directions match only the exact old source digest", async t => {
  const old = await journal(t, "phone");
  const w = workout();
  const legacy = { ...w, id: alias("a-prior-phone", w.id), notes: "Правка после старого импорта" };
  await old.sync.apply({docs: [doc(legacy)]});
  const rows = await old.all();
  const preview = parse(w, {...w, id: "different"});
  const aliases = await RestorePlan.prepareWorkouts(preview.workouts, rows);
  assert.deepEqual(RestorePlan.workouts(preview.workouts, rows, aliases), {total: 2, added: 1, same: 0, differs: 1});
  assert.equal((await old.history.import(parse(w))).imported, 0);
  await old.sync.apply({ docs: [doc(w, "2030-01-01T00:00:00.000Z")] });
  assert.deepEqual(await old.all(), rows, "an alias is not permission to overwrite the previous edit");
  assert.ok((await old.sync.recovery()).records.some(r => r.workout.notes===w.notes));
  const normal = await journal(t, "cloud");
  await normal.sync.apply({docs: [doc(w)]});
  await normal.sync.apply(await old.sync.changes(0));
  assert.deepEqual((await normal.all()).map(x=>x.id), [w.id]);
  assert.ok((await normal.sync.recovery()).records.some(r=>r.workout.notes===legacy.notes));
});

test("an older JSON never replaces a live edit; both losing versions and timestamp ties remain recoverable", async t => {
  const phone = await journal(t, "device"), cloud = await journal(t, "cloud");
  const w = workout(), changed = {...w, notes: "Изменено в облаке"};
  await cloud.sync.apply({docs: [doc(changed)]});
  await phone.history.import(parse(w));
  await cloud.sync.apply(await phone.sync.changes(0));
  assert.equal((await cloud.all())[0].notes, changed.notes);
  await phone.sync.apply(await cloud.sync.changes(0));
  assert.equal((await phone.all())[0].notes, changed.notes);
  assert.ok((await phone.sync.recovery()).records.some(r => r.workout.notes===w.notes));
  const conflict = {...w, notes: "Отличается в другом файле"};
  await cloud.history.import(parse(conflict));
  assert.ok((await cloud.sync.recovery()).records.some(r => r.workout.notes===conflict.notes));
  const tie = doc({...w, notes: "Заметка при совпадении времени"});
  for (let i=0; i<2; i++) await cloud.sync.apply({docs:[tie]});
  assert.equal((await cloud.sync.recovery()).records.filter(r => r.workout.notes.startsWith("Заметка")).length, 1);
});

test("undo before first sync retracts only a replica of the restored baseline, not a cloud original", async t => {
  const phone = await journal(t, "device");
  const cloud = await journal(t, "cloud");
  const replica = await journal(t, "second-phone");
  const w = workout();
  await cloud.sync.apply({ docs: [doc(w)] });
  const { runId } = await phone.history.import(parse(w));
  await replica.sync.apply(await phone.sync.changes(0));
  assert.equal((await phone.receipts.undo({ runId })).removed, 1);
  const changes = await phone.sync.changes(0);
  await cloud.sync.apply(changes);
  await replica.sync.apply(changes);
  assert.deepEqual(await cloud.all(), [JSON.parse(JSON.stringify(w))]);
  assert.equal((await replica.all()).length, 0);
});

test("2001 JSON workouts: 67+ parts, one finalization, one owner-scoped undo", async t => {
  const j = await journal(t, "owner");
  const w = workout();
  const preview = parse(...Array.from({ length: 2001 }, (_,i) => ({...w, id: `row-${i}`})));
  let parts = 0;
  const service = new ImportService({ async request<T>(path: string, _method?: string, value?: unknown) {
    const body = JSON.parse(JSON.stringify(value));
    if (path === "/api/import/undo") return await j.receipts.undo(body) as T;
    assert.equal(path, "/api/import");
    if (!body.dryRun && body.part!==undefined) parts++;
    return await j.history.import(body) as T;
  } }, () => null);
  const result = await service.import(preview, () => undefined);
  assert.ok(parts >= 67);
  assert.equal(result.imported, 2001);
  assert.equal((await j.all()).length, 2001);
  assert.equal((await service.undo(result.runId)).removed, 2001);
  assert.equal((await j.all()).length, 0);
});
