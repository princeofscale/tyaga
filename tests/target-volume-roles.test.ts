import test from "node:test";
import assert from "node:assert/strict";
import { AnalyticsFacts } from "../src/domain/AnalyticsFacts";
import { BiomechanicsEngine } from "../src/domain/BiomechanicsEngine";
import { MuscleCoverage } from "../src/domain/MuscleCoverage";
import { OneRepMaxFormulas } from "../src/domain/OneRepMaxFormulas";
import { TrainingAnalytics } from "../src/domain/TrainingAnalytics";
import { TrainingVolume } from "../src/domain/TrainingVolume";
import { exerciseById } from "../src/lib/catalog";
import { makeWorkout } from "../src/lib/model";
import type { Exercise, Muscle, Workout } from "../src/lib/types";

const today = "2026-11-09";
const options = { now: new Date(`${today}T18:00:00Z`), timeZone: "UTC" };
function session(id: string, rirs: Array<number | null>): Workout {
  const w = makeWorkout([id], [], "UTC");
  w.date = today;
  w.exercises[0].sets = rirs.map((rir, i) => ({ id: `row-${i}`, weight: 60, reps: 10, rir, done: true, warmup: false }));
  return w;
}
const zone = (w: Workout, muscle: Muscle) => new TrainingAnalytics([w], options).zoneLoad().find((z) => z.id === muscle)!;
const week = (w: Workout) => BiomechanicsEngine.analyzeWeek([w], today, options);

test("flat barbell bench: three physical sets, 1800 kg·reps; fractional target volumes do not overwrite anatomy", () => {
  const w = session("bench", [2, 2, 2]);
  const before = structuredClone(w);
  const anatomy = structuredClone(exerciseById("bench")!);
  assert.equal(new AnalyticsFacts([w], options).sets().length, 3);
  assert.equal(TrainingVolume.summarize([w], "working", options).total, 1800);
  const report = week(w);
  assert.equal(report.workingSets, 3);
  assert.equal(report.effectiveSetsTotal, 2.85, "sum physical sets once, not one sum per muscle");
  for (const [muscle, direct, indirect] of [["chest", 3, 0], ["triceps", 0, 3], ["shoulders", 0, 3]] as const) {
    const group = zone(w, muscle);
    assert.deepEqual([group.direct, group.indirect, group.total], [direct, indirect, direct]);
    assert.equal(group.direct + 0.5 * group.indirect, muscle === "chest" ? 3 : 1.5);
    const bio = report.zones.find((z) => z.muscle === muscle)!;
    assert.deepEqual([bio.directSets, bio.indirectSets, bio.knownRirSets, bio.unknownRirSets], [direct, indirect, 3, 0]);
    assert.equal(bio.effectiveSets, muscle === "chest" ? 2.85 : 1.425);
  }
  const triceps = new TrainingAnalytics([w], options).anatomicalLoad().find((m) => m.id === "triceps-brachii")!;
  assert.deepEqual([triceps.direct, triceps.assisting], [3, 0]);
  assert.deepEqual(w, before);
  assert.deepEqual(exerciseById("bench"), anatomy);
});

test("close-grip bench, triceps isolation and incline press retain their own target roles", () => {
  for (const id of ["close-grip-bench", "triceps-push", "incline-db"]) {
    const w = session(id, [2]);
    const triceps = zone(w, "triceps");
    assert.deepEqual([triceps.direct, triceps.indirect], [1, 0], id);
  }
  const close = zone(session("close-grip-bench", [2]), "chest");
  assert.deepEqual([close.direct, close.indirect], [0, 1]);
});

test("legacy bench keeps its stored roles; a personal exercise based on bench is not the standard variant", () => {
  const w = session("bench", [2]);
  const entry = w.exercises[0];
  entry.catalogRevision = 1;
  const before = structuredClone(w);
  for (const mapping of ["recorded", "current"] as const) {
    const rows = new TrainingAnalytics([w], { ...options, mapping }).zoneLoad();
    const triceps = rows.find((m) => m.id === "triceps")!;
    assert.deepEqual([triceps.direct, triceps.indirect], [0, 1]);
  }
  assert.deepEqual(w, before);
  const base = exerciseById("bench")!;
  const personal: Exercise = { ...base, id: "custom:personal-press:1", catalogRevision: 3,
    custom: { familyId: "personal-press", basedOnExerciseId: "bench", declaredZones: [] },
    provenance: { ...base.provenance, reviewStatus: "user-declared" } };
  Object.assign(entry, { exerciseId: personal.id, catalogRevision: 3, externalDefinition: personal });
  const triceps = zone(w, "triceps");
  assert.deepEqual([triceps.direct, triceps.indirect], [1, 0]);
});

test("saved personal marking and unmarked exercises are never inferred from a bench-like name", () => {
  const base = exerciseById("bench")!;
  const personal: Exercise = { ...base, id: "custom:copy:target-volume", catalogRevision: 3,
    primary: [], secondary: ["triceps", "shoulders", "shoulders"], muscles: [],
    custom: { familyId: "copy", declaredZones: ["triceps", "triceps"] } };
  const w = session("bench", [2]);
  w.exercises[0] = { ...w.exercises[0], exerciseId: personal.id, catalogRevision: 3, externalDefinition: personal };
  const snapshot = structuredClone(w);
  for (const mapping of ["recorded", "current"] as const) {
    const rows = new TrainingAnalytics([w], { ...options, mapping }).zoneLoad();
    assert.equal(rows.find((z) => z.id === "chest")!.direct, 0);
    assert.equal(rows.find((z) => z.id === "triceps")!.direct, 1);
    assert.equal(rows.find((z) => z.id === "triceps")!.indirect, 0);
    const zones = BiomechanicsEngine.analyzeWeek([w], today, { ...options, mapping }).zones;
    assert.equal(zones.find((z) => z.muscle === "shoulders")!.indirectSets, 1);
    assert.equal(zones.find((z) => z.muscle === "triceps")!.directSets, 1);
  }
  assert.deepEqual(w, snapshot);
  const unmapped = { ...personal, custom: { ...personal.custom!, declaredZones: [] }, secondary: [] };
  w.exercises[0].externalDefinition = unmapped;
  assert.equal(MuscleCoverage.report([w], options).sets, 1);
  assert.equal(new TrainingAnalytics([w], options).zoneLoad().some((z) => z.direct || z.indirect), false);
});

test("unknown RIR is not a point estimate, confirmed hard set or zero-volume session", () => {
  const w = session("bench", [null, null, null]);
  const entry = w.exercises[0];
  const effort = OneRepMaxFormulas.setEffortProfile(10, null);
  assert.equal(effort.stimulus, null);
  assert.equal(effort.fatigue, null);
  const profile = BiomechanicsEngine.setProfile(entry, entry.sets[0]);
  assert.deepEqual([profile.stimulus, profile.sfr, profile.fatigueCost], [null, null, null]);
  const r = week(w);
  assert.deepEqual([r.workingSets, r.knownRirSets, r.unknownRirSets, r.hardSets], [3, 0, 3, 0]);
  assert.deepEqual([r.effectiveSetsTotal, r.avgSfr, r.avgRir], [null, null, null]);
  assert.equal(r.rirBands.unknown, 3);
  assert.equal(r.repZones.hypertrophy, 3);
  assert.equal(TrainingVolume.summarize([w], "working", options).total, 1800);
  for (const m of ["chest", "triceps", "shoulders"]) {
    const z = r.zones.find((item) => item.muscle === m)!;
    assert.deepEqual([z.directSets + z.indirectSets, z.knownRirSets, z.unknownRirSets, z.effectiveSets], [3, 0, 3, null]);
  }
  const withoutWork = r.zones.find((item) => item.muscle === "quads")!;
  assert.deepEqual([withoutWork.knownRirSets, withoutWork.unknownRirSets, withoutWork.effectiveSets], [0, 0, null]);
  assert.ok(!r.signals.some((signal) => signal.id === "balanced-week" || signal.id === "high-failure-ratio" || signal.id === "junk-volume"));
});

test("mixed RIR: only confirmed effort enters the stimulus sum and mean SFR; coverage counts physical rows", () => {
  const known = session("bench", [2, 2, 2, 6]);
  const mixed = session("bench", [2, null, 2, null, 2, 6]);
  const r = week(mixed), baseline = week(known);
  assert.deepEqual([r.workingSets, r.knownRirSets, r.unknownRirSets, r.hardSets], [6, 4, 2, 3]);
  assert.equal(r.effectiveSetsTotal, 3.2);
  assert.equal(r.avgSfr, baseline.avgSfr);
  assert.equal(r.avgRir, baseline.avgRir);
  const triceps = r.zones.find((z) => z.muscle === "triceps")!;
  assert.deepEqual([triceps.directSets, triceps.indirectSets, triceps.effectiveSets, triceps.hardSets], [0, 6, 1.6, 1.5]);
  assert.deepEqual([triceps.knownRirSets, triceps.unknownRirSets], [4, 2]);
  const mixedModerate = week(session("bench", [2, 2, 2, null]));
  assert.ok(!mixedModerate.signals.some((signal) => signal.id === "balanced-week"));
});

test("hard filter reports omitted unknowns once without removing them from the journal", () => {
  const w = session("bench", [null, null, null, 4, 3, 2]);
  const sets = w.exercises[0].sets;
  sets.push({ ...sets[0] }, { ...sets[0], id: "warm", warmup: true }, { ...sets[0], id: "pending", done: false });
  const before = structuredClone(w);
  const hard = { ...options, maxRir: 3 };
  assert.equal(week(w).unknownRirSets, 3);
  assert.equal(new AnalyticsFacts([w, w], options).sets().filter(({ set }) => set.rir === null).length, 3);
  assert.equal(new AnalyticsFacts([w], hard).sets().length, 2);
  assert.equal(new TrainingAnalytics([w], hard).zoneLoad().find((z) => z.id === "triceps")!.indirect, 2);
  assert.equal(new AnalyticsFacts([w], options).sets().length, 6);
  assert.deepEqual(w, before);
});

test("a missing RIR key in a sync snapshot is unknown, while malformed RIR values remain invalid", () => {
  const w = session("bench", [null, 2]);
  const entry = w.exercises[0];
  const missing = entry.sets[0];
  Reflect.deleteProperty(missing, "rir"); // Older JSON payload, before normalization; the source must stay unchanged.
  for (const [i, rir] of [NaN, Infinity, -1, 11, "2", false].entries()) {
    const bad = { ...missing, id: `bad-${i}` };
    Reflect.set(bad, "rir", rir);
    entry.sets.push(bad);
  }
  const facts = new AnalyticsFacts([w], options).read();
  assert.deepEqual(facts.sets.map((f) => f.set.rir), [null, 2]);
  assert.equal(facts.diagnostics.invalidSets, 6);
  assert.equal(Object.hasOwn(missing, "rir"), false);
  assert.equal(TrainingVolume.setLoadVolume(entry, missing), 600);
  assert.equal(TrainingVolume.summarize([w], "working", options).total, 1200);
  const r = week(w);
  assert.deepEqual([r.workingSets, r.knownRirSets, r.unknownRirSets, r.effectiveSetsTotal], [2, 1, 1, 0.95]);
  assert.equal(zone(w, "chest").direct, 2);
  assert.equal(new AnalyticsFacts([w], { ...options, maxRir: 3 }).sets().length, 1);
});

test("four marked rows cannot establish a week-wide effort warning among many unmarked rows", () => {
  for (const [rir, id] of [[0, "high-failure-ratio"], [6, "junk-volume"]] as const) {
    const sparse = week(session("bench", [rir, rir, rir, rir, ...Array<null>(20).fill(null)]));
    assert.deepEqual([sparse.knownRirSets, sparse.unknownRirSets], [4, 20]);
    assert.ok(!sparse.signals.some((s) => s.id === id));
    const covered = week(session("bench", [rir, rir, rir, rir, null]));
    const signal = covered.signals.find((s) => s.id === id);
    assert.ok(signal);
    assert.match(signal.detail, /4 из 4/);
    assert.match(signal.detail, /Без RIR: 1/);
  }
});
