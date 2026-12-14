import test from "node:test";
import assert from "node:assert/strict";
import { checkedJournalStorage } from "../src/lib/checkedJournalStorage";
import { UserPreferences } from "../src/domain/UserPreferences";
import { JournalBackup } from "../src/domain/JournalBackup";
import { ImportChunks } from "../src/domain/ImportChunks";
import { WorkoutImport } from "../src/domain/WorkoutImport";
import { archiveParts, draftForBackup, openArchive, restoreDraft, sealArchive } from "../src/domain/JournalArchive";
import { newDraft } from "../src/lib/draft";
import { DEFAULT_SETTINGS, makeWorkout, type Workout } from "../src/lib/model";

const options = { dateOrder: "dmy", weightUnit: "kg", distanceUnit: "km", timeZone: "UTC" } as const;
const importer = new WorkoutImport(options);
const backup = (workouts: Workout[] = []) => JournalBackup.create(workouts, DEFAULT_SETTINGS,
  { routines: [], customExercises: [], favorites: [] }, { entries: [], goal: { startWeightKg: 70, targetWeightKg: 75 } }, "lime");
const bench = () => makeWorkout(["bench"], [], "UTC");

test("earlier exports including the 2001st workout pass the real native parser, not the CSV limits", () => {
  const w = bench();
  const many = Array.from({ length: 2001 }, (_, i) => ({ ...w, id: `row-${i}` }));
  const { workouts } = importer.parse(JSON.stringify(backup(many)), "tyaga");
  assert.equal(workouts.length, 2001);
  assert.equal(workouts[2000].exercises[0].sets[0].id, w.exercises[0].sets[0].id);
  assert.ok(ImportChunks.split(workouts).length > ImportChunks.maxParts);
  assert.ok(ImportChunks.split(workouts).length <= ImportChunks.maxNativeParts);
  const small = JSON.stringify(backup([w]));
  for (const delta of [-1, 0, 1]) {
    const json = small + " ".repeat(ImportChunks.maxCsvBytes + delta - Buffer.byteLength(small));
    assert.equal(importer.parse(json, "tyaga").workouts.length, 1);
    if (delta > 0) assert.throws(() => importer.parse(json, "strong"), /10 МБ/);
  }
  for (const n of [1999, 2000]) assert.equal(importer.parse(JSON.stringify(backup(many.slice(0, n))), "tyaga").workouts.length, n);
});

test("archive integrity is checked before preview and a running draft returns paused without replaying device actions", async () => {
  const original = newDraft(bench(), false, Date.now() - 15000);
  original.meetupId = "private-room";
  original.owner = "old-tab";
  original.claim = Date.now();
  original.workout.exercises[0].sets[0].done = true;
  original.restUntil = Date.now() + 98000;
  original.workout.notes = "оставить заметку";
  const [part] = archiveParts(backup([bench()]), original);
  const file = await sealArchive(part);
  assert.doesNotMatch(file, /private-room|old-tab/);
  const preview = await importer.read(file, "tyaga");
  assert.equal(preview.verified, true);
  assert.equal(preview.draft?.workout.id, original.workout.id);
  const d = restoreDraft(preview.draft!);
  assert.notEqual(d.workout.id, original.workout.id);
  assert.equal(d.workout.exercises[0].sets[0].done, true);
  assert.equal(d.workout.notes, "оставить заметку");
  assert.equal(d.restUntil, null);
  assert.equal(d.editing, false);
  assert.equal(d.clock.runningSince, null);
  assert.ok(d.clock.elapsedMs >= 15000);
  assert.equal(d.owner, undefined);
  assert.equal(original.owner, "old-tab");
  await assert.rejects(importer.read(file.replace("оставить", "изменить"), "tyaga"), /контрольн/i);
  await assert.rejects(openArchive(file.replace('"version":6', '"version":5')), /контрольн/i);
  assert.throws(() => importer.parse(file, "tyaga"), /контрольн/i);
});

test("legacy emergency copies can be opened, with no tab, timer, or authority to overwrite a saved workout", async () => {
  const draft = newDraft(bench(), true);
  draft.workout.revision = 15;
  draft.workout.updatedAt = new Date().toISOString();
  const preview = await importer.read(JSON.stringify(draft), "tyaga");
  assert.equal(preview.verified, false);
  assert.equal(preview.workouts.length, 0);
  const restored = restoreDraft(preview.draft!);
  assert.equal(restored.workout.revision, 0);
  assert.equal(restored.workout.updatedAt, undefined);
  assert.equal(restored.editing, false);
  assert.equal(restored.manualDuration, true);
  assert.throws(() => draftForBackup({ ...draft, startedAt: NaN }), /черновик/i);
  await assert.rejects(importer.read(JSON.stringify({ ...draft, workout: { ...draft.workout, date: "tomorrow" } }), "tyaga"), /черновик/i);
});

test("backup refuses unreadable preferences, swallowed quota errors and silent no-op writes", () => {
  const map = new Map<string, string>();
  const store = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); } };
  const fail = () => { throw new Error("blocked"); };
  const prefs = UserPreferences.normalize({ exerciseNotes: { bench: "Хват" } });
  assert.throws(() => checkedJournalStorage(s => UserPreferences.readLocal("id", s), { ...store, getItem: fail }), /хранилищу/);
  for (const setItem of [fail, () => undefined])
    assert.throws(() => checkedJournalStorage(s => UserPreferences.writeLocal("id", prefs, s), { ...store, setItem }), /хранилищу/);
  checkedJournalStorage(s => UserPreferences.writeLocal("id", prefs, s), store);
  assert.equal(checkedJournalStorage(s => UserPreferences.readLocal("id", s), store).exerciseNotes.bench, "Хват");
});

test("an ambiguous set identity cannot be installed from a portable draft", async () => {
  const draft = newDraft(bench());
  const sets = draft.workout.exercises[0].sets;
  sets.push({ ...sets[0] });
  await assert.rejects(importer.read(JSON.stringify(draft), "tyaga"), /черновик/i);
});

test("multi-volume backup splits by actual UTF-8 bytes and count, with metadata and draft in the first part", async () => {
  const w = bench();
  const rows = Array.from({ length: ImportChunks.maxNativeWorkouts + 1 }, (_, i) => ({ ...w, id: `w${i}` }));
  const parts = archiveParts(backup(rows), newDraft(bench()));
  assert.equal(parts.length, 2);
  assert.equal(parts[0].volume?.total, 2);
  assert.equal(parts[1].volume?.index, 2);
  assert.equal(parts[0].volume?.id, parts[1].volume?.id);
  assert.equal(parts[1].draft, undefined);
  assert.equal(parts[1].workouts[0].id, rows.at(-1)?.id);
  const last = await importer.read(await sealArchive(parts[1]), "tyaga");
  assert.match(last.warnings.join(" "), /2 из 2/);
  const heavy = { ...w, notes: "Я".repeat(2000) };
  const byteParts = archiveParts(backup([{ ...heavy, id: "one" }, { ...heavy, id: "two" }]), null, 8500);
  assert.equal(byteParts.length, 2);
  for (const part of byteParts) assert.ok(Buffer.byteLength(await sealArchive(part)) <= 8500);
});
