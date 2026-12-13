import test from "node:test";
import assert from "node:assert/strict";
import { PersonalExerciseFactory } from "../server/PersonalExerciseFactory";
import { validWorkout } from "../server/validation";
import { SetCompleteness } from "../src/domain/SetCompleteness";
import { WorkoutSession } from "../src/domain/WorkoutSession";
import { newDraft, parseDraft } from "../src/lib/draft";
import { makeWorkout } from "../src/lib/model";
import type { SetEntry } from "../src/lib/types";

async function timedWorkout() {
  const definition = await new PersonalExerciseFactory().create({
    familyId: "timed-sets-test",
    name: "Ходьба на время",
    equipment: "bodyweight",
    aliases: [],
    notes: "",
    recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "bilateral" },
  });
  const workout = makeWorkout([], [], "UTC");
  workout.exercises.push({
    exerciseId: definition.id,
    catalogRevision: 3,
    recordingSpecRevision: 3,
    muscleMappingRevision: 3,
    displayNameSnapshot: definition.name,
    externalDefinition: definition,
    sets: [],
  });
  const validate = (value: typeof workout) =>
    validWorkout(value, { importedExercises: new Map([[definition.id, definition]]) });
  return { definition, workout, sets: workout.exercises[0].sets, validate };
}

const set = (id: string, durationSeconds: number | undefined, fields?: Partial<SetEntry>): SetEntry =>
  ({ id, weight: 0, reps: 1, rir: null, done: false, warmup: false, durationSeconds, ...fields });

test("timed marks require whole seconds within the API range, not distance", async () => {
  const { definition } = await timedWorkout();
  for (const seconds of [undefined, 0, -1, 1.5, 86_401, NaN, Infinity]) {
    assert.equal(SetCompleteness.missing(definition, set("timed", seconds)), "duration");
  }
  for (const seconds of [1, 40, 86_400]) {
    assert.equal(SetCompleteness.missing(definition, set("timed", seconds)), null);
  }
});

test("finish drops incomplete unchecked timed rows but retains valid timed input and the original draft", async () => {
  const { workout, sets, validate } = await timedWorkout();
  const logged = set("logged", 40, { done: true });
  const unchecked = set("unchecked", 65, { distanceKm: 0.1 });
  sets.push(logged, set("blank", undefined), set("fractional", 2.5), unchecked);

  assert.throws(() => validate(workout), /Проверьте числовые поля/);
  const completed = new WorkoutSession(workout).completedWithDuration(15);
  const { workout: saved, removed } = new WorkoutSession(completed).withoutUnperformed();

  assert.equal(removed, 0);
  assert.deepEqual(saved.exercises[0].sets, [logged, unchecked]);
  assert.deepEqual(validate(saved).exercises[0].sets.map((s) => [s.id, s.durationSeconds, s.distanceKm, s.done]), [
    ["logged", 40, undefined, true],
    ["unchecked", 65, 0.1, false],
  ]);
  assert.equal(sets.length, 4);
  assert.equal(workout.duration, 0);
});

test("a legacy checked timed row needs repair before saving; valid checked work is preserved", async () => {
  const { workout, sets, validate } = await timedWorkout();
  const legacy = set("legacy", undefined, { done: true });
  const logged = set("logged", 40, { done: true });
  sets.push(set("blank", undefined), legacy, logged);
  const now = Date.now();
  const restored = parseDraft(JSON.stringify(newDraft(workout, false, now)), "restore", now);
  assert.ok(restored);
  const restoredSets = restored.workout.exercises[0].sets;
  const session = new WorkoutSession(restored.workout);
  assert.throws(() => session.completedWithDuration(10), /Ходьба на время, подход 2: Введи длительность/);
  assert.deepEqual(restoredSets.map((s) => [s.id, s.done, s.durationSeconds]), [
    ["blank", false, undefined], ["legacy", true, undefined], ["logged", true, 40],
  ]);

  const onlyLegacy = { ...restored.workout, exercises: [{ ...restored.workout.exercises[0], sets: [restoredSets[1]] }] };
  assert.throws(() => new WorkoutSession(onlyLegacy).completedWithDuration(10), /Введи длительность/);

  restoredSets[1] = { ...restoredSets[1], durationSeconds: 30 };
  const completed = session.completedWithDuration(10);
  const { workout: repaired } = new WorkoutSession(completed).withoutUnperformed();
  assert.deepEqual(validate(repaired).exercises[0].sets.map((s) => s.durationSeconds), [30, 40]);
});
