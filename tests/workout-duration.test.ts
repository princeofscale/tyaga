import test from "node:test";
import assert from "node:assert/strict";
import { WorkoutDuration } from "../src/domain/WorkoutDuration";
import { checkpointDraft, elapsedMs, newDraft, parseDraft, resumeDraftClock } from "../src/lib/draft";
import { makeWorkout } from "../src/lib/model";

const MINUTE = 60_000;
const START = Date.parse("2026-11-10T18:00:00Z");
const zone = "Europe/Astrakhan";
function makeDraft() {
  const workout = makeWorkout(["bench"], [], zone);
  workout.date = "2026-11-10";
  const set = workout.exercises[0].sets[0];
  Object.assign(set, { done: true, weight: 70, reps: 8 });
  return { draft: newDraft(workout, false, START), id: set.id };
}

test("ordinary active checkout uses the clock, but idle checkpoints never masquerade as set activity", () => {
  const { draft, id } = makeDraft();
  const logged = WorkoutDuration.markCompletedSet(draft, id, START + 37 * MINUTE);
  assert.deepEqual(WorkoutDuration.resolve(logged, zone, START + 45 * MINUTE), { kind: "ready", minutes: 45 });
  let unattended = logged;
  for (let minute = 38; minute <= 360; minute++) unattended = checkpointDraft(unattended, START + minute * MINUTE);
  assert.deepEqual(WorkoutDuration.resolve(unattended, zone, START + 360 * MINUTE), {
    kind: "review", source: "last-set", minutes: 37, clockMinutes: 360,
  });
  assert.equal(unattended.workout.exercises[0].sets[0].done, true);
  assert.equal(unattended.workout.exercises[0].sets[0].weight, 70);
});

test("an interrupted background clock keeps measured time, not the idle interval or a fabricated minute", () => {
  const { draft, id } = makeDraft();
  const logged = WorkoutDuration.markCompletedSet(draft, id, START + 37 * MINUTE);
  const checked = checkpointDraft(logged, START + 6 * 60 * MINUTE);
  assert.equal(elapsedMs(checked), 37 * MINUTE);
  assert.equal(checked.clock.runningSince, null);
  assert.equal(checked.clock.interrupted, true);
  const restored = parseDraft(JSON.stringify(checked))!;
  assert.deepEqual(restored.lastCompletedSet, logged.lastCompletedSet);
  assert.deepEqual(WorkoutDuration.resolve(restored, zone, START + 6 * 60 * MINUTE), {
    kind: "review", source: "last-set", minutes: 37, clockMinutes: 37,
  });
  const resumed = resumeDraftClock(restored, START + 6 * 60 * MINUTE);
  assert.equal(elapsedMs(resumed, START + 6 * 60 * MINUTE + 5 * MINUTE), 42 * MINUTE);
  assert.equal(resumed.workout, restored.workout);
});

test("an old draft without a valid matching timestamp requires explicit minutes", () => {
  const { draft, id } = makeDraft();
  const legacy = parseDraft(JSON.stringify(draft))!;
  const now = START + 5 * 60 * MINUTE;
  const unknown = { kind: "review", source: "unknown", minutes: null, clockMinutes: null };
  assert.deepEqual(WorkoutDuration.resolve(legacy, zone, now), unknown);
  assert.deepEqual(WorkoutDuration.resolve(draft, zone, now), unknown);
  const marked = WorkoutDuration.markCompletedSet(draft, id, START + 37 * MINUTE);
  const parsed = parseDraft(JSON.stringify({ ...marked, lastCompletedSet: { ...marked.lastCompletedSet, elapsedMs: 86400000 } }))!;
  assert.equal(parsed.lastCompletedSet, undefined);
  marked.workout.exercises[0].sets[0].done = false;
  assert.deepEqual(WorkoutDuration.resolve(marked, zone, now), { ...unknown, clockMinutes: 37 });
});

test("explicit pause excludes idle time and stays put after reload; manual values beat stale live and retro estimates", () => {
  const { draft, id } = makeDraft();
  const logged = WorkoutDuration.markCompletedSet(draft, id, START + 20 * MINUTE);
  const paused = checkpointDraft(logged, START + 25 * MINUTE, true);
  const restored = parseDraft(JSON.stringify(paused))!;
  assert.equal(restored.clock.pausedByUser, true);
  const now = START + 6 * 60 * MINUTE;
  assert.deepEqual(WorkoutDuration.resolve(restored, zone, now), { kind: "ready", minutes: 25 });
  assert.deepEqual(WorkoutDuration.resolve({ ...draft, retro: true }, zone, now), {
    kind: "review", source: "estimate", minutes: 10, clockMinutes: null,
  });
  for (const flags of [{ manualDuration: true }, { retro: true, manualDuration: true }, { editing: true }]) {
    assert.deepEqual(WorkoutDuration.resolve({ ...draft, ...flags, workout: { ...draft.workout, duration: 52.5 } }, zone, now), {
      kind: "ready", minutes: 52.5,
    });
  }
  assert.equal(WorkoutDuration.isValid(null), false);
  assert.equal(WorkoutDuration.isValid(-1), false);
  assert.equal(WorkoutDuration.isValid(1441), false);
});

test("a live workout crossing local midnight is not treated as a retro entry", () => {
  const { draft, id } = makeDraft();
  const logged = WorkoutDuration.markCompletedSet(draft, id, START + 112 * MINUTE);
  const afterMidnight = START + 130 * MINUTE;
  assert.deepEqual(WorkoutDuration.resolve(logged, zone, afterMidnight), { kind: "ready", minutes: 130 });
  assert.deepEqual(WorkoutDuration.resolve({ ...draft, workout: { ...draft.workout, date: "2026-11-09" } }, zone, START + 30 * MINUTE), {
    kind: "review", source: "estimate", minutes: 10, clockMinutes: null,
  });
});
