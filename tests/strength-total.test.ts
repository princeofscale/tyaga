import test from "node:test";
import assert from "node:assert/strict";
import { StrengthTotal } from "../src/domain/StrengthTotal";
import { PersonalRecordsCalculator } from "../src/domain/PersonalRecords";
import { makeWorkout } from "../src/lib/model";
import type { Workout } from "../src/lib/types";

function done(date: string, items: [id: string, weight: number, reps: number][]): Workout {
  const w = makeWorkout(items.map(([id]) => id), [], "UTC", true);
  w.date = date;
  w.exercises = w.exercises.map((e, i) => ({
    ...e,
    sets: [{ id: `s-${date}-${i}`, weight: items[i][1], reps: items[i][2], rir: 1, warmup: false, done: true }],
  }));
  return w;
}

test("StrengthTotal calculates Big-3 e1RM total, BW multiplier, shares, and next milestone", () => {
  const history = [
    done("2026-11-02", [["squat", 120, 1], ["bench", 100, 1]]),
    done("2026-11-05", [["deadlift-bar", 160, 1], ["ohp-bar", 65, 1]]),
  ];
  const summary = StrengthTotal.fromWorkouts(history, "UTC", 80, new Date("2026-11-10T12:00:00Z"));
  assert.equal(summary.totalKg, 380);
  assert.equal(summary.countedLifts, 3);
  assert.equal(summary.relativeBw, 4.75);
  assert.equal(summary.lifts.ohp.e1rmKg, 65);
  assert.equal(summary.milestone.nextKg, 400);
  assert.equal(summary.milestone.remainingKg, 20);
  assert.equal(summary.shares.squat + summary.shares.bench + summary.shares.deadlift, 100);
});

test("StrengthTotal handles empty history honestly without inventing numbers", () => {
  const summary = StrengthTotal.fromWorkouts([], "UTC", 75, new Date("2026-11-10T12:00:00Z"));
  assert.equal(summary.totalKg, 0);
  assert.equal(summary.countedLifts, 0);
  assert.equal(summary.relativeBw, null);
  assert.equal(summary.milestone.nextKg, 100);
  assert.equal(summary.lifts.squat.e1rmKg, null);
});

test("missing SBD has no total, no bodyweight multiplier, and does not erase individual records", () => {
  const w = done("2026-11-02", [["deadlift-bar", 200, 1], ["ohp-bar", 60, 1]]);
  const r = StrengthTotal.fromWorkouts([w], "UTC", 83, new Date("2026-11-10T12:00:00Z"));
  assert.equal(r.totalKg, 0);
  assert.equal(r.countedLifts, 1);
  assert.deepEqual(r.missingLifts, ["squat", "bench"]);
  assert.equal(r.relativeBw, null);
  assert.equal(r.lifts.deadlift.e1rmKg, 200);
  assert.equal(r.lifts.ohp.e1rmKg, 60);
});

test("canonical ids, not display text, determine SBD; 11–12 reps stay in ordinary records, not in the index", () => {
  const w = done("2026-11-02", [["bench", 45, 10], ["bench", 90, 11], ["close-grip-bench", 175, 1], ["front-squat", 210, 1]]);
  w.exercises[2].displayNameSnapshot = "Жим штанги лёжа узким хватом";
  w.exercises[3].displayNameSnapshot = "Приседания со штангой"; // A user-editable label never promotes a variant.
  const now = new Date("2026-11-10T12:00:00Z");
  const r = StrengthTotal.fromWorkouts([w], "UTC", 83, now);
  assert.equal(r.lifts.bench.e1rmKg, 60);
  assert.equal(r.lifts.squat.e1rmKg, null);
  const pr = new PersonalRecordsCalculator([w], now).calculateRecords("UTC").find((p) => p.exerciseId === "bench");
  assert.equal(pr?.bestE1rm?.e1rm, 123); // 90 × (1 + 11/30) is still a valid personal record.
});

test("StrengthTotal.weekdayPulse aggregates workouts across Mon–Sun and finds peak day", () => {
  const history = [
    done("2026-11-09", [["bench", 80, 5]]), // Пн
    done("2026-11-11", [["squat", 100, 5]]), // Ср
    done("2026-11-16", [["bench", 82.5, 5]]), // Пн
  ];
  const pulse = StrengthTotal.weekdayPulse(history, "UTC", new Date("2026-11-20T12:00:00Z"));
  assert.deepEqual(pulse.counts, [2, 0, 1, 0, 0, 0, 0]);
  assert.equal(pulse.max, 2);
  assert.equal(pulse.total, 3);
  assert.equal(pulse.peakWeekday, 0);
});
