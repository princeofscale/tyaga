import test from "node:test";
import assert from "node:assert/strict";
import { MuscleReadiness, type MuscleReadinessGroupV2Id } from "../src/domain/MuscleReadiness";
import { localDate, makeWorkout, type Workout } from "../src/lib/model";

function doneWorkout(date: string, exerciseId: string, sets: number, rir: number | null = 2): Workout {
  const w = makeWorkout([exerciseId], [], "UTC");
  w.date = date;
  delete w.createdAt;
  w.exercises[0].sets = Array.from({ length: sets }, (_, i) => ({
    id: `${exerciseId}-${i}`, weight: 80, reps: 8, rir, done: true, warmup: false,
  }));
  return w;
}

const at = new Date("2026-11-26T12:00:00Z");
function group(workouts: Workout[], id: MuscleReadinessGroupV2Id, now = at, zone = "UTC") {
  return MuscleReadiness.fromWorkoutsV2(workouts, localDate(now, zone), zone, now).find((g) => g.id === id)!;
}

test("No observations are null: future, unfinished, warmup, stale and invalid sets do not certify readiness", () => {
  const future = doneWorkout("2026-11-27", "bench", 3);
  const stale = doneWorkout("2026-11-15", "bench", 3);
  const mixed = doneWorkout("2026-11-26", "squat", 3);
  mixed.exercises[0].sets[0].done = false;
  mixed.exercises[0].sets[1].warmup = true;
  mixed.exercises[0].sets[2].rir = Number.NaN;
  const items = MuscleReadiness.fromWorkoutsV2([future, mixed, stale], "2026-11-26", "UTC", at);
  assert.equal(items.length, 12);
  for (const g of items) {
    assert.equal(g.residualLoadIndex, null);
    assert.equal(g.hasRecentLoad, false);
    assert.equal(g.lastExposure, null);
    assert.deepEqual([g.directSets10d, g.synergistSets10d, g.stabilizationSets10d, g.imputedRirSets10d], [0, 0, 0, 0]);
    assert.equal(MuscleReadiness.describeExposure(g), "Нет данных");
    assert.ok(!("canTrain" in g) && !("readinessPct" in g));
  }
});

test("3 ordinary bench sets at RIR 2 give chest 19.5, triceps 8.8 and chest 9.8 after 32 h", () => {
  const bench = doneWorkout("2026-11-26", "bench", 3);
  bench.createdAt = at.toISOString();
  const chest = group([bench], "chest");
  assert.deepEqual([chest.directSets10d, chest.synergistSets10d, chest.residualLoadIndex], [3, 0, 19.5]);
  assert.deepEqual(chest.lastExposure, { date: "2026-11-26", hoursAgo: 0, precision: "exact" });
  assert.equal(chest.imputedRirSets10d, 0);
  const triceps = group([bench], "triceps");
  assert.deepEqual([triceps.directSets10d, triceps.synergistSets10d, triceps.residualLoadIndex], [0, 3, 8.8]);
  assert.equal(group([bench], "chest", new Date("2026-11-27T20:00:00Z")).residualLoadIndex, 9.8);
  assert.equal(group([bench], "calves").residualLoadIndex, null);
  assert.equal(group([doneWorkout("2026-11-26", "incline-db", 3)], "triceps").directSets10d, 3, "the flat bench exception does not target every press");
});

test("Unknown RIR uses neutral multiplier 1, retains coverage, and does not cap a high residual load", () => {
  const unknown = doneWorkout("2026-11-26", "bench", 20, null);
  const known = doneWorkout("2026-11-26", "bench", 20, 2);
  const easy = doneWorkout("2026-11-26", "bench", 20, 5);
  const hard = doneWorkout("2026-11-26", "bench", 20, 0);
  assert.equal(group([unknown], "chest").residualLoadIndex, 130);
  assert.equal(group([known], "chest").residualLoadIndex, 130);
  assert.equal(group([easy], "chest").residualLoadIndex, 91);
  assert.equal(group([hard], "chest").residualLoadIndex, 175.5);
  assert.equal(group([unknown], "triceps").imputedRirSets10d, 20);
  assert.equal(group([known], "chest").imputedRirSets10d, 0);
});

test("RDL counts stabilization of the lower back without assigning zero load or dynamic sets", () => {
  const rdl = doneWorkout("2026-11-26", "rdl", 3, null);
  const lowBack = group([rdl], "erectors");
  assert.equal(lowBack.hasRecentLoad, true);
  assert.deepEqual([lowBack.directSets10d, lowBack.synergistSets10d, lowBack.stabilizationSets10d], [0, 0, 3]);
  assert.equal(lowBack.residualLoadIndex, null);
  assert.equal(lowBack.imputedRirSets10d, 0, "no numerical effort was imputed for stabilization");
  assert.deepEqual(lowBack.lastExposure, { date: rdl.date, precision: "date", hoursAgo: null });
  assert.match(MuscleReadiness.describeSets(lowBack), /стабилизация: 3/);
  assert.equal(group([rdl], "hamstrings").directSets10d, 3, "multiple anatomical muscles do not multiply a set");
});

test("Duplicated set IDs and obsolete workout revisions do not increase the index", () => {
  const original = doneWorkout("2026-11-25", "bench", 3);
  original.revision = 1;
  const edited = structuredClone(original);
  edited.revision = 2;
  edited.date = "2026-11-26";
  edited.exercises[0].sets = [edited.exercises[0].sets[0], edited.exercises[0].sets[0]];
  assert.equal(group([original, edited], "chest").directSets10d, 1);
  assert.equal(group([original, edited], "chest").residualLoadIndex, 6.5);
});

test("Calendar-only entries have no invented hours, including mixed or edited entries on the same day", () => {
  const dated = doneWorkout("2026-11-25", "bench", 1);
  dated.createdAt = "2026-11-26T08:00:00Z"; // Recording was added after the date of exercise.
  const timed = doneWorkout("2026-11-25", "bench", 1);
  timed.createdAt = "2026-11-25T18:00:00Z";
  const calendar = { date: dated.date, precision: "date", hoursAgo: null };
  assert.deepEqual(group([dated], "chest").lastExposure, calendar);
  assert.deepEqual(group([dated, timed], "chest").lastExposure, calendar);
  assert.deepEqual(group([timed, dated], "chest").lastExposure, calendar);
  assert.match(MuscleReadiness.describeExposure(group([dated], "chest")), /25 нояб\. 2026 · только дата/);
  const lateNote = { ...timed, updatedAt: "2026-11-26T11:59:00Z" };
  assert.deepEqual(group([timed], "chest"), group([lateNote], "chest"));
  assert.equal(group([lateNote], "chest").lastExposure?.hoursAgo, 18);
  assert.deepEqual(group([{ ...dated, createdAt: dated.date }], "chest").lastExposure, calendar, "a day without a time zone and clock is not midnight UTC");
});

test("Wearable completion after midnight, exact local elapsed time and the 240 h DST boundary", () => {
  const wearable = doneWorkout("2026-11-26", "bench", 3);
  wearable.timeZone = "Europe/Saratov";
  wearable.wearable = {
    provider: "apple-health", sourceName: "Watch", activityType: "HKWorkoutActivityTypeTraditionalStrengthTraining",
    startedAt: "2026-11-26T19:30:00Z", endedAt: "2026-11-26T20:30:00Z", importedAt: "2026-11-27T08:00:00Z", heartRateSamples: 10,
  };
  const after = group([wearable], "chest", new Date("2026-11-26T21:15:00Z"), "Europe/Saratov");
  assert.deepEqual(after.lastExposure, { date: "2026-11-27", hoursAgo: 0.75, precision: "exact" });
  assert.match(MuscleReadiness.describeExposure(after), /менее часа/);
  assert.equal(group([wearable], "chest", new Date("2026-11-26T20:00:00Z"), "Europe/Saratov").hasRecentLoad, false);
  const dst = doneWorkout("2026-02-26", "bench", 1);
  dst.timeZone = "America/New_York";
  dst.createdAt = "2026-02-27T04:59:59Z";
  const limit = Date.parse(dst.createdAt) + 240 * 3_600_000;
  assert.equal(group([dst], "chest", new Date(limit), dst.timeZone).lastExposure?.hoursAgo, 240);
  assert.equal(group([dst], "chest", new Date(limit + 1), dst.timeZone).lastExposure, null);
});
