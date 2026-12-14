import test from "node:test";
import assert from "node:assert/strict";
import { LockScreenWorkout, type LockScreenCompletion, type LockScreenOptions } from "../src/domain/LockScreenWorkout";
import { receiveLockSets } from "../src/services/receiveLockSets";
import { LaidDupPlan } from "../src/domain/LaidDupPlan";
import { WorkoutIdleClock } from "../src/domain/WorkoutIdleClock";
import { checkpointDraft, elapsedMs, newDraft, parseDraft, type Draft } from "../src/lib/draft";
import { DEFAULT_SETTINGS, exerciseById, makeExerciseEntry, makeWorkout } from "../src/lib/model";
import type { Exercise, SetEntry, WorkoutExercise } from "../src/lib/types";

const date = "2026-11-09", start = Date.parse(`${date}T12:00:00Z`), account = "account-A", M = 60_000;
const at = (minute: number) => start + minute * M;
const row = (id: string, patch: Partial<SetEntry> = {}): SetEntry => ({ id, done: false, warmup: false, reps: 8, weight: 60, rir: null, ...patch });
const entry = (id: string, sets: SetEntry[], supersetId?: string): WorkoutExercise => ({ ...makeExerciseEntry(id), sets, supersetId });
const draft = (...exercises: WorkoutExercise[]) => newDraft({ ...makeWorkout([], [], "UTC"), date, exercises }, false, start);
const opts = { settings: DEFAULT_SETTINGS };
const plan = (d: Draft, extra: Partial<LockScreenOptions> = {}, now = start) => LockScreenWorkout.plan(d, account, { ...opts, ...extra }, now);
function completion(d: Draft, index = 0, minute = 5): LockScreenCompletion {
  const p = plan(d)!;
  return { id: `tap-${index}`, startedAt: p.startedAt, accountId: p.accountId, workoutId: p.workoutId, completedAt: at(minute), step: p.steps[index] };
}

const plankEx: Exercise = { ...exerciseById("pushup")!, id: "custom:lock-plank", name: "Планка", catalogRevision: 3,
  custom: { familyId: "lock-plank", declaredZones: ["core"] }, recording: { ...exerciseById("pushup")!.recording, loadMode: "bodyweight", type: "duration" } };
const plank = (sets: SetEntry[]): WorkoutExercise => ({ exerciseId: plankEx.id, catalogRevision: 3, externalDefinition: plankEx, sets });

test("An active workout may show its clock without arming a blank, paused or backdated row", () => {
  const d = draft(entry("bench", [row("first", { weight: 0 }), row("second")]));
  const visible = { includeWaiting: true };
  const card = plan(d, visible, at(1))!;
  assert.equal(card.waiting, true);
  assert.deepEqual(card.steps, []);
  assert.equal(card.clockStart, start);
  assert.equal(plan({ ...d, clock: { elapsedMs: 10000, runningSince: null } }, visible, at(2)), null);
  assert.equal(plan({ ...d, retro: true }, visible), null);
  assert.equal(plan(d, visible, at(30)), null);
  assert.equal(plan({ ...d, clock: { elapsedMs: M, runningSince: at(2) } }, visible, at(3))?.clockStart, at(1));
});

test("card navigation never needs a timer and validates the displayed step before focusing", () => {
  const d = draft(entry("bench", [row("first"), row("second")]));
  const snapshot = plan(d, { selectedSetId: "second" })!;
  const open = { ...snapshot, id: "open-card", step: snapshot.steps[0] };
  assert.equal(d.restUntil, null);
  assert.deepEqual(LockScreenWorkout.cardTarget(d, account, open, at(1)), {
    focus: { id: "open-card", exerciseId: "bench", setId: "second" },
  });
  assert.equal(LockScreenWorkout.cardTarget(d, "other", open, at(1)), null);
  assert.equal(LockScreenWorkout.cardTarget({ ...d, startedAt: d.startedAt + 1 }, account, open, at(1)), null);
  assert.equal(LockScreenWorkout.cardTarget(d, account, open, at(30)), null);
  assert.equal(LockScreenWorkout.cardTarget(d, account, { ...open, step: { ...open.step, signature: "wrong" } }, at(1)), null);
  assert.equal(d.workout.exercises[0].sets[1].done, false);
  const next = LockScreenWorkout.apply(d, account, [completion(d)], at(6))!;
  assert.equal(LockScreenWorkout.cardTarget(next, account, open, at(6))?.focus?.setId, "second");
  assert.equal(LockScreenWorkout.cardTarget(next, account, { ...open, step: undefined }, at(6))?.focus?.setId, "second");
  next.workout.exercises[0].sets[1].weight++;
  assert.equal(LockScreenWorkout.cardTarget(next, account, open, at(6)), null);
});

test("lock screen displays exact values/units, seconds and RIR, without inventing fields", () => {
  const d = draft(entry("flat-db-press", [row("dumbbells", { weight: 21.25, rir: 0 })]),
    entry("pullup-assisted", [row("assist", { weight: 0, assistanceKg: 12.5 })]),
    plank([row("hold", { weight: 0, reps: 1, durationSeconds: 37, distanceKm: 0.125 })]));
  const p = plan(d)!;
  assert.deepEqual(p.steps.map((s) => s.detail), ["21,25 кг одной гантели × 8 повт. · RIR 0", "12,5 кг помощи × 8 повт.", "37 с · 0,125 км"]);
  assert.match(p.steps[0].label, /подход 1\/1/);
  assert.deepEqual(p.steps.map((s) => s.setId), ["dumbbells", "assist", "hold"]);
  assert.equal(p.expiresAt, at(30));
  assert.ok(d.workout.exercises.every((e) => !e.sets[0].done), "planning does not check the draft");
});

test("an incomplete/invalid row is a barrier: no skipping, filling from history or treating absent assistance as zero", () => {
  const first = entry("bench", [row("ok")]);
  for (const bad of [entry("squat", [row("bad", { weight: 0 })]), entry("squat", [row("bad", { reps: 0 })]),
    entry("squat", [row("bad", { reps: 1.5 })]), entry("squat", [row("bad", { weight: Infinity })]),
    entry("pullup-assisted", [row("bad", { weight: 0 })]), plank([row("bad", { weight: 0, reps: 1 })]),
    plank([row("bad", { weight: 10, reps: 1, durationSeconds: 30 })]), plank([row("bad", { weight: 0, reps: 2, durationSeconds: 30 })])]) {
    const d = draft(first, bad, entry("bench", [row("later")]));
    assert.deepEqual(plan(d, { history: [draft(first).workout] })!.steps.map((s) => s.setId), ["ok"]);
    assert.equal(plan(draft(bad, first)), null);
  }
  assert.equal(plan(draft(entry("pullup", [row("body", { weight: 0 })])))!.steps[0].detail, "свой вес × 8 повт.");
  assert.equal(plan(draft(entry("pushup", [row("extra", { weight: 2.5 })])))!.steps[0].detail, "2,5 кг дополнительного веса × 8 повт.");
  assert.equal(plan(draft(entry("db-row", [row("left", { performedSides: "left" })])))!.steps[0].detail, "60 кг одной гантели × 8 повт. на сторону · левая");
  assert.equal(plan(draft(entry("pullup-assisted", [row("zero", { weight: 0, assistanceKg: 0 })])))!.steps[0].detail, "0 кг помощи × 8 повт.");
  assert.equal(plan(draft(first, entry("squat", [row("ok")]))), null, "duplicate IDs are ambiguous even across exercises");
});

test("the queue alternates superset rounds, honours next/rest focus and keeps the editor's last-set rest", () => {
  const d = draft(entry("bench", [row("warm", { warmup: true }), row("A1"), row("A2")], "pair"),
    entry("squat", [row("B1"), row("B2")], "pair"));
  assert.deepEqual(plan(d)!.steps.map(({setId, restSeconds}) => [setId, restSeconds]),
    [["warm", 60], ["A1", 15], ["B1", 180], ["A2", 15], ["B2", 180]]);
  d.restFocus = { exerciseId: "squat", setId: "B2" };
  assert.equal(plan(d)!.steps[0].setId, "B2");
  assert.equal(plan(d, { selectedSetId: "A1" })!.steps[0].setId, "A1");
  d.workout.exercises[1].sets[1].done = true;
  assert.equal(plan(d)!.steps[0].setId, "warm");
  const long = draft(...["bench", "squat", "deadlift-bar"].map((id) => entry(id,
    Array.from({ length: 30 }, (_, i) => row(`${id}-${i}`)))));
  assert.equal(plan(long)!.steps.length, 64);
  for (const e of long.workout.exercises.slice(0, 2)) e.sets.forEach((s) => { s.done = true; });
  assert.equal(plan(long)!.steps.length, 30, "remaining rows are available on the next projection");
});

test("DUP rest, working index and deload use the same plan as the open editor", () => {
  const routines = LaidDupPlan.routines({ maxes: { squat: 120, bench: 80, deadlift: 140, ohp: 40 }, extras: true, light: false, startMonday: date });
  const r = routines.find((x) => x.periodization!.day === "pull2")!;
  const d = draft(entry("deadlift-bar", [row("warm", { warmup: true }), row("top", { reps: 1 }), row("backoff", { reps: 2 })]));
  d.workout.routineId = r.id;
  assert.deepEqual(plan(d, { routines })!.steps.map((s) => s.restSeconds), [60, 240, 240]);
  assert.notEqual(plan(d)!.steps[1].restSeconds, 240, "generic SmartRest would be wrong here");
  d.workout.notes = "Разгрузочная неделя";
  const laid = LaidDupPlan.planFor(r, date, { cycle: routines, workouts: [], accountId: account })!;
  assert.equal(plan(d, { routines })!.steps[1].restSeconds,
    LaidDupPlan.restSecondsForSet("pull2", "deadlift-bar", laid, { isTopSet: true, reps: 1, deload: true }));
});

test("DUP v2 lock-screen completion uses the next planned rest, not target RIR or an inferred start", () => {
  const target = { loadKg: 60, min: 8, max: 8, reps: 8, rir: 2, restSeconds: 185 };
  const log: NonNullable<SetEntry["laidV2"]> = { plan: { cycleId: "dup", scheduledDate: date, slot: "push1",
    week: 0, wave: 1, stimulus: "H", role: "wave", index: 0, context: "bench", target, mode: "normal" } };
  const d = draft(entry("bench", [row("A", { rir: 2, laidV2: log }), row("B", { rir: 0, laidV2: { ...log, rirSource: "explicit" } })]));
  const event = completion(d);
  assert.equal(event.step.restSeconds, 185);
  assert.doesNotMatch(event.step.detail, /RIR/);
  const duplicate = LockScreenWorkout.applyResult(d, account, [event, event], at(7));
  assert.deepEqual(duplicate.rejectedIds, []);
  const merged = duplicate.draft!;
  assert.equal(merged.restUntil, at(5) + 185_000);
  assert.equal(merged.restSourceSetId, "A");
  const [a, b] = merged.workout.exercises[0].sets;
  assert.equal(a.rir, null);
  assert.equal(a.laidV2?.endedAt, at(5));
  assert.equal(a.laidV2?.startedAt, undefined);
  assert.equal(a.laidV2?.rest, undefined);
  assert.equal(a.laidV2?.suppressed, true);
  assert.equal(b.rir, 0);
});

test("stale/foreign notifications never edit the row or move the clock, even if its old ID was reused", () => {
  const d = draft(entry("bench", [row("same-id")]));
  const e = completion(d);
  for (const bad of [{ ...e, accountId: "other" }, { ...e, workoutId: "other" }, { ...e, startedAt: start + 1 },
    { ...e, completedAt: start - 1 }, { ...e, completedAt: at(9) + 1 }, { ...e, step: { ...e.step, restSeconds: 15 } },
    { ...e, step: { ...e.step, label: "Другой подход" } }, { ...e, step: { ...e.step, detail: "90 кг" } }]) {
    const result = LockScreenWorkout.applyResult(d, account, [bad], at(9));
    assert.equal(result.draft, d);
    assert.deepEqual(result.rejectedIds, [e.id]);
  }
  const edits: Draft[] = [
    { ...d, workout: { ...d.workout, exercises: [entry("bench", [row("same-id", { reps: 9 })])] } },
    { ...d, workout: { ...d.workout, exercises: [entry("bench", [row("same-id", { weight: 61 })])] } },
    { ...d, workout: { ...d.workout, exercises: [entry("bench", [row("same-id", { rir: 0 })])] } },
    { ...d, workout: { ...d.workout, exercises: [entry("squat", [row("same-id")])] } },
    { ...d, workout: { ...d.workout, exercises: [] } },
    WorkoutIdleClock.edited(d, { ...d, workout: { ...d.workout, notes: "Уже редактировал" } }, at(6)),
  ];
  for (const changed of edits) {
    const result = LockScreenWorkout.applyResult(changed, account, [e], at(9));
    assert.equal(result.draft, changed);
    assert.deepEqual(result.rejectedIds, [e.id]);
  }
  assert.deepEqual(LockScreenWorkout.applyResult(null, account, [e], at(9)), {draft: null, rejectedIds: [e.id]});
});

test("tap starts the rest at the native timestamp, not unlock; double delivery never restarts it", () => {
  const d = draft(entry("bench", [row("A"), row("B")]));
  const e = completion(d, 0, 5);
  const result = LockScreenWorkout.applyResult(checkpointDraft(d, at(6)), account, [e, e], at(7));
  assert.deepEqual(result.rejectedIds, []);
  const merged = result.draft!;
  assert.deepEqual(merged.workout.exercises[0].sets.map(s => s.done), [true, false]);
  assert.deepEqual(merged.restFocus, {exerciseId: "bench", setId: "B"});
  assert.equal(merged.restUntil, at(5) + e.step.restSeconds * 1000);
  assert.deepEqual(merged.activity, { at: at(5), elapsedMs: 5 * M });
  assert.equal(elapsedMs(merged, at(7)), 7 * M);
  assert.equal(LockScreenWorkout.apply(merged, account, [e], at(11)), merged);
  assert.deepEqual(d.workout.exercises[0].sets.map(s => s.done), [false, false]);
});

test("cold start/idle review replays clicks in timestamp order and excludes hours after the last actual tap", () => {
  const d = draft(entry("bench", [row("A"), row("B"), row("C")]));
  const log = [completion(d, 1, 45), completion(d, 0, 20)];
  for (const now of [at(46), at(240)]) {
    const restored = parseDraft(JSON.stringify(d), "restore", now)!;
    assert.equal(restored.idleReview, true);
    const result = LockScreenWorkout.applyResult(restored, account, log, now);
    assert.deepEqual(result.rejectedIds, []);
    const merged = result.draft!;
    assert.deepEqual(merged.workout.exercises[0].sets.map(s => s.done), [true, true, false]);
    assert.equal(merged.restUntil, at(45) + log[0].step.restSeconds * 1000);
    assert.equal(merged.activity?.at, at(45));
    assert.equal(merged.clock.elapsedMs, 45 * M);
    assert.equal(merged.idleReview, now === at(240));
    assert.equal(merged.clock.runningSince, now === at(240) ? null : at(45));
    assert.equal(LockScreenWorkout.apply(merged, account, log, now), merged);
  }
});

test("at the inactivity limit, when explicitly paused, editing history or backdated: no command and no edit", () => {
  const d = draft(entry("bench", [row("A")]));
  const e = completion(d);
  assert.equal(plan(d, {}, at(30)), null);
  assert.equal(LockScreenWorkout.apply(d, account, [{ ...e, completedAt: at(30) }], at(31)), d);
  for (const invalid of [checkpointDraft(d, at(10), true), { ...d, manualDuration: true }, { ...d, retro: true },
    { ...d, editing: true }, { ...d, activity: undefined }, { ...d, workout: { ...d.workout, date: "2026-11-08" } }]) {
    assert.equal(plan(invalid, {}, at(10)), null);
    assert.equal(LockScreenWorkout.apply(invalid, account, [e], at(10)), invalid);
  }
});

test("Android inbox survives quota errors and an interrupted acknowledgement without restarting rest", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at(8) });
  let disk = draft(entry("bench", [row("A")]));
  const tap = completion(disk);
  let pending = [tap, { ...tap, id: "other", accountId: "another" }];
  let ackCalls = 0;
  const bridge = {
    lockEvents: async () => ({ events: pending }),
    acknowledgeLockSets: async (_id: string, ids: string[]) => {
      assert.equal(disk.workout.exercises[0].sets[0].done, true);
      if (++ackCalls === 1) throw new Error("connection lost after disk write");
      pending = pending.filter(e => !ids.includes(e.id));
    },
  };
  const warn = () => assert.fail("no stale events expected");
  assert.equal(await receiveLockSets(bridge, account, () => assert.fail(), () => false, warn), false);
  await assert.rejects(receiveLockSets(bridge, account, () => false, () => true, warn), /черновик/);
  assert.equal(ackCalls, 0);
  const commit = (apply: (d: Draft) => Draft) => { disk = apply(disk); return true; };
  await assert.rejects(receiveLockSets(bridge, account, commit, () => true, warn), /connection lost/);
  const firstRest = disk.restUntil;
  t.mock.timers.tick(M);
  assert.equal(await receiveLockSets(bridge, account, commit, () => true, warn), true);
  assert.equal(disk.restUntil, firstRest);
  assert.deepEqual(pending.map(e => e.id), ["other"]);
});
