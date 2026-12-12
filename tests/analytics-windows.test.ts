import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AnalyticsFacts } from "../src/domain/AnalyticsFacts";
import { BackdatedWorkout } from "../src/domain/BackdatedWorkout";
import { HypertrophyAuditEngine } from "../src/domain/HypertrophyAuditEngine";
import { SmartCoach } from "../src/domain/SmartCoach";
import { LaidDupPlan } from "../src/domain/LaidDupPlan";
import { TrainingProgram } from "../src/domain/TrainingProgram";
import { VolumeLandmarksCalculator } from "../src/domain/VolumeLandmarks";
import { WorkoutSession } from "../src/domain/WorkoutSession";
import { newDraft } from "../src/lib/draft";
import { addCalendarDays, calendarWeek, dateWindowLabel, differentTimeZones, localDate, trailingWindow } from "../src/lib/calendar";
import { makeSets, makeWorkout, muscleLoad, type Workout } from "../src/lib/model";
import WeeklyActivityBar from "../src/components/WeeklyActivityBar";

const zone = "Europe/Astrakhan";
const start = new Date("2026-11-08T19:30:00Z"); // воскресенье 23:30
const next = new Date("2026-11-08T20:05:00Z"); // понедельник 00:05
const now = new Date("2026-11-10T09:00:00Z");

function workout(date: string, exerciseId: string, count: number) {
  const w = makeWorkout([exerciseId], [], zone, false, start);
  w.date = date;
  w.exercises[0].sets = makeSets(count, 60, 10, null).map(s => ({ ...s, done: true }));
  return w;
}

test("Смена суток: дата старта в поясе журнала не меняется при завершении, задним числом — только явная правка", () => {
  const w = makeWorkout(["bench"], [], zone, false, start);
  w.exercises[0].sets[0].done = true;
  const draft = newDraft(w, false, start.getTime());
  assert.equal(w.date, "2026-11-08");
  assert.equal(w.createdAt, start.toISOString());
  assert.equal(localDate(next, zone), "2026-11-09");
  assert.equal(localDate(next, "America/Los_Angeles"), "2026-11-08");
  assert.equal(BackdatedWorkout.isBackdated(draft, "America/Los_Angeles", next), false);
  assert.equal(new WorkoutSession(w).completedWithDuration(35).date, "2026-11-08");
  assert.equal(makeWorkout([], [], zone, false, next).date, "2026-11-09");
  const edited = { ...w, date: "2026-11-07" };
  assert.equal(BackdatedWorkout.isBackdated({ ...draft, workout: edited }, zone, next), true);
  assert.equal(new WorkoutSession(edited).completedWithDuration(35).date, "2026-11-07");
  assert.equal(differentTimeZones(zone, "America/Los_Angeles"), true);
  assert.equal(differentTimeZones("UTC", "Etc/UTC"), false);
});

test("Неделя с понедельника и 7 дат до вторника: разные границы, один и тот же дробный зачёт", () => {
  const today = localDate(now, zone);
  const history = [workout("2026-11-03", "bench", 20), workout("2026-11-08", "bench", 5),
    workout("2026-11-09", "bench", 20), workout("2026-11-11", "bench", 20)];
  const window = calendarWeek(today);
  assert.equal(dateWindowLabel(window), "09.11–15.11");
  assert.equal(dateWindowLabel(trailingWindow(today, 7)), "04.11–10.11");
  const calendar = muscleLoad(history, undefined, { ...window, timeZone: zone, now });
  const rolling = VolumeLandmarksCalculator.assessWeek(history, today, { timeZone: zone, now });
  assert.equal(VolumeLandmarksCalculator.assessWeeklyLoads(calendar).find(m => m.muscle === "triceps")!.actualSets, 10);
  assert.equal(rolling.assessments.find(m => m.muscle === "triceps")!.actualSets, 12.5);
  assert.equal(rolling.workingSets, 25);
  assert.equal(rolling.unknownRirSets, 25);
  assert.equal(rolling.overall.maxSessionSets, 20);
  const draft = history[1];
  const render = (today: string) => renderToStaticMarkup(createElement(WeeklyActivityBar, { workouts: [draft], timeZone: zone, today }));
  assert.match(render("2026-11-08"), /02\.11–08\.11.*<b>5<\/b>/);
  assert.match(render("2026-11-09"), /09\.11–15\.11.*<b>0<\/b>/);
});

test("Новая ревизия за границей окна убирает старую запись до отбора дат и RIR", () => {
  const old = { ...workout("2026-11-09", "bench", 3), revision: 1 };
  const moved = { ...old, date: "2026-11-02", revision: 2 };
  for (const history of [[old, moved], [moved, old]]) {
    const opts = { ...calendarWeek("2026-11-10"), timeZone: zone, now };
    assert.equal(new AnalyticsFacts(history, opts).sets().length, 0);
    assert.equal(muscleLoad(history, undefined, opts).find(m => m.id === "chest")!.direct, 0);
    const rolling = VolumeLandmarksCalculator.assessWeek(history, "2026-11-10", { timeZone: zone, now });
    assert.equal(rolling.unknownRirSets, 0);
    assert.equal(rolling.overall.prior21, 3);
  }
});

test("Неделя на стыке года и переходы Берлина на летнее и зимнее время — по датам, а не 168 часам", () => {
  const week = calendarWeek("2026-12-30");
  assert.deepEqual(week, calendarWeek("2027-01-02"));
  assert.equal(dateWindowLabel(week), "28.12.2026–03.01.2027");
  const berlin = "Europe/Berlin";
  for (const [sunday, offset] of [["2026-03-29", 1], ["2026-10-25", -1]] as const) {
    const monday = addCalendarDays(sunday, -6);
    const after = addCalendarDays(sunday, 1);
    const end = new Date(`${after}T00:00:00${offset === 1 ? "+02:00" : "+01:00"}`);
    const beginning = new Date(end.getTime() - (168 - offset) * 3_600_000);
    assert.equal(localDate(beginning, berlin), monday);
    assert.equal(localDate(new Date(end.getTime() - 1), berlin), sunday);
    assert.equal(localDate(end, berlin), after);
    assert.deepEqual(trailingWindow(sunday, 7), calendarWeek(sunday));
  }
});

test("Этап DUP по занятиям не продвигают копии, планы, разминка и будущие записи; цель и объём не тождественны", () => {
  const cycle = LaidDupPlan.routines({ startMonday: "2026-11-02", weekMode: "rolling", extras: false, light: false,
    maxes: { bench: 80, squat: 110, deadlift: 140, ohp: 45 } });
  const history: Workout[] = cycle.map(r => ({ ...workout("2026-11-04", "bench", 1), routineId: r.id }));
  const last = history.at(-1)!;
  const before = history.slice(0, -1);
  assert.equal(LaidDupPlan.effectiveRawWeek(cycle, history, "2026-11-10"), 1);
  for (const invalid of [before[0], { ...last, date: "2026-11-11" },
    ...[{ warmup: true }, { done: false }, { reps: 0 }].map(patch => ({ ...last, exercises: last.exercises.map(e => ({ ...e, sets: e.sets.map(s => ({ ...s, ...patch })) })) }))]) {
    assert.equal(LaidDupPlan.effectiveRawWeek(cycle, [...before, invalid], "2026-11-10"), 0);
  }
  const moved = { ...last, revision: 2, date: "2026-11-12" };
  assert.equal(LaidDupPlan.effectiveRawWeek(cycle, [...history, moved], "2026-11-10"), 0);
  assert.equal(LaidDupPlan.status(cycle.at(-1)!, [...history, moved], 0, "2026-11-10").state, "ahead");
  const volume = LaidDupPlan.cycleMuscleVolume([{ ...TrainingProgram.empty(), exercises: workout("2026-11-08", "bench", 3).exercises }]);
  assert.equal(volume.totalSets, 3);
  assert.equal(volume.muscles.find(m => m.id === "triceps")!.sets, 1.5);
});


test("Коуч не отмечает выполнение по устаревшей ревизии, план без рабочих подходов не создаёт объём", () => {
  const date = "2026-11-09";
  const routine = { ...TrainingProgram.empty(), days: [0], exercises: workout(date, "bench", 3).exercises };
  const past = { ...workout(date, "bench", 3), programDate: date, routineId: routine.id, revision: 1 };
  const updated = { ...past, date: "2026-11-11", revision: 2 };
  const coach = (history: Workout[]) => SmartCoach.analyze(history, [routine], "2026-11-10", zone, now);
  assert.equal(coach([past]).planAdherence?.done, 1);
  assert.equal(coach([past, updated]).planAdherence, null);
  const audit = new HypertrophyAuditEngine();
  assert.equal(audit.auditRoutines([routine]).totalSets, 3);
  assert.equal(audit.auditRoutines([{ ...routine, days: [] }]).totalSets, 0);
  routine.exercises[0].sets.forEach(s => { s.warmup = true; });
  assert.equal(audit.auditRoutines([routine]).totalSets, 0);
  const unknown = workout(date, "bench", 2);
  unknown.exercises[0].exerciseId = "no-regional-profile";
  const report = audit.auditWorkouts([past, unknown], { timeZone: zone, now });
  assert.equal(report.totalSets, 3);
  assert.equal(report.unprofiledSets, 2);
});
