import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProgressOverview from "../src/components/ProgressOverview";
import { ProgressOverview as Overview } from "../src/domain/ProgressOverview";
import { DEFAULT_SETTINGS, makeSets, makeWorkout, type Workout } from "../src/lib/model";

const zone = "Europe/Saratov";
const now = new Date("2024-11-09T20:30:00Z"); // 10 ноября в журнале
const today = "2024-11-10";

function bench(date: string, ...effort: (number | null)[]) {
  const w = makeWorkout(["bench"], [], zone, false, now);
  w.date = date;
  w.exercises[0].sets = makeSets(effort.length, 60, 10, null)
    .map((s, i) => ({ ...s, done: true, rir: effort[i] }));
  return w;
}

function render(workouts: Workout[]) {
  return renderToStaticMarkup(createElement(ProgressOverview, {
    workouts, today, accountId: "overview", settings: { ...DEFAULT_SETTINGS, timeZone: zone },
    routines: [], bodyMassKg: null, onStrength: () => {}, onOpenExerciseDetail: () => {},
    onOpenWorkoutSource: () => {}, openAnalysis: false, coach: null,
  }));
}

test("Обзор: охват и среднее RIR опираются на те же рабочие подходы, что и сводка", () => {
  const workout = bench(today, 0, 2.5, null, null);
  const sets = workout.exercises[0].sets;
  Reflect.deleteProperty(sets[3], "rir"); // старая запись без ключа
  sets.push({ ...sets[0], rir: 9 }, { ...sets[0], id: "warm", warmup: true },
    { ...sets[0], id: "planned", done: false }, { ...sets[0], id: "bad", reps: 0 },
    { ...sets[0], id: "high", rir: 11 }, { ...sets[0], id: "nan", rir: NaN });
  const snapshot = structuredClone(workout);
  const data = Overview.calculate([workout, workout], 28, zone, now);
  assert.equal(data.workouts, 1);
  assert.equal(data.sets, 4);
  assert.equal(data.volumeKg, 2400);
  assert.equal(data.knownRirSets, 2);
  assert.equal(data.unknownRirSets, 2);
  assert.equal(data.avgRir, 1.25);
  assert.deepEqual(workout, snapshot);
});

test("Обзор: период по поясу журнала, свежая ревизия раньше фильтра, нет подстановки RIR из прошлых записей", () => {
  const moved = bench(today, 10);
  const history = [bench("2024-10-13", 3), bench("2024-10-14", null), bench(today, null),
    moved, { ...moved, revision: 2, date: "2024-11-11" }];
  const current = Overview.calculate(history, 28, zone, now);
  assert.equal(current.start, "2024-10-14");
  assert.equal(current.end, today);
  assert.equal(current.previousSets, 1);
  assert.equal(current.sets, 2);
  assert.equal(current.knownRirSets, 0);
  assert.equal(current.unknownRirSets, 2);
  assert.equal(current.avgRir, null);
  const expanded = Overview.calculate(history, 56, zone, now);
  assert.equal(expanded.sets, 3);
  assert.equal(expanded.knownRirSets, 1);
  assert.equal(expanded.avgRir, 3);
});

test("Обзор: зачёт по мышцам за выбранный период не зависит от RIR и не заменяет прямые цели", () => {
  const unmapped = bench(today, 1);
  unmapped.exercises[0].exerciseId = "missing-catalog-exercise";
  const period = Overview.calculate([bench("2024-10-13", 1), bench("2024-10-14", null),
    bench(today, null, 2), unmapped], 28, zone, now);
  const { groups, unmarkedSets } = Overview.muscleVolume(period.current, zone, now);
  assert.equal(unmarkedSets, 1);
  assert.equal(period.sets, 4);
  assert.deepEqual(groups.map(g => [g.muscle, g.directSets, g.indirectSets, g.actualSets]), [
    ["chest", 3, 0, 3], ["shoulders", 0, 3, 1.5], ["triceps", 0, 3, 1.5],
  ]);
});

test("Обзор на экране: записанная работа отдельно от расчётного 1ПМ и силовой тройки за всю историю", () => {
  const previous = bench("2024-10-13", 2);
  previous.exercises[0].sets[0].weight = 50;
  const html = render([previous, bench(today, 0, 3, null)]);
  const facts = html.match(/<dl class="progress-metrics">(.*?)<\/dl>/s)?.[1] ?? "";
  assert.match(facts, /Рабочие подходы<\/dt><dd>3<\/dd>/);
  assert.match(facts, /RIR указан<\/dt><dd>2 из 3<\/dd>/);
  assert.match(facts, /Средний RIR: 1,5/);
  assert.doesNotMatch(facts, /1ПМ/);
  assert.match(html, /Пропуск не означает отказ/);
  assert.match(html, /Расчётный 1ПМ.*\+20%/s);
  assert.match(html, /Сила за всё время/);
  assert.doesNotMatch(html, /MAV|MRV/);
});

test("Обзор на экране: отсутствие подходов, пропуск RIR и записанный ноль различимы", () => {
  const empty = render([]);
  assert.match(empty, /За этот период нет рабочих подходов/);
  assert.doesNotMatch(empty, /Средний RIR|0 из 0/);
  const missing = render([bench(today, null, null)]);
  assert.match(missing, /RIR указан<\/dt><dd>0 из 2<\/dd>/);
  assert.doesNotMatch(missing, /Средний RIR: 0/);
  const zero = render([bench(today, 0)]);
  assert.match(zero, /Средний RIR: 0/);
  assert.doesNotMatch(zero, /Пропуск не означает отказ/);
});
