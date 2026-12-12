import test from "node:test";
import assert from "node:assert/strict";
import { VolumeLandmarksCalculator as Volume } from "../src/domain/VolumeLandmarks";
import { makeWorkout, muscleLoad } from "../src/lib/model";

function workout(id = "lat-pulldown", date = "2026-11-12") {
  const w = makeWorkout([id]);
  w.date = date;
  w.exercises[0].sets = Array.from({ length: 4 }, (_, i) => ({
    id: `s-${i}`, weight: 60, reps: 10, rir: 2, done: true, warmup: false,
  }));
  return w;
}

test("volume landmarks classify per-muscle MV / MEV / MAV / MRV phases accurately", () => {
  // Chest: MV 4, MEV 8, MAV 12–20, MRV 22
  assert.equal(Volume.assessMuscleVolume("chest", 0).phase, "no_sets");
  assert.equal(Volume.assessMuscleVolume("chest", 2).phase, "below_mv");
  assert.equal(Volume.assessMuscleVolume("chest", 5).phase, "maintenance");
  assert.equal(Volume.assessMuscleVolume("chest", 9).phase, "min_growth");
  assert.equal(Volume.assessMuscleVolume("chest", 14).phase, "optimal_growth");
  assert.equal(Volume.assessMuscleVolume("chest", 21).phase, "high_volume");
  assert.equal(Volume.assessMuscleVolume("chest", 24).phase, "overreaching");

  // Status compatibility
  assert.equal(Volume.assessMuscleVolume("chest", 0).status, "no_sets");
  assert.equal(Volume.assessMuscleVolume("chest", 5).status, "below_reference");
  assert.equal(Volume.assessMuscleVolume("chest", 12).status, "within_reference");
  assert.equal(Volume.assessMuscleVolume("chest", 24).status, "above_reference");
  assert.equal(Volume.assessMuscleVolume("chest", 21.5).phaseShort, "Высокий объём");
  assert.equal(Volume.assessMuscleVolume("chest", 22).status, "within_reference");
  assert.equal(Volume.assessMuscleVolume("chest", 22.5).phaseShort, "Выше ориентира");
  for (const n of [0, 0.5, 4, 8, 12, 21.5, 22, 22.5, 40]) {
    const r = Volume.assessMuscleVolume("chest", n);
    assert.doesNotMatch([r.phaseLabel, r.phaseShort, r.statusLabel, r.effectSummary, r.recommendation].join(" "), /перегруз|рост мышц|набор массы|запускает рост|риск|гипертрофи|детрениров|перетренир/i);
  }

  // Different muscles have distinct evidence-based brackets (e.g. back vs triceps)
  const back = Volume.getBracket("back");
  const triceps = Volume.getBracket("triceps");
  assert.ok(back.mev > triceps.mev);
  assert.ok(back.mrv > triceps.mrv);
});

test("fractional volume includes pulling assistance once per zone, but excludes stabilization", () => {
  const loads = muscleLoad([workout()]);
  const rows = Volume.assessWeeklyLoads(loads);
  const biceps = rows.find((m) => m.muscle === "biceps")!;
  assert.equal(biceps.directSets, 0);
  assert.equal(biceps.indirectSets, 4);
  assert.equal(biceps.actualSets, 2); // three elbow flexors are not three sets
  const squat = Volume.assessWeeklyLoads(muscleLoad([workout("squat")]));
  assert.equal(squat.find((m) => m.muscle === "core")!.actualSets, 0);
  assert.equal(squat.find((m) => m.muscle === "hamstrings")!.actualSets, 0);
});

test("seven-day volume includes both date boundaries and excludes older and future work", () => {
  const report = Volume.assessWeek([
    workout("bench", "2026-11-05"),
    workout("bench", "2026-11-06"),
    workout("bench", "2026-11-12"),
    workout("bench", "2026-11-13"),
  ], "2026-11-12");
  assert.equal(report.startDate, "2026-11-06");
  assert.equal(report.workingSets, 8);
  assert.equal(report.assessments.find((m) => m.muscle === "chest")!.actualSets, 8);
});

test("volume separates missing RIR from known close-to-failure work; warmups and undone sets never count", () => {
  const w = workout();
  const base = w.exercises[0].sets[0];
  w.exercises[0].sets = [
    { ...base, rir: 0 }, { ...base, rir: 3 }, { ...base, rir: 4 }, { ...base, rir: null },
    { ...base, warmup: true }, { ...base, done: false },
  ].map((set, i) => ({ ...set, id: `set-${i}` }));
  const report = Volume.assessWeek([w], w.date);
  assert.equal(report.workingSets, 4);
  assert.equal(report.unknownRirSets, 1);
  const back = report.assessments.find((m) => m.muscle === "back")!;
  const biceps = report.assessments.find((m) => m.muscle === "biceps")!;
  assert.equal(back.actualSets, 4);
  assert.equal(back.knownHardSets, 2);
  assert.equal(biceps.actualSets, 2);
  assert.equal(biceps.knownHardSets, 1);
});

test("rolling week crosses month/year boundaries and empty history stays empty", () => {
  const report = Volume.assessWeek([], "2027-01-03");
  assert.equal(report.startDate, "2026-12-28");
  assert.equal(report.workingSets, 0);
  assert.ok(report.assessments.every((r) => r.status === "no_sets" && r.progressPercent === 0));
});

function counted(id: string, date: string, exercise: string, n: number) {
  const w = workout(exercise, date);
  w.id = id;
  w.exercises[0].sets = Array.from({ length: n }, (_, i) => ({ ...w.exercises[0].sets[0], id: `${id}-${i}` }));
  return w;
}

const today = "2026-11-09";
const options = { now: new Date(`${today}T12:00:00Z`), timeZone: "UTC" };
const prior = ["2026-10-13", "2026-10-20", "2026-11-02"].map((date, i) => counted(`p${i}`, date, "bench", 20));

test("habitual volume compares 7 dates against three separate prior weeks, in each row's own units", () => {
  const current = [counted("a", "2026-11-03", "bench", 8), counted("b", "2026-11-06", "bench", 7), counted("c", today, "bench", 7)];
  const rep = Volume.assessWeek([...prior, ...current, counted("close", today, "close-grip-bench", 1), counted("old", "2026-10-12", "bench", 50), counted("future", "2026-11-10", "bench", 60)], today, options);
  assert.deepEqual(rep.baselineWindow, { from: "2026-10-13", through: "2026-11-02" });
  assert.equal(rep.overall.current, 23);
  assert.equal(rep.overall.deltaPct, 15);
  const chest = rep.assessments.find((r) => r.muscle === "chest")!;
  assert.equal(chest.actualSets, 22.5);
  assert.equal(chest.comparison.prior21, 60);
  assert.equal(chest.comparison.weeklyBaseline, 20);
  assert.equal(chest.comparison.deltaPct, 12.5);
  assert.equal(chest.comparison.maxSessionSets, 8);
  assert.equal(chest.comparison.sessions, 4); // two separate sessions on the same calendar date
  const noLegs = rep.assessments.find((r) => r.muscle === "quads")!;
  assert.equal(noLegs.comparison.deltaPct, null);
  assert.equal(noLegs.comparison.maxSessionSets, null);
  const alone = Volume.assessWeek([counted("one", today, "bench", 22)], today, options);
  const split = Volume.assessWeek(current, today, options);
  const compare = (r: typeof alone) => r.assessments.find((g) => g.muscle === "chest")!;
  assert.equal(compare(alone).actualSets, compare(split).actualSets);
  assert.equal(compare(alone).comparison.maxSessionSets, 22);
  assert.equal(compare(split).comparison.maxSessionSets, 8);
});

test("short or concentrated baseline stays unknown; absence of recent recordings is not -100%", () => {
  const scant = Volume.assessWeek([counted("s", prior[0].date, "bench", 80), counted("n", today, "bench", 10)], today, options);
  assert.equal(scant.overall.baselineWeeks, 1);
  assert.equal(scant.overall.weeklyBaseline, null);
  assert.equal(scant.overall.deltaPct, null);
  const noRecent = Volume.assessWeek(prior, today, options);
  assert.equal(noRecent.overall.weeklyBaseline, 20);
  assert.equal(noRecent.overall.deltaPct, null);
  assert.equal(noRecent.overall.direction, "no_current_records");
  const sparse = Volume.assessWeek([...prior.map((w, i) => counted(`s${i}`, w.date, "bench", 1)), counted("n", today, "bench", 30)], today, options);
  assert.equal(sparse.overall.deltaPct, null);
});

test("newer revisions moving across windows count once; reference overrides do not change facts or comparisons", () => {
  const old = counted("edit", "2026-11-02", "bench", 4);
  const updated = { ...old, date: today, revision: (old.revision ?? 0) + 1 };
  const history = [...prior, old, updated];
  const r = Volume.assessWeek(history, today, { ...options, volumeReferences: { chest: { mv: 1, mev: 2, mavLow: 3, mavHigh: 3, mrv: 3.5 } } });
  const chest = r.assessments.find((m) => m.muscle === "chest")!;
  assert.equal(chest.comparison.prior21, 60);
  assert.equal(chest.actualSets, 4);
  assert.equal(chest.bracket.mrv, 3.5);
  assert.equal(chest.status, "above_reference");
  assert.equal(chest.comparison.deltaPct, -80);
});

test("invalid counts cannot produce NaN or negative progress", () => {
  for (const value of [NaN, Infinity, -1])
    assert.throws(() => Volume.assessMuscleVolume("chest", value), RangeError);
});
