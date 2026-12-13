import test from "node:test";
import assert from "node:assert/strict";
import { makeWorkout } from "../src/lib/model";
import { newDraft, parseDraft } from "../src/lib/draft";
import { gymSelectionKey } from "../src/components/workout/workoutViewHelpers";

test("the last edited row is not a rest notification, a completed set or a published note", () => {
  const workout = makeWorkout(["bench", "squat"]);
  const draft = newDraft(workout);
  const restFocus = { exerciseId: "bench", setId: workout.exercises[0].sets[1].id };
  const last = { exerciseId: "squat", setId: workout.exercises[1].sets[2].id };
  const resumeSet = { ...last, note: true };
  const exerciseNote = { ...last, value: "  Ещё не сохранено " };
  const raw = JSON.stringify({ ...draft, restFocus, resumeSet, exerciseNote, pausedRest: 87 });
  for (const mode of ["restore", "handoff"] as const) {
    const restored = parseDraft(raw, mode)!;
    assert.deepEqual(restored.restFocus, restFocus);
    assert.deepEqual(restored.resumeSet, resumeSet);
    assert.equal(restored.exerciseNote?.value, exerciseNote.value);
    assert.equal(restored.pausedRest, 87);
    assert.deepEqual(restored.workout, workout);
  }
});

test("stale, malformed or wrong-machine edit hints never invalidate a usable workout or attach a note to a different lift", () => {
  const draft = newDraft(makeWorkout(["bench", "squat"]));
  const setId = draft.workout.exercises[0].sets[0].id;
  for (const ref of [null, 8, "old", {}, { exerciseId: "squat", setId }, { exerciseId: "bench", setId: "gone" }]) {
    const restored = parseDraft(JSON.stringify({ ...draft, exerciseNote: ref, resumeSet: ref }))!;
    assert.equal(restored.exerciseNote, undefined);
    assert.equal(restored.resumeSet, undefined);
    assert.deepEqual(restored.workout, draft.workout);
  }
  const note = { exerciseId: "bench", setId, value: "A".repeat(301) };
  const read = (exerciseNote: unknown) => parseDraft(JSON.stringify({ ...draft, exerciseNote }))!.exerciseNote;
  assert.equal(read(note)?.value.length, 300);
  assert.equal(read({ ...note, machineInstanceId: "other-machine" }), undefined);
  assert.equal(read({ ...note, value: 42 }), undefined);
});

test("a session-only set selection is scoped to an account and a particular editing attempt", () => {
  const key = gymSelectionKey("a", "workout", 1);
  assert.notEqual(key, gymSelectionKey("b", "workout", 1));
  assert.notEqual(key, gymSelectionKey("a", "workout", 2));
});
