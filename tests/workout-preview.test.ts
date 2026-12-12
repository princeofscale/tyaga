import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MuscleReadiness } from "../src/domain/MuscleReadiness";
import { WorkoutPreview } from "../src/domain/WorkoutPreview";
import WorkoutPreviewCard from "../src/components/WorkoutPreviewCard";
import SessionInsights from "../src/components/SessionInsights";
import { DEFAULT_SETTINGS, makeWorkout, type Workout } from "../src/lib/model";

function session(
  id: string, date: string,
  entries: Array<{ exerciseId: string; sets: number; weight: number; reps: number; rir?: number | null }>,
  done = true,
): Workout {
  const w = makeWorkout(entries.map((e) => e.exerciseId), [], "UTC");
  w.id = id;
  w.date = date;
  delete w.createdAt;
  w.exercises = w.exercises.map((ex, i) => ({
    ...ex,
    sets: Array.from({ length: entries[i].sets }, (_, si) => ({
      id: `${id}-${i}-${si}`, weight: entries[i].weight, reps: entries[i].reps,
      rir: entries[i].rir === undefined ? 2 : entries[i].rir, warmup: false, done,
    })),
  }));
  return w;
}
const load = (exerciseId: string, sets: number, rir: number | null = 2) => ({ exerciseId, sets, weight: 80, reps: 8, rir });

// Fixed calendar reference; independent of the test runner's local date/zone.
const today = "2026-11-27";
const now = new Date(`${today}T12:00:00Z`);

test("Preview projects rolling fractional volume, axial units and comparable external tonnage", () => {
  const history = [session("old", "2026-11-24", [load("lat-pulldown", 6), load("curl-bar", 4)])];
  const plan = session("plan", today, [
    { exerciseId: "row-chest-supported", sets: 4, weight: 70, reps: 10 },
    { exerciseId: "lat-pulldown", sets: 4, weight: 65, reps: 10 },
    { exerciseId: "rear-delt-fly", sets: 4, weight: 10, reps: 15 },
    { exerciseId: "curl-bar", sets: 4, weight: 30, reps: 10 },
  ], false);
  const res = WorkoutPreview.analyze(plan, history, today, "UTC", { now, isLongLimbed: false });
  assert.equal(res.workingSets, 16);
  assert.equal(res.exerciseCount, 4);
  assert.ok(res.estMinutes >= 40 && res.estKcal > 150);
  // Only free weights are comparable; stacks must not add kilos to barbell tonnage.
  assert.equal(res.estimatedTonnageKg, 1200);
  assert.ok(res.tonnageComparison);
  const back = res.muscles.find((m) => m.muscle === "back")!;
  assert.equal(back.role, "primary");
  assert.deepEqual([back.beforeSets, back.directAdded, back.indirectAdded, back.addedSets, back.afterSets], [6, 8, 4, 10, 16]);
  assert.equal(res.bodyMap.back?.level, "primary");
  assert.ok(res.axialBefore !== null && res.axialAfter > res.axialBefore);
  assert.deepEqual(res.weekWindow, { from: "2026-11-21", through: today });
});

test("A plan does not create past facts. Three ordinary bench sets forecast 3 chest equivalents but 1.5 triceps", () => {
  const plan = session("empty", today, [load("bench", 3, null)], false);
  const before = structuredClone(plan);
  const res = WorkoutPreview.analyze(plan, [], today, "UTC", { now });
  assert.deepEqual(plan, before, "preview must not complete, modify or synthesize RIR in the source plan");
  assert.equal(res.axialBefore, null);
  assert.equal(res.plannedUnknownRir, 3);
  const triceps = res.muscles.find((m) => m.muscle === "triceps")!;
  assert.deepEqual([triceps.beforeSets, triceps.directAdded, triceps.indirectAdded, triceps.afterSets], [0, 0, 3, 1.5]);
  assert.equal(res.muscles.find((m) => m.muscle === "chest")?.afterSets, 3);
  assert.ok(res.targetHistory.length > 0);
  assert.ok(res.targetHistory.every((g) => !g.hasRecentLoad && g.residualLoadIndex === null && g.lastExposure === null));
  const markup = renderToStaticMarkup(createElement(WorkoutPreviewCard, { planned: plan, history: [], today, timeZone: "UTC", now }));
  assert.match(markup, /Последние 7 дней \+ план: 21\.11–27\.11/);
  assert.match(markup, /Нет данных/);
  assert.match(markup, /в плане 3 подх/);
  assert.doesNotMatch(markup, /готовност|свежие|можно тренирова/i);
});

test("Future preview anchors facts to local today, ignores future records and the opened session, and uses the configured reference", () => {
  const start = session("start", "2026-11-21", [load("bench", 2)]);
  const outside = session("expired", "2026-11-20", [load("bench", 10)]);
  const future = session("tomorrow", "2026-11-28", [load("bench", 10)]);
  const tonight = session("tonight", today, [load("bench", 7)]);
  tonight.createdAt = "2026-11-27T18:00:00Z";
  const saved = session("opened", today, [load("bench", 5)]);
  const planned = session("opened", "2026-12-10", [load("bench", 3)], false);
  const baseline = { mv: 0, mev: 1.5, mavLow: 2, mavHigh: 3, mrv: 4 };
  const result = WorkoutPreview.analyze(planned, [start, outside, future, tonight, saved], planned.date, "UTC", { now, volumeReferences: { triceps: baseline } });
  assert.deepEqual(result.weekWindow, { from: "2026-11-21", through: today });
  const chest = result.muscles.find((m) => m.muscle === "chest")!;
  assert.deepEqual([chest.beforeSets, chest.afterSets], [2, 5]);
  const tri = result.muscles.find((m) => m.muscle === "triceps")!;
  assert.deepEqual([tri.beforeSets, tri.afterSets, tri.mev, tri.mavLow, tri.mavHigh, tri.mrv], [1, 2.5, 1.5, 2, 3, 4]);
  assert.equal(tri.phaseAfter, "optimal_growth");
  // Previous Friday is outside weekly volume but within the ten-day history of actual work.
  assert.equal(result.targetHistory.find((g) => g.id === "chest")?.directSets10d, 12);
});

test("Preview uses the live local-load clock and exact target groups rather than unrelated shoulders/back", () => {
  const bench = session("h", "2026-11-26", [load("bench", 5)]);
  const zone = "Europe/Saratov";
  bench.timeZone = zone;
  bench.createdAt = "2026-11-26T19:30:00Z";
  const early = new Date("2026-11-26T20:15:00Z");
  const plan = session("p", today, [load("bench", 4)], false);
  const result = WorkoutPreview.analyze(plan, [bench], today, zone, { now: early });
  const live = MuscleReadiness.fromWorkoutsV2([bench], today, zone, early);
  assert.deepEqual(result.targetHistory.find((g) => g.id === "chest"), live.find((g) => g.id === "chest"));
  const front = session("front", today, [load("dip-weighted", 10, 0)]);
  const rear = session("rear", today, [load("rear-delt-fly", 4)], false);
  const rearResult = WorkoutPreview.analyze(rear, [front], today, "UTC", { now });
  assert.ok(rearResult.targetHistory.some((g) => g.id === "side_rear_delts"));
  assert.ok(!rearResult.targetHistory.some((g) => g.id === "front_delts"));
  const rdl = session("low", today, [load("rdl", 6, 0)]);
  const lats = session("lats", today, [load("lat-pulldown", 4)], false);
  const back = WorkoutPreview.analyze(lats, [rdl], today, "UTC", { now });
  assert.ok(!back.targetHistory.some((g) => g.id === "erectors"));
  assert.equal(back.targetHistory.find((g) => g.id === "lats_upper_back")?.residualLoadIndex, null);
});

test("RDL stabilization is a plan annotation and a separate historical observation, not direct back volume", () => {
  const plan = session("p", today, [load("rdl", 3)], false);
  const history = [session("fact", today, [load("rdl", 2)])];
  const res = WorkoutPreview.analyze(plan, history, today, "UTC", { now });
  assert.equal(res.plannedStabilization.find((g) => g.group === "erectors")?.sets, 3);
  assert.equal(res.muscles.find((m) => m.muscle === "back"), undefined);
  const low = res.targetHistory.find((g) => g.id === "erectors")!;
  assert.deepEqual([low.stabilizationSets10d, low.residualLoadIndex], [2, null]);
  const markup = renderToStaticMarkup(createElement(WorkoutPreviewCard, { planned: plan, history, today, now, timeZone: "UTC" }));
  assert.match(markup, /Поясница — 3 подх\./);
  assert.match(markup, /стабилизация: 2/);
});

test("SessionInsights includes the saved session, excludes unrelated groups and later sessions, never presents a training permission", () => {
  const bench = session("bench", today, [load("bench", 3, null)]);
  bench.createdAt = now.toISOString();
  const squat = session("squat", today, [load("squat", 1)]);
  const later = session("later", today, [load("bench", 7)]);
  later.createdAt = "2026-11-27T18:00:00Z";
  const settings = { ...DEFAULT_SETTINGS, timeZone: "UTC" };
  const squatMarkup = renderToStaticMarkup(createElement(SessionInsights, { workout: squat, settings, allWorkouts: [bench, squat] }));
  assert.doesNotMatch(squatMarkup, /грудь/i);
  const justSaved = renderToStaticMarkup(createElement(SessionInsights, { workout: bench, settings, allWorkouts: [squat, later] }));
  assert.match(justSaved, /Грудь<\/b> · прямые: 3 · менее часа назад · индекс 19,5 усл\. ед\./);
  assert.match(justSaved, /Трицепс<\/b> · косвенные: 3/);
  assert.match(justSaved, /без RIR: 3 подх\. \(множитель 1\)/);
  assert.doesNotMatch(justSaved, /готовност|ушли в восстановление|можно тренирова/i);
});
