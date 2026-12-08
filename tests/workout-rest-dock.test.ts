import test from "node:test";
import assert from "node:assert/strict";
import { PersonalExerciseFactory } from "../server/PersonalExerciseFactory";
import { WorkoutFlow } from "../src/domain/WorkoutFlow";
import { WorkoutSetReceipt as Receipt } from "../src/domain/WorkoutSetReceipt";
import { WorkoutDuration } from "../src/domain/WorkoutDuration";
import { entrySpec } from "../src/lib/catalog";
import { newDraft, parseDraft } from "../src/lib/draft";
import type { SetEntry, WorkoutExercise } from "../src/lib/types";

const minute = 60_000;
const start = Date.UTC(2026, 10, 10, 10);
const set = (id: string, patch: Partial<SetEntry> = {}): SetEntry => ({ id, weight: 70, reps: 8, rir: 2, done: false, warmup: false, ...patch });
const entry = (exerciseId: string, ...sets: SetEntry[]): WorkoutExercise => ({ ...entrySpec(exerciseId), sets });
const live = (exercises: WorkoutExercise[]) => newDraft({ id: "live", date: "2026-11-10", timeZone: "UTC", name: "Тест", notes: "", duration: 0, exercises }, false, start);
const flow = (draft: ReturnType<typeof live>) => new WorkoutFlow(draft.workout.exercises);
const mark = (draft: ReturnType<typeof live>, id: string, exerciseId: string) => WorkoutDuration.markCompletedSet(draft, id, start + 35 * minute, exerciseId);

test("receipt follows an explicitly selected unfinished set, otherwise the real successor even when wrapping", () => {
  const draft = mark(live([
    entry("bench", set("earlier"), set("latest", { done: true })),
    entry("db-row", set("warmup", { warmup: true }), set("manual", { weight: 18, reps: 9 })),
  ]), "latest", "bench");
  const positions = flow(draft);
  const recorded = Receipt.recorded(draft, positions);
  assert.equal(recorded?.set.id, "latest");
  assert.equal(Receipt.upcoming(positions, null, recorded)?.set.id, "warmup");
  const manual = Receipt.upcoming(positions, "manual", recorded)!;
  assert.equal(manual.set.id, "manual");
  assert.equal(Receipt.setNumber(manual), "подход 1/1");
  assert.equal(Receipt.amount(manual, true), "18 кг одной гантели × 9 / ст.");
  assert.equal(Receipt.upcoming(positions, "latest", recorded)?.set.id, "warmup");
  const wrap = mark(live([entry("bench", set("left"), set("final-index", { done: true }))]), "final-index", "bench");
  assert.equal(Receipt.upcoming(flow(wrap), "final-index", Receipt.recorded(wrap, flow(wrap)))?.set.id, "left");
});

test("last mark clears an existing deadline and rest focus when there are no unfinished sets", () => {
  const draft = mark(live([entry("bench", set("final", { done: true }))]), "final", "bench");
  const next = Receipt.upcoming(flow(draft), "final", Receipt.recorded(draft, flow(draft)));
  assert.equal(next, undefined);
  assert.deepEqual(Receipt.restAfter(next, start, 90), { restUntil: null, pausedRest: null, restFocus: undefined });
  const first = flow(draft).positions[0];
  assert.deepEqual(Receipt.restAfter(first, start, 120), {
    restUntil: start + 2 * minute, pausedRest: null, restFocus: { exerciseId: "bench", setId: "final" },
  });
});

test("correction still marks only the same set completed, without changing timers or its completion instant", () => {
  const draft = mark(live([
    entry("bench", set("warmup", { done: true, warmup: true }), set("recorded", { done: true }), set("next")),
    entry("lat-pulldown", set("other")),
  ]), "recorded", "bench");
  const pause = { ...draft, restUntil: null, pausedRest: 52, restFocus: { exerciseId: "bench", setId: "next" } };
  const result = Receipt.correct(pause, "recorded", { weight: "72.5", reps: "7", rir: "" });
  assert.ok("draft" in result);
  const { workout, ...session } = result.draft;
  const { workout: old, ...oldSession } = pause;
  assert.deepEqual(session, oldSession);
  assert.deepEqual(workout.exercises[0].sets[1], { ...old.exercises[0].sets[1], weight: 72.5, reps: 7, rir: null });
  assert.equal(workout.exercises[0].sets[0], old.exercises[0].sets[0]);
  assert.equal(workout.exercises[0].sets[2], old.exercises[0].sets[2]);
  assert.equal(workout.exercises[1], old.exercises[1]);
  assert.equal(WorkoutDuration.resolve(result.draft, "UTC", start + 180 * minute).kind, "review");
  assert.equal(parseDraft(JSON.stringify(result.draft))?.lastCompletedSet?.exerciseId, "bench");
  for (const invalid of [{ weight: "0" }, { weight: "" }, { reps: "0" }, { reps: "8.5" }, { rir: "11" }])
    assert.ok("error" in Receipt.correct(pause, "recorded", invalid));
  assert.ok("error" in Receipt.correct(pause, "next", { weight: "90" }));
  assert.equal(Receipt.recorded({ ...pause, lastCompletedSet: { ...pause.lastCompletedSet!, exerciseId: "db-row" } }, flow(pause)), undefined);
});

test("hold correction stays per-side with a single elapsed value and assistance can be zero", async () => {
  const personal = await new PersonalExerciseFactory().create({
    familyId: "rest-dock-hold", name: "Боковая планка", equipment: "bodyweight", aliases: [], notes: "",
    recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "unilateral" },
  });
  const hold = mark(live([{
    exerciseId: personal.id, catalogRevision: personal.catalogRevision,
    displayNameSnapshot: personal.name,
    externalDefinition: { ...personal, recording: { ...personal.recording, allowDistance: false } },
    sets: [set("hold", { weight: 0, reps: 1, rir: null, durationSeconds: 30, done: true, performedSides: "left" })],
  }]), "hold", personal.id);
  const recorded = Receipt.recorded(hold, flow(hold))!;
  assert.equal(Receipt.amount(recorded), "30 с / ст.");
  assert.deepEqual(Receipt.fields(recorded.entry).map(({ key }) => key), ["durationSeconds"]);
  assert.ok("error" in Receipt.correct(hold, "hold", { durationSeconds: "40.5" }));
  const corrected = Receipt.correct(hold, "hold", { durationSeconds: "41", weight: "20", distanceKm: "1" });
  assert.ok("draft" in corrected);
  assert.deepEqual(corrected.draft.workout.exercises[0].sets[0], { ...recorded.set, durationSeconds: 41 });
  const machine = mark(live([entry("pullup-assisted", set("assisted", { done: true, weight: 0, assistanceKg: 20 }))]), "assisted", "pullup-assisted");
  const assisted = Receipt.correct(machine, "assisted", { assistanceKg: "0", reps: "6" });
  assert.ok("draft" in assisted);
  assert.equal(Receipt.amount(Receipt.recorded(assisted.draft, flow(assisted.draft))!), "0 кг помощи × 6");
});

test("next summary uses a programmed range if actual repetitions are blank, and uses the correct unit", () => {
  const entries = [
    { ...entry("lat-pulldown", set("stack", { weight: 42, reps: 0 })), repMin: 8, repMax: 12 },
    entry("t-bar-row", set("plates", { weight: 25, reps: 10 })),
    entry("bench", set("blank", { weight: 0, reps: 0 })),
  ];
  assert.deepEqual(new WorkoutFlow(entries).positions.map((position) => Receipt.amount(position, true)), ["42 кг на стеке × 8–12", "25 кг блинов × 10", ""]);
});
