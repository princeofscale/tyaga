import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeviceQuickStarts } from "../src/components/DeviceToday";
import { quickStarts } from "../src/domain/quickStarts";
import { browserTabs, deviceSections, deviceTabs } from "../src/features/navigation/journalNavigation";
import { exerciseCatalog, makeWorkout } from "../src/lib/model";
import { WgerExerciseAdapter } from "../src/domain/WgerExercise";

const now = new Date("2026-11-09T22:00:00Z");
const zone = "Europe/Saratov";
const today = "2026-11-10";

function done(ids: string[], date: string, createdAt = now.toISOString()) {
  const workout = makeWorkout(ids, [], zone, false, new Date(createdAt));
  workout.date = date;
  for (const entry of workout.exercises) entry.sets[0].done = true;
  return workout;
}

test("APK: текущая запись выбирается по дате журнала и времени создания, а не порядку массива", () => {
  const latest = done(["bench", "rdl"], today);
  latest.exercises[1].sets[0].warmup = true;
  const old = done(["curl"], "2026-11-09");
  const earlier = done(["squat"], today, "2026-11-09T21:15:00Z");
  const draft = makeWorkout(["ohp"], [], zone, false, now);
  const future = done(["lateral"], "2026-11-11");
  const workouts = [future, old, draft, latest, earlier];
  const starts = quickStarts(workouts, [], { today, timeZone: zone, now });
  assert.equal(starts.previous, latest, "повтор получает исходную запись со всеми строками");
  assert.equal(starts.previous.exercises[0].sets.length, 3);
  assert.deepEqual(starts.recent.map((e) => e.id), ["bench", "squat", "curl"]);
  assert.equal(workouts[0], future);
});

test("APK: пустые, разминочные, будущие и вытесненные ревизии не предлагают для повтора", () => {
  const old = done(["bench"], today);
  const moved = { ...old, date: "2026-11-11", revision: 1 };
  const warmup = done(["rdl"], today);
  warmup.exercises[0].sets[0].warmup = true;
  const workouts = [old, moved, warmup];
  assert.equal(quickStarts(workouts, [], { today, timeZone: zone, now }).previous, undefined);
  const markup = renderToStaticMarkup(createElement(DeviceQuickStarts, {
    workouts, now, today, timeZone: zone, favorites: ["missing"], onStartExercise() {}, onRepeat() {},
  }));
  assert.equal(markup, "");
});

test("APK: быстрые упражнения без дублей и неизвестных ID, в четырёх местах есть и избранное, и недавнее", () => {
  const workouts = [done(["bench", "squat", "lateral"], today)];
  const favorites = ["missing", "bench", "bench", "ohp", "curl", "rdl"];
  const starts = quickStarts(workouts, favorites, { today, timeZone: zone, now });
  assert.deepEqual(starts.saved.map((e) => e.id), ["bench", "ohp"]);
  assert.deepEqual(starts.recent.map((e) => e.id), ["squat", "lateral"]);
  const markup = renderToStaticMarkup(createElement(DeviceQuickStarts, {
    workouts, now, today, timeZone: zone, favorites, onStartExercise() {}, onRepeat() {},
  }));
  assert.equal(markup.match(/aria-label="Начать с упражнения:/g)?.length, 4);
  assert.match(markup, /Повторить прошлую тренировку/);
  assert.match(markup, /Избранные упражнения/);
  assert.match(markup, /Недавние упражнения/);
});

test("APK: «Не предлагать» исключает движение из избранного и истории, не подменяя последнюю тренировку", () => {
  const latest = done(["bench", "squat"], today);
  const older = done(["curl"], "2026-11-09");
  const hidden = new Set(["bench"]);
  const options = { today, timeZone: zone, now, hidden };
  const starts = quickStarts([latest, older], ["bench"], options);
  assert.equal(starts.previous, undefined);
  assert.deepEqual(starts.saved, []);
  assert.deepEqual(starts.recent.map((e) => e.id), ["squat", "curl"]);
  assert.equal(latest.exercises.length, 2);
  const empty = quickStarts([], ["bench", "rdl"], options);
  assert.equal(empty.previous, undefined);
  assert.deepEqual(empty.saved.map((e) => e.id), ["rdl"]);
  assert.deepEqual(empty.recent, []);
});

test("APK: недоступное для записи упражнение WGER не запускается из любимых, недавних или повтора", () => {
  const blocked = new WgerExerciseAdapter("test", now.toISOString()).toExercise({
    id: "wger:quick-start-demo", sourceId: 1, uuid: "demo", contentHash: "demo",
    name: "Недоступное упражнение", nameEn: "Unavailable", language: "ru", instructions: "",
    category: "", equipment: [], muscles: [], secondaryMuscles: [], aliases: [], variationGroup: null,
    sourceUpdatedAt: now.toISOString(), attributions: [], adaptation: "", loggable: false,
  });
  exerciseCatalog.register([blocked]);
  const workout = done([blocked.id], today);
  const starts = quickStarts([workout], [blocked.id], { today, timeZone: zone, now });
  assert.deepEqual(starts, { previous: undefined, saved: [], recent: [] });
  assert.equal(quickStarts([workout], [], { today, timeZone: zone, now }).recent.length, 0);
});

test("APK: пять вкладок, «Ещё» содержит остальные разделы, в браузере сохраняются шесть старых вкладок", () => {
  assert.deepEqual(deviceTabs.map((t) => t.label), ["Сегодня", "История", "Тренировка", "Прогресс", "Ещё"]);
  assert.deepEqual(deviceSections.map((t) => t.id), ["programs", "library", "friends", "profile", "supplements"]);
  assert.deepEqual(browserTabs.map((t) => t.id), ["overview", "history", "progress", "programs", "library", "friends"]);
});
