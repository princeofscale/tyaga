import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./fixtures/api";
import { BodyMeasurementsStore } from "../src/domain/BodyMeasurements";
import { CsvExport } from "../src/domain/CsvExport";
import { DeloadPlan } from "../src/domain/DeloadPlan";
import { JournalBackup } from "../src/domain/JournalBackup";
import { ProgressOverview } from "../src/domain/ProgressOverview";
import { SessionComparison } from "../src/domain/SessionComparison";
import { UserPreferences, type UserPreferencesPayload } from "../src/domain/UserPreferences";
import { WorkoutImport } from "../src/domain/WorkoutImport";
import { DeviceAccountData } from "../src/lib/deviceAccountData";
import { EXERCISES, exerciseById } from "../src/lib/catalog";
import { DEFAULT_SETTINGS, entryName, makeWorkout, type Exercise, type ProductData, type Workout } from "../src/lib/model";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    map,
  };
}

function makeDoneWorkout(
  id: string,
  date: string,
  entries: Array<{
    exerciseId: string;
    weight?: number;
    reps?: number;
    durationSeconds?: number;
    assistanceKg?: number;
    sets?: number;
    grip?: string;
    done?: boolean;
    recordingOverride?: Partial<Exercise["recording"]>;
    customName?: string;
  }>,
  opts?: { name?: string; routineId?: string; createdAt?: string },
): Workout {
  const w = makeWorkout(entries.map((e) => e.exerciseId), [], "UTC");
  w.id = id;
  w.date = date;
  w.createdAt = opts?.createdAt ?? `${date}T10:00:00.000Z`;
  w.name = opts?.name ?? `Тренировка ${id}`;
  w.duration = 45;
  if (opts?.routineId) w.routineId = opts.routineId;
  w.exercises = w.exercises.map((ex, idx) => {
    const spec = entries[idx];
    const count = spec.sets ?? 2;
    const base = exerciseById(spec.exerciseId);
    const customId = spec.recordingOverride ? `custom:${spec.customName ?? spec.exerciseId}:1` : undefined;
    return {
      ...ex,
      ...(spec.grip ? { execution: { grip: spec.grip } } : {}),
      ...(spec.recordingOverride && base && customId
        ? {
            exerciseId: customId,
            catalogRevision: 3,
            recordingSpecRevision: 3,
            muscleMappingRevision: 3,
            displayNameSnapshot: spec.customName ?? base.name,
            externalDefinition: {
              ...base,
              id: customId,
              name: spec.customName ?? base.name,
              catalogRevision: 3,
              custom: { familyId: customId, declaredZones: base.primary },
              recording: { ...base.recording, ...spec.recordingOverride },
            },
          }
        : {}),
      sets: Array.from({ length: count }, (_, si) => ({
        id: `${id}-${idx}-${si}`,
        weight: spec.weight ?? 0,
        reps: spec.reps ?? 0,
        durationSeconds: spec.durationSeconds,
        assistanceKg: spec.assistanceKg,
        rir: 1,
        warmup: false,
        done: spec.done ?? true,
      })),
    };
  });
  return w;
}

test("CsvExport.workoutsToCsv writes UTF-8 BOM, RFC-4180 quotes, formula escaping, and signed assistance weights", () => {
  const assistedEx = EXERCISES.find((e) => e.recording?.loadMode === "assisted_bodyweight");
  assert.ok(assistedEx, "Expected an assisted bodyweight exercise in catalog");

  const older = makeDoneWorkout(
    "csv-old",
    "2026-11-01",
    [
      {
        exerciseId: "bench",
        durationSeconds: 65,
        sets: 1,
        customName: "Планка",
        recordingOverride: { type: "duration", loadMode: "bodyweight" },
      },
    ],
    { name: "=SUM(1,2)", createdAt: "2026-11-01T09:00:00.000Z" },
  );
  older.notes = "Notes with \"quotes\", comma";

  const newer = makeDoneWorkout(
    "csv-new",
    "2026-11-08",
    [
      { exerciseId: "bench", weight: 80, reps: 5, sets: 1 },
      { exerciseId: assistedEx.id, assistanceKg: 15, reps: 8, sets: 1 },
    ],
    { name: "+Formula, \"quoted\"", createdAt: "2026-11-08T10:00:00.000Z" },
  );
  newer.exercises[0].sets.push({
    id: "csv-warmup",
    weight: 40,
    reps: 10,
    rir: null,
    warmup: true,
    done: true,
  });
  newer.exercises[0].equipmentNote = "@alert";
  newer.notes = "-1+1";

  const csv = CsvExport.workoutsToCsv([older, newer], entryName);
  assert.ok(csv.startsWith("\uFEFFDate,Workout Name,Duration,"));
  const lines = csv.slice(1).trim().split("\n");
  assert.equal(lines.length, 5);

  // Ordered newest first
  assert.ok(lines[1].startsWith("2026-11-08,"), `Expected newest session first, got: ${lines[1]}`);
  // Formula-injection neutralization + quoting
  assert.ok(lines[1].includes("'+Formula"), `Expected escaped leading + in workout name: ${lines[1]}`);
  assert.ok(lines[1].includes("'@alert"), `Expected escaped leading @ in notes: ${lines[1]}`);
  assert.ok(lines[1].includes("'-1+1"), `Expected escaped leading - in workout notes: ${lines[1]}`);
  // Warmup row flag and empty RIR
  assert.ok(lines[2].includes(",2,40,10,,1,0,0,"), `Expected warmup row in: ${lines[2]}`);
  // Assisted weight written as negative value
  assert.ok(lines[3].includes(",-15,8,1,0,"), `Expected negative assisted load in: ${lines[3]}`);
  // Older session quoted notes + formula escape on '='
  assert.ok(lines[4].startsWith("2026-11-01,\"'=SUM(1,2)\",45,"), `Expected quoted escaped '=' in: ${lines[4]}`);
  assert.ok(lines[4].includes("\"Notes with \"\"quotes\"\", comma\""), `Expected RFC-4180 double-quoted quotes: ${lines[4]}`);
});

test("SessionComparison.compare prefers routine match, skips deloads, respects execution identity, and ignores 0-rep sets", () => {
  const assistedEx = EXERCISES.find((e) => e.recording?.loadMode === "assisted_bodyweight")!;
  const bwEx =
    EXERCISES.find((e) => e.recording?.loadMode === "bodyweight" && e.recording?.type !== "duration") ??
    EXERCISES.find((e) => e.id === "pullup") ??
    EXERCISES[0];

  const deload = makeDoneWorkout(
    "deload",
    "2026-11-07",
    [{ exerciseId: "bench", weight: 50, reps: 5, sets: 2 }],
    { name: "Жим (разгрузка)", routineId: "rt-push" },
  );
  const sameRoutine = makeDoneWorkout(
    "prior-routine",
    "2026-11-03",
    [
      { exerciseId: "bench", weight: 80, reps: 5, sets: 2 },
      { exerciseId: "squat", weight: 100, reps: 5, sets: 2 },
      { exerciseId: assistedEx.id, assistanceKg: 20, reps: 8, sets: 2 },
      {
        exerciseId: "row",
        durationSeconds: 40,
        sets: 1,
        customName: "Планка",
        recordingOverride: { type: "duration", loadMode: "bodyweight" },
      },
      {
        exerciseId: bwEx.id,
        reps: 10,
        sets: 1,
      },
    ],
    { name: "База А", routineId: "rt-push" },
  );
  const higherOverlapOtherRoutine = makeDoneWorkout(
    "other-routine",
    "2026-11-06",
    [
      { exerciseId: "bench", weight: 90, reps: 5, sets: 3 },
      { exerciseId: "squat", weight: 120, reps: 5, sets: 3 },
      {
        exerciseId: "row",
        durationSeconds: 70,
        sets: 1,
        customName: "Планка",
        recordingOverride: { type: "duration", loadMode: "bodyweight" },
      },
    ],
    { name: "Чужая", routineId: "rt-other" },
  );
  const current = makeDoneWorkout(
    "current",
    "2026-11-10",
    [
      { exerciseId: "bench", weight: 82.5, reps: 6, sets: 2 },
      // Different grip -> must not compare with standard squat
      { exerciseId: "squat", weight: 110, reps: 5, sets: 2, grip: "Узкий хват" },
      { exerciseId: assistedEx.id, assistanceKg: 15, reps: 8, sets: 2 },
      {
        exerciseId: "row",
        durationSeconds: 55,
        sets: 1,
        customName: "Планка",
        recordingOverride: { type: "duration", loadMode: "bodyweight" },
      },
      {
        exerciseId: bwEx.id,
        reps: 12,
        sets: 1,
      },
    ],
    { name: "База А", routineId: "rt-push" },
  );
  // Add an incomplete 0-rep done set that should be ignored
  current.exercises[4].sets.push({ id: "bad-0", weight: 0, reps: 0, rir: 1, warmup: false, done: true });

  const cmp = SessionComparison.compare(current, [deload, sameRoutine, higherOverlapOtherRoutine, current], "UTC");
  assert.ok(cmp, "Expected comparison result");
  assert.equal(cmp.previousId, "prior-routine");
  assert.equal(cmp.matchedByRoutine, true);
  assert.equal(cmp.exercises.some((e) => e.name.includes("Присед")), false, "Different grip must isolate ExecutionIdentity");

  const benchCmp = cmp.exercises.find((e) => e.metricKind === "load");
  assert.ok(benchCmp);
  assert.match(benchCmp.deltaLabel ?? "", /^e1RM \+/);
  assert.equal(benchCmp.improved, true);

  const assistCmp = cmp.exercises.find((e) => e.metricKind === "assistance");
  assert.ok(assistCmp);
  assert.equal(assistCmp.improved, true);
  assert.match(assistCmp.deltaLabel ?? "", /^-5 кг помощи/);

  const durCmp = cmp.exercises.find((e) => e.metricKind === "duration");
  assert.ok(durCmp);
  assert.equal(durCmp.deltaLabel, "+15 с");
  assert.equal(durCmp.improved, true);

  const bwCmp = cmp.exercises.find((e) => e.metricKind === "reps");
  assert.ok(bwCmp);
  assert.equal(bwCmp.deltaLabel, "+2 повт.");
  assert.equal(bwCmp.improved, true);
});

test("ProgressOverview.calculate exposes previous window bounds and deltas", () => {
  const prev = makeDoneWorkout("p1", "2026-10-05", [{ exerciseId: "bench", weight: 80, reps: 5, sets: 3 }]);
  const curr = makeDoneWorkout("c1", "2026-11-05", [{ exerciseId: "bench", weight: 100, reps: 5, sets: 4 }]);
  const now = new Date("2026-11-10T12:00:00Z");
  const overview = ProgressOverview.calculate([prev, curr], 28, "UTC", now, "2026-11-10");

  assert.equal(overview.start, "2026-10-14");
  assert.equal(overview.end, "2026-11-10");
  assert.equal(overview.previousStart, "2026-09-16");
  assert.equal(overview.previousEnd, "2026-10-13");
  assert.equal(overview.workouts, 1);
  assert.equal(overview.previousWorkouts, 1);
  assert.equal(overview.sets, 4);
  assert.equal(overview.previousSets, 3);
  assert.equal(overview.volumeKg, 2000);
  assert.equal(overview.previousVolumeKg, 1200);
  assert.equal(overview.workloadChange, 33);
  assert.equal(overview.volumeChange, 67);
});

test("BodyMeasurementsStore handles decimal comma, validation bounds, delta, isolation, and DeviceAccountData purge", () => {
  const storage = memoryStorage();
  assert.equal(BodyMeasurementsStore.parseCm(" 82,5 ", "Талия"), 82.5);
  assert.equal(BodyMeasurementsStore.parseCm("", "Талия"), undefined);
  assert.throws(() => BodyMeasurementsStore.parseCm("5", "Талия"));
  assert.throws(() => BodyMeasurementsStore.parseCm("250", "Талия"));

  BodyMeasurementsStore.upsert("acc-1", { date: "2026-11-01", waistCm: 84, armCm: 36 }, storage);
  BodyMeasurementsStore.upsert("acc-1", { date: "2026-11-10", waistCm: 82.5, armCm: 36.5 }, storage);
  BodyMeasurementsStore.upsert("acc-2", { date: "2026-11-10", waistCm: 95 }, storage);

  const list1 = BodyMeasurementsStore.read("acc-1", storage);
  assert.equal(list1.length, 2);
  assert.equal(BodyMeasurementsStore.read("acc-2", storage).length, 1);

  const waistDelta = BodyMeasurementsStore.delta(list1, "waistCm");
  assert.deepEqual(waistDelta, { latest: 82.5, previous: 84, delta: -1.5, latestDate: "2026-11-10" });

  BodyMeasurementsStore.remove("acc-1", "2026-11-01", storage);
  assert.equal(BodyMeasurementsStore.read("acc-1", storage).length, 1);

  const removed = new DeviceAccountData(() => storage).purgeOthers("acc-1");
  assert.ok(removed.includes("tyaga-body-measurements-v1:acc-2"));
  assert.equal(BodyMeasurementsStore.read("acc-2", storage).length, 0);
  assert.equal(BodyMeasurementsStore.read("acc-1", storage).length, 1);
});

test("Extended UserPreferences fields round-trip locally, in JSON backup, and via D1 /api/preferences", async () => {
  const { call, ids, db } = await setup();
  try {
    const accountId = ids.get("a")!;
    const storage = memoryStorage();
    const recentTs = Date.now() - 1000;

    const prefs: UserPreferencesPayload = UserPreferences.normalize({
      gymInventory: { barWeightKg: 15, minPlateKg: 2.5 },
      exerciseNotes: { bench: "Локти 45°" },
      supplements: { version: 1, stack: [], logs: {} },
      dotsSex: "male",
      liftTargets: { bench: 110 },
      seriesGoals: [{ context: "bench-v2", name: "Жим", unit: "кг", load: 82.5, count: 3, reps: 8 }],
      longLevers: true,
      biacromialCm: 41.5,
      avoidExercises: [{ exerciseId: "dip", reason: "pain", addedAt: "2026-11-09", note: "Плечо" }],
      jointPainLogs: [{ zone: "shoulder_anterior", severity: 1, timestamp: recentTs }],
      deloadPlan: {
        mode: "volume",
        from: "2026-11-09",
        until: "2099-12-31",
        programs: ["База"],
        sets: { before: 12, after: 6 },
      },
      bodyMeasurements: [{ date: "2026-11-10", waistCm: 81.5, chestCm: 104 }],
    });

    UserPreferences.writeLocal(accountId, prefs, storage);
    const local = UserPreferences.readLocal(accountId, storage);
    assert.equal(local.biacromialCm, 41.5);
    assert.equal(local.avoidExercises.length, 1);
    assert.equal(local.jointPainLogs.length, 1);
    assert.equal(local.deloadPlan?.mode, "volume");
    assert.equal(local.bodyMeasurements.length, 1);

    // DeloadPlan.writeRecord clears cleanly too
    new DeloadPlan(() => storage, accountId).writeRecord(null);
    assert.equal(UserPreferences.readLocal(accountId, storage).deloadPlan, null);

    // Restore via JournalBackup & WorkoutImport
    const w = makeDoneWorkout("b1", "2026-11-08", [{ exerciseId: "bench", weight: 80, reps: 5, sets: 1 }]);
    const product: ProductData = { routines: [], customExercises: [], favorites: [] };
    const backup = JournalBackup.create(
      [w],
      DEFAULT_SETTINGS,
      product,
      { entries: [], goal: { targetWeightKg: null, startWeightKg: null } },
      "lime",
      undefined,
      undefined,
      prefs,
    );
    const parsed = new WorkoutImport({
      dateOrder: "dmy",
      weightUnit: "kg",
      distanceUnit: "km",
      timeZone: "UTC",
    }).parse(JSON.stringify(backup), "tyaga");
    assert.deepEqual(parsed.extras?.preferences?.seriesGoals, prefs.seriesGoals);
    assert.equal(parsed.extras?.preferences?.biacromialCm, 41.5);
    assert.equal(parsed.extras?.preferences?.avoidExercises[0].exerciseId, "dip");
    assert.equal(parsed.extras?.preferences?.bodyMeasurements[0].waistCm, 81.5);

    const putRes = await call("a", "/api/preferences", "PUT", { accountId, preferences: prefs });
    assert.equal(putRes.status, 200);
    const getRes = await call("a", "/api/preferences", "GET");
    assert.equal(getRes.status, 200);
    const fetched = getRes.data as { preferences: UserPreferencesPayload };
    assert.equal(fetched.preferences.seriesGoals?.[0].load, 82.5);
    assert.deepEqual(fetched.preferences.seriesGoals, prefs.seriesGoals);
    assert.equal(fetched.preferences.biacromialCm, 41.5);
    assert.equal(fetched.preferences.deloadPlan?.mode, "volume");
    assert.equal(fetched.preferences.bodyMeasurements[0].chestCm, 104);
  } finally {
    db.close();
  }
});
