import test from "node:test";
import assert from "node:assert/strict";
import { WorkoutSession } from "../src/domain/WorkoutSession";
import { PreviousSets } from "../src/domain/PreviousSets";
import { WorkoutInput } from "../src/domain/WorkoutInput";
import { SetCompleteness } from "../src/domain/SetCompleteness";
import { makeWorkout, exerciseById } from "../src/lib/model";
import { newDraft, parseDraft } from "../src/lib/draft";
import { inputNumber, workoutViewMode } from "../src/components/workout/workoutViewHelpers";

const sample = () => {
  const w = makeWorkout(["bench"]);
  w.exercises[0].sets.forEach((s, i) => { s.weight = 82.5; s.reps = 8 - i; s.rir = i; });
  return w;
};

test("Мобильный зал: явный выбор важнее размера экрана и не нужен доступ к хранилищу", () => {
  assert.equal(workoutViewMode(null, true), true);
  assert.equal(workoutViewMode(null, false), false);
  assert.equal(workoutViewMode("list", true), false);
  assert.equal(workoutViewMode("gym", false), true);
  assert.equal(workoutViewMode("broken", true), true);
});

test("Новая тренировка: повторяем вес и повторы, но не усилие из истории или плана", () => {
  const w = sample();
  const next = WorkoutInput.proposal(w);
  assert.deepEqual(next.exercises[0].sets.map(s => [s.weight, s.reps, s.rir]), [[82.5, 8, null], [82.5, 7, null], [82.5, 6, null]]);
  assert.deepEqual(w.exercises[0].sets.map(s => s.rir), [0, 1, 2]);
  const sets = next.exercises[0].sets;
  sets[0].done = true;
  sets[0].rir = 0;
  sets[1].rir = 1.5;
  const adjusted = structuredClone(next);
  adjusted.exercises[0].sets.slice(1).forEach(s => { s.weight = 60; s.rir = 4; });
  const updated = WorkoutInput.proposal(adjusted, next);
  assert.deepEqual(updated.exercises[0].sets.map(s => s.rir), [0, 1.5, null]);
  assert.equal(updated.exercises[0].sets[1].weight, 60);
  adjusted.exercises[0].exerciseId = "squat";
  assert.equal(WorkoutInput.proposal(adjusted, next).exercises[0].sets[1].rir, null);
});

test("Перенос RIR только по выбору, черновик сохраняет выбор и источник отдыха", () => {
  const w = WorkoutInput.proposal(sample());
  const sets = w.exercises[0].sets;
  const d = newDraft(w);
  assert.deepEqual(WorkoutInput.edit(sets, 0, { rir: 0 }, true, false).map(s => s.rir), [0, null, null]);
  const repeated = WorkoutInput.edit(sets, 0, { rir: 0 }, true, true);
  assert.deepEqual(repeated.map(s => s.rir), [0, 0, 0]);
  const copy = WorkoutInput.edit(sets, 0, { weight: 85, reps: 6 }, true, false);
  assert.deepEqual(copy.map(s => [s.weight, s.reps]), [[85, 6], [85, 7], [85, 6]]);
  const active = { ...d, repeatRir: true, restSourceSetId: sets[1].id, restUntil: 50000, restFocus: { exerciseId: "bench", setId: sets[2].id } };
  const roundtrip = parseDraft(JSON.stringify(active))!;
  assert.equal(roundtrip.repeatRir, true);
  assert.equal(roundtrip.restSourceSetId, sets[1].id);
  assert.deepEqual(WorkoutInput.uncheckRest(roundtrip, sets[0].id), {});
  const reset = WorkoutInput.uncheckRest(roundtrip, sets[1].id);
  assert.equal(reset.restUntil, null);
  assert.equal(reset.restFocus, undefined);
  assert.equal(WorkoutInput.uncheckRest({ ...active, restUntil: null, pausedRest: 42 }, sets[1].id).pausedRest, null);
});

test("Шаг снаряда сохраняет сотые, а отметка не пропускает пустое время и невалидные поля", () => {
  assert.equal(inputNumber(1.25), "1,25");
  assert.equal(WorkoutInput.shiftLoad(61.25, 1.25), 62.5);
  assert.equal(WorkoutInput.shiftLoad(60, 1.25), 61.25);
  assert.equal(WorkoutInput.shiftLoad(0, 0.625), 0.625);
  assert.equal(WorkoutInput.shiftLoad(0.625, 0.625), 1.25);
  assert.equal(WorkoutInput.shiftLoad(0, -2.5), 0);
  assert.equal(WorkoutInput.shiftLoad(999, 2.5), 1000);
  const bench = exerciseById("bench")!;
  const t = { recording: { ...bench.recording, type: "duration" as const } };
  const s = { weight: 0, reps: 1 };
  const assisted = { recording: { ...bench.recording, loadMode: "assisted_bodyweight" as const } };
  assert.equal(SetCompleteness.missing(assisted, s), "assistance");
  assert.equal(SetCompleteness.missing(assisted, { ...s, assistanceKg: 0 }), null);
  assert.equal(SetCompleteness.missing(t, s), "duration");
  assert.equal(SetCompleteness.missing(t, { ...s, durationSeconds: 30 }), null);
  assert.equal(SetCompleteness.missing(bench, { ...s, weight: 60, rir: 11 }), "rir");
  assert.equal(SetCompleteness.missing(bench, { weight: 60, reps: 2.5 }), "reps");
  assert.equal(SetCompleteness.missing(bench, { ...s, weight: 60, rir: 0 }), null);
});


test("Повтор не подменяет пропущенные время, помощь и усилие значениями по умолчанию", () => {
  const previous = sample().exercises[0].sets[0];
  assert.deepEqual(PreviousSets.patch(previous, { timed: true, assistance: true }), { weight: 82.5, reps: 8 });
  const w = makeWorkout(["pullup-assisted"], [], "UTC", true);
  const [first, second] = w.exercises[0].sets;
  Object.assign(first, { done: true, assistanceKg: 0, reps: 10 });
  second.reps = 10;
  const { workout } = new WorkoutSession(w).withoutUnperformed();
  assert.deepEqual(workout.exercises[0].sets, [first]);
  assert.equal(w.exercises[0].sets.length, 3);
});
