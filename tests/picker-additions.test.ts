import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ExerciseLibrary from "../src/components/ExerciseLibrary";
import { PickerAdditions } from "../src/domain/PickerAdditions";
import { WorkoutInput } from "../src/domain/WorkoutInput";
import { WorkoutSession } from "../src/domain/WorkoutSession";
import { newDraft, type Draft } from "../src/lib/draft";
import { exerciseCatalog, makeExerciseEntry, makeWorkout, type Routine, type WorkoutExercise } from "../src/lib/model";

const back = "back-extension-weighted";
const press = "french-press-cable";
function append(draft: Draft, entry: WorkoutExercise): Draft {
  const next = new WorkoutSession(draft.workout).add(entry);
  return { ...draft, workout: WorkoutInput.proposal(next, draft.workout) };
}

test("Отмена не последнего выбора сохраняет старые подходы, таймер, удалённые строки и другие добавления", () => {
  const original = newDraft(makeWorkout(["bench", "row"]));
  const bench = original.workout.exercises[0].sets[0];
  bench.done = true;
  original.restSourceSetId = bench.id;
  original.pausedRest = 42;
  original.removals = [{ kind: "exercise", index: 1, exercise: makeExerciseEntry("squat") }];
  const first = makeExerciseEntry(back, [], original.workout.date, "UTC", true);
  first.sets[0].weight = 15; // From history: nonzero does not itself mean a user edit.
  const second = makeExerciseEntry(press, [], original.workout.date, "UTC", true);
  const draft = append(original, first);
  const picker = new PickerAdditions().record(original, first).record(draft, second);
  const both = append(draft, second);
  both.workout.notes = "Правка после открытия";
  assert.deepEqual(picker.undoableIds(both), [back, press]);
  assert.equal(picker.undo(both, "bench"), both);
  assert.equal(picker.record(both, both.workout.exercises[1]).undo(both, "row"), both);
  const one = picker.undo(both, back);
  assert.deepEqual(one.workout.exercises, [...original.workout.exercises, second]);
  assert.deepEqual(picker.undoableIds(one), [press]);
  assert.equal(picker.undo(one, back), one);
  assert.deepEqual(picker.undo(one, press), { ...original, workout: { ...original.workout, notes: both.workout.notes } });
  assert.deepEqual(new PickerAdditions().undoableIds(both), []);
});

test("Устаревшая отмена не затрагивает изменённый подход, заметку, другую запись и другую сессию", () => {
  const original = newDraft();
  const entry = makeExerciseEntry(back, [], original.workout.date, "UTC", true);
  const picker = new PickerAdditions().record(original, entry);
  const draft = append(original, entry);
  const pos = { setId: entry.sets[0].id, exerciseId: back };
  const changes: ((d: Draft, row: WorkoutExercise) => void)[] = [
    (_, row) => { row.sets[0].done = true; },
    (_, row) => { row.sets[2].weight = 10; },
    (_, row) => { row.sets.pop(); },
    (_, row) => { row.equipmentNote = "Другая скамья"; },
    (d) => { d.startedAt++; },
    (d) => { d.workout.id = "another"; },
    (d) => { d.exerciseNote = { ...pos, value: "Сохранить" }; },
    (d) => { d.restFocus = pos; },
    (d) => { d.restSourceSetId = pos.setId; },
    (d) => { d.resumeSet = pos; },
    (d) => { d.manualSetEdits = [{ ...pos, before: { reps: 8 } }]; },
    (d) => { d.workout.exercises[0] = makeExerciseEntry(back, [], d.workout.date, "UTC", true); },
  ];
  for (const change of changes) {
    const latest = structuredClone(draft);
    change(latest, latest.workout.exercises[0]);
    assert.deepEqual(picker.undoableIds(latest), [], change.toString());
    assert.equal(picker.undo(latest, back), latest, change.toString());
  }
});

test("На лимите программы остаётся доступна только отмена новой строки", () => {
  const ids = exerciseCatalog.curatedExercises().filter((e) => e.id !== press).slice(0, 29).map((e) => e.id);
  const routine: Routine = {
    id: "routine", name: "День 1", notes: "", days: [1], exercises: makeWorkout(ids).exercises,
    restSeconds: 90, progression: "repeat", repMin: 8, repMax: 10, incrementKg: 2.5, revision: 1,
  };
  const entry = makeExerciseEntry(press);
  const picker = new PickerAdditions().record(routine, entry);
  const full = { ...routine, exercises: [...routine.exercises, entry] };
  const html = renderToStaticMarkup(createElement(ExerciseLibrary, {
    picker: true, selectedIds: [...ids, press], undoableIds: picker.undoableIds(full), limitReached: true,
    onAdd() {}, onDetail() {}, onUndoAdd() {},
  }));
  const buttons = html.match(/<button[^>]*class="exlib-icon-btn is-primary[^"]*"[^>]*>/g) ?? [];
  const enabled = buttons.filter((button) => !button.includes("disabled"));
  assert.equal(enabled.length, 1);
  assert.match(enabled[0], /Отменить добавление: Французский жим в блоке/);
  assert.deepEqual(picker.undo(full, press), routine);
});
