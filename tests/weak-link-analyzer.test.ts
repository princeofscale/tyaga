import test from "node:test";
import assert from "node:assert/strict";
import { WeakLinkAnalyzer, type BalanceAxisId } from "../src/domain/WeakLinkAnalyzer";
import { MachineRegistry } from "../src/domain/MachineRegistry";
import { OneRepMaxFormulas } from "../src/domain/OneRepMaxFormulas";
import { weakLinkPriorityRegions } from "../src/domain/WeakLinkPriority";
import { exerciseById, makeWorkout } from "../src/lib/model";
import type { SetEntry, Workout, WorkoutExercise } from "../src/lib/types";

const now = new Date("2026-11-27T12:00:00Z");
const profile = { timeZone: "UTC", now };
let id = 0;
const logged = (weight: number, patch: Partial<SetEntry> = {}): SetEntry =>
  ({ id: `test-set-${++id}`, weight, reps: 1, rir: null, warmup: false, done: true, ...patch });
function workout(date: string, rows: Array<[string, SetEntry, Partial<WorkoutExercise>?]>): Workout {
  const w = makeWorkout(rows.map(([exercise]) => exercise), [], "UTC");
  w.date = date;
  w.exercises = w.exercises.map((entry, i) => ({ ...entry, sets: [rows[i][1]], ...rows[i][2] }));
  return w;
}
const current = (rows: Parameters<typeof workout>[1]) => workout("2026-11-27", rows);
const axis = (r: ReturnType<WeakLinkAnalyzer["build"]>, id: BalanceAxisId) => r.axes.find((a) => a.id === id)!;

test("six hand-calculated ratios, directional scores, and the measured-axis mean", () => {
  const r = new WeakLinkAnalyzer([current([
    ["bench", logged(100)], ["row", logged(60)], ["ohp-bar", logged(65)],
    ["pullup", logged(0, { reps: 8 }), { bodyMassKg: 80 }],
    ["squat", logged(125)], ["deadlift-bar", logged(160)],
  ])], profile).build();
  assert.equal(OneRepMaxFormulas.epley(100, 1), 100, "one recorded repetition is the load, not a 3.3% bonus");
  const expected: Array<[BalanceAxisId, number, number, string]> = [
    ["row_vs_bench", 0.6, 54, "lagging"],
    ["ohp_vs_bench", 0.65, 99, "balanced"],
    ["vpull_vs_bench", (80 * (1 + 8 / 30)) / 100, 96, "balanced"],
    ["squat_vs_bench", 1.25, 92, "balanced"],
    ["hinge_vs_squat", 160 / 125, 95, "balanced"],
    ["row_vs_ohp", 60 / 65, 56, "lagging"],
  ];
  for (const [key, ratio, score, status] of expected) {
    const a = axis(r, key);
    assert.ok(Math.abs(a.ratio! - ratio) < 1e-8, key);
    assert.deepEqual([a.score, a.status], [score, status], key);
  }
  assert.equal(r.symmetryScore, 82);
  assert.equal(r.primaryWeakLink?.id, "row_vs_bench");
});

test("corridor edges are inclusive but display rounding cannot move an input across them", () => {
  for (const [kg, status, score, laggingKey] of [
    [79.96, "lagging", 84, "row"], [80, "balanced", 92, null],
    [105, "balanced", 88, null], [105.04, "dominant", 86, "bench"],
  ] as const) {
    const r = new WeakLinkAnalyzer([current([["bench", logged(100)], ["row", logged(kg)]])], profile).build();
    const a = axis(r, "row_vs_bench");
    assert.ok(Math.abs(a.ratio! - kg / 100) < 1e-8);
    assert.deepEqual([a.status, a.score, a.laggingKey], [status, score, laggingKey]);
    assert.deepEqual([r.symmetryScore, r.measuredAxes], [score, 1]);
    assert.equal(axis(r, "row_vs_ohp").score, null, "an unmeasured axis is not a zero score");
  }
});

test("the 120-calendar-day window does not fall back to old records or count unrelated sessions", () => {
  const older = workout("2026-07-30", [["row", logged(200)]]);
  const firstDay = workout("2026-07-31", [["row", logged(88)]]);
  const unrelated = workout("2026-11-26", [["lateral", logged(100)]]);
  const future = workout("2026-11-28", [["row", logged(250)]]);
  const today = current([["bench", logged(100)]]);
  const onlyOld = new WeakLinkAnalyzer([older, today], profile).build();
  assert.equal(axis(onlyOld, "row_vs_bench").status, "missing");
  const r = new WeakLinkAnalyzer([older, firstDay, unrelated, future, today], profile).build();
  assert.deepEqual(r.window, { from: "2026-07-31", through: "2026-11-27" });
  assert.equal(axis(r, "row_vs_bench").ratio, 0.88);
  assert.equal(r.patterns.row.sessions, 1);
});

test("body mass uses the recorded value before profile and never invents body mass or assistance", () => {
  const assisted = (assistanceKg: number | undefined, bodyMassKg?: number) =>
    current([["pullup-assisted", logged(0, { reps: 8, assistanceKg }), { bodyMassKg }]]);
  const r = new WeakLinkAnalyzer([assisted(25, 85)], { ...profile, bodyMassKg: 95 }).build();
  assert.equal(r.patterns.vpull.evidence?.effectiveLoadKg, 60);
  assert.ok(Math.abs(r.patterns.vpull.e1rmKg! - 76) < 1e-10);
  assert.deepEqual(r.patterns.vpull.evidence?.bodyMass, { kg: 85, source: "workout" });
  const fallback = new WeakLinkAnalyzer([assisted(30)], { ...profile, bodyMassKg: 80 }).build();
  assert.deepEqual(fallback.patterns.vpull.evidence?.bodyMass, { kg: 80, source: "current" });
  const little = new WeakLinkAnalyzer([assisted(70, 80)], profile).build();
  assert.equal(little.patterns.vpull.evidence?.effectiveLoadKg, 10, "do not floor 10 kg to 15 kg");
  for (const [w, missingReason] of [
    [assisted(10), "bodyMass"], [assisted(undefined, 80), "assistance"], [assisted(80, 80), "effectiveLoad"],
  ] as const) {
    const result = new WeakLinkAnalyzer([w], profile).build();
    assert.equal(result.patterns.vpull.e1rmKg, null);
    assert.ok(result.patterns.vpull.exclusions.includes(missingReason));
  }
  const weighted = new WeakLinkAnalyzer([current([["pullup-weighted", logged(20), { bodyMassKg: 75 }]])], profile).build();
  assert.equal(weighted.patterns.vpull.e1rmKg, 95);
});

test("dumbbell and one-arm proxies distinguish implement count, sets per side, and machine calibration", () => {
  const r = new WeakLinkAnalyzer([current([
    ["flat-db-press", logged(25, { reps: 6 })],
    ["row-single-cable", logged(90, { performedSides: "left" }), { performedSides: "both" }],
    ["row-single-cable", logged(30, { reps: 6, performedSides: "both" }), { performedSides: "left" }],
  ])], profile).build();
  // Two 25 kg dumbbells × 1.2 Epley × 1.075 variant conversion; two-side 30 kg cable × 1.2 × 2.
  assert.ok(Math.abs(r.patterns.bench.e1rmKg! - 64.5) < 1e-10);
  assert.equal(r.patterns.bench.evidence?.effectiveLoadKg, 50);
  assert.equal(r.patterns.row.e1rmKg, 72);
  assert.equal(r.patterns.row.evidence?.reps, 6);
  assert.ok(r.patterns.row.exclusions.includes("oneSide"));
  const machine = current([["row", logged(80)]]);
  const machineDraft = MachineRegistry.create();
  machine.exercises[0].machineSnapshot = MachineRegistry.fromDraft({
    ...machineDraft,
    nickname: "Тяга 2:1",
    model: { ...machineDraft.model, mechanism: "cable" },
    calibration: { pulleyRatio: 0.5 },
  });
  const calibrated = new WeakLinkAnalyzer([machine], profile).build();
  assert.equal(calibrated.patterns.row.e1rmKg, 40);
  assert.equal(calibrated.patterns.row.evidence?.machineFactor, 0.5);
});

test("time, warmups, unchecked or malformed, partial ROM, high reps and unknown historical units are not comparative evidence", () => {
  const timed = current([["pullup", logged(0, { durationSeconds: 30 }), { bodyMassKg: 150 }]]);
  const entry = timed.exercises[0];
  const base = exerciseById("pullup")!;
  entry.exerciseId = "custom:timed-pull:test";
  entry.catalogRevision = 3;
  entry.externalDefinition = {
    ...base,
    id: entry.exerciseId,
    catalogRevision: 3,
    custom: { familyId: "timed-pull", declaredZones: [] },
    recording: { ...base.recording, type: "duration" },
  };
  const rejected = [
    ["row", logged(400, { warmup: true })],
    ["row", logged(400, { done: false })],
    ["row", logged(400, { reps: 1.5 })],
    ["row", logged(400, { reps: 16 })],
    ["row", logged(400, { execution: { rom: "shortened_partial" } })],
    ["row", logged(400), { catalogRevision: 1 }],
  ] as Parameters<typeof workout>[1];
  assert.equal(new WeakLinkAnalyzer([current(rejected)], profile).build().patterns.row.e1rmKg, null);
  const timedPattern = new WeakLinkAnalyzer([timed], profile).build().patterns.vpull;
  assert.equal(timedPattern.e1rmKg, null);
  assert.deepEqual(timedPattern.exclusions, ["time"]);
});

test("the hypertrophy audit uses the denominator when the ratio is above the corridor", () => {
  const lagging = new WeakLinkAnalyzer([current([["bench", logged(100)], ["row", logged(60)]])], profile).build();
  assert.deepEqual(weakLinkPriorityRegions(lagging.axes), ["upper_back", "delt_rear"]);
  const dominant = new WeakLinkAnalyzer([current([["bench", logged(100)], ["row", logged(120)]])], profile).build();
  assert.deepEqual(weakLinkPriorityRegions(dominant.axes), ["chest_mid_lower", "chest_upper"]);
  const balanced = new WeakLinkAnalyzer([current([["bench", logged(100)], ["row", logged(90)]])], profile).build();
  assert.deepEqual(weakLinkPriorityRegions(balanced.axes), []);
});

test("the closest valid movement wins over a higher proxy and session counts do not count sets", () => {
  const lowerDirect = current([
    ["row-bent-bar", logged(82)],
    ["row-bent-bar", logged(80)],
    ["row", logged(120)],
  ]);
  const previous = workout("2026-11-26", [["row-bent-bar", logged(77)]]);
  const r = new WeakLinkAnalyzer([lowerDirect, previous], profile).build();
  assert.equal(r.patterns.row.e1rmKg, 82);
  assert.equal(r.patterns.row.sessions, 2);
  assert.equal(r.patterns.row.estimated, false);
});

test("nonfinite division has no balance score even when both input estimates exist", () => {
  const r = new WeakLinkAnalyzer([current([
    ["bench", logged(Number.MIN_VALUE)], ["row", logged(100)],
  ])], profile).build();
  assert.equal(r.patterns.bench.e1rmKg, Number.MIN_VALUE);
  assert.equal(axis(r, "row_vs_bench").score, null);
  assert.equal(r.symmetryScore, null);
});

test("sparse evidence identifies original facts and differentiates invalid, warmup and unchecked rows without scoring them", () => {
  const singleBench = current([["bench", logged(100)]]);
  const invalid = current([["row", logged(-5)]]);
  const warmup = workout("2026-11-26", [["row", logged(60, { warmup: true })]]);
  const unchecked = current([["ohp-bar", logged(60, { done: false })]]);
  const r = new WeakLinkAnalyzer([singleBench, invalid, warmup, unchecked], profile).build();
  assert.equal(axis(r, "row_vs_bench").score, null);
  assert.equal(r.symmetryScore, null);
  assert.equal(r.patterns.bench.evidence?.source.workout, singleBench);
  assert.equal(r.patterns.bench.evidence?.source.setId, singleBench.exercises[0].sets[0].id);
  assert.deepEqual(r.patterns.row.exclusions, ["invalidWeight", "warmup"]);
  assert.equal(r.patterns.row.rejectedSource?.source.workout, invalid);
  assert.deepEqual(r.patterns.ohp.exclusions, ["unchecked"]);
  assert.equal(r.patterns.ohp.rejectedSource, null);
  assert.equal(r.patterns.ohp.evidence, null);
});

test("original links use the same selected revision and set as the ratio", () => {
  const initial = current([["bench", logged(110)]]);
  const latest = { ...initial, revision: 3, exercises: [{ ...initial.exercises[0], sets: [logged(100)] }] };
  const working = current([["row", logged(90)]]);
  const r = new WeakLinkAnalyzer([initial, latest, working], profile).build();
  assert.equal(axis(r, "row_vs_bench").ratio, 0.9);
  assert.equal(r.symmetryScore, 100);
  assert.equal(r.patterns.bench.evidence?.source.workout, latest);
  assert.equal(r.patterns.bench.evidence?.source.setId, latest.exercises[0].sets[0].id);
  assert.equal(r.patterns.row.evidence?.source.workout, working);
});
