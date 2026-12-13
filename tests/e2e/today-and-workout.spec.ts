import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, NOW, round01Fixture, startWith } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { makeWorkout } from "../../src/lib/model";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.use({ locale: "ru-RU", timezoneId: "Europe/Saratov", serviceWorkers: "block" });

test("Главная, чистые Инструменты и активная тренировка без хвата/углов + живой таймер", async ({ page }) => {
  const history = [
    doneWorkout("Ноги", "2026-11-09", [["squat", 120, 5, 3]]),
    doneWorkout("Жим", "2026-11-10", [["bench", 100, 5, 4]]),
    doneWorkout("Тяга", "2026-11-06", [["deadlift-bar", 150, 5, 3]]),
  ];
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: history });

  await expect(page.locator(".training-hero .button.primary")).toHaveCount(1);
  // 1. Главная «Сегодня»: индекс нагрузки вместо процентов готовности, силовой тотал, без дублей калькуляторов
  await expect(page.getByRole("heading", { name: "Недавняя нагрузка на мышцы", exact: true })).toBeVisible();
  await page.locator(".today-readiness-summary").click();
  await expect(page.locator(".readiness-tile")).toHaveCount(12);
  await expect(page.locator(".readiness-tile").filter({ hasText: "Грудь" })).toContainText("усл. ед.");
  await expect(page.locator(".readiness-tile").filter({ hasText: "Квадрицепс" })).toContainText("усл. ед.");
  await expect(page.locator(".readiness-tile").filter({ hasText: "Поясница" })).toContainText(/стабилиз|стаб\./i);
  await expect(page.locator(".today-readiness-body")).not.toContainText("%");
  await expect(page.locator(".today-telemetry-card")).toContainText("Силовой тотал");
  await expect(page.locator(".today-quick-tools")).toHaveCount(0);
  await page.getByRole("button", { name: /^Умный коуч/ }).click();
  const readiness = page.getByRole("region", { name: "Недавняя нагрузка по мышцам" });
  await expect(readiness.locator(".coach-readiness-chip")).toHaveCount(12);
  await expect(readiness.locator(".coach-readiness-chip").filter({ hasText: "Грудь" })).toContainText("усл. ед.");
  await expect(readiness.locator(".coach-readiness-chip").filter({ hasText: "Квадрицепс" })).toContainText("усл. ед.");
  await expect(readiness.locator(".coach-readiness-chip").filter({ hasText: "Поясница" })).toContainText(/стабилиз|стаб\./i);
  await nav(page, "Сегодня").click();

  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/today-1280.png`, fullPage: true });
  }

  // Калькулятор блинов открывается через «Ещё»
  await page.getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("dialog", { name: "Инструменты и настройки" }).getByRole("button", { name: /Калькулятор блинов/ }).click();
  await expect(page.getByRole("dialog", { name: "Калькулятор блинов" })).toBeVisible();
  await page.keyboard.press("Escape");

  // 2. Инструменты: только полезное, без мусора
  await page.getByRole("button", { name: "Ещё", exact: true }).click();
  const toolsDialog = page.getByRole("dialog", { name: "Инструменты и настройки" });
  await expect(toolsDialog).toBeVisible();
  const toolsText = await toolsDialog.innerText();
  expect(toolsText).toContain("Калькулятор блинов");
  expect(toolsText).toContain("Калькулятор 1ПМ");
  expect(toolsText).toContain("Разминочная лесенка");
  expect(toolsText).toContain("Разгрузочная неделя");
  expect(toolsText).toContain("Мои цели");
  expect(toolsText).toContain("Резервная копия");
  expect(toolsText).not.toContain("Мои тренажёры");
  expect(toolsText).not.toContain("Анализ техники по видео");
  expect(toolsText).not.toContain("Добавить на экран");
  expect(toolsText).not.toContain("Объём по мышцам");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/tools-1280.png` });
  }
  await page.keyboard.press("Escape");

  // 3. Активная тренировка: нет хвата/углов/амплитуды, ИИ-слопа и таймер точно считает > 5 минут
  await startWith(page, "Жим штанги лёжа");
  const workoutText = await page.locator(".workout-screen").innerText();
  expect(workoutText).not.toContain("амплитуда, хват и углы");
  expect(workoutText).not.toContain("Ещё для упражнения");
  expect(workoutText).not.toContain("3D Атлас тела");
  expect(workoutText).not.toContain("Хват");
  expect(workoutText).not.toContain("Угол скамьи");

  // Нажимаем на строку подхода — в быстрой правке нет «Контекст подхода»
  await page.locator(".set-row").first().click();
  await expect(page.locator(".set-quick-controls-dock")).toBeVisible();
  await expect(page.locator(".set-quick-controls-dock")).not.toContainText("Контекст подхода");

  // Проматываем 5 минут 12 секунд — счётчик НЕ залипает на 01:00 и не уходит в паузу!
  await page.clock.setFixedTime(new Date(NOW.getTime() + 312_000));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const clockBtn = page.locator(".live-clock-badge");
  await expect(clockBtn).toContainText("05:12");
  await expect(clockBtn).toContainText("Счётчик");
  await expect(clockBtn).not.toContainText("пауза");

  // Клик по счётчику в шапке ставит на паузу и снимает с паузы
  await clockBtn.click();
  await expect(clockBtn).toContainText("Счётчик · пауза");
  await page.clock.setFixedTime(new Date(NOW.getTime() + 322_000));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(clockBtn).toContainText("05:12");
  await clockBtn.click();
  await expect(clockBtn).not.toContainText("пауза");
  await page.clock.setFixedTime(new Date(NOW.getTime() + 330_000));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(clockBtn).toContainText("05:20");

  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/workout-1280.png`, fullPage: true });
  }

  // Свернём тренировку — на главной и на плавающей кнопке видно живое время
  await page.getByRole("button", { name: "Свернуть тренировку", exact: true }).click();
  await expect(page.locator(".hero-live-timer")).toContainText("05:20");
  await nav(page, "История").click();
  await expect(page.locator(".resume-pill")).toContainText("05:20");

  // 4. Мобилка 320px и 390px без переполнения и мелких кнопок + квадратный логотип + компактная нижняя плашка + превью тренировки
  await nav(page, "Сегодня").click();
  await expect(page.locator(".wprev-card")).toBeVisible();
  await expect(page.locator(".wprev-body-svg")).toHaveCount(2);
  await expect(page.locator(".wprev-muscle-row").first()).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  expect(await smallTargets(page)).toEqual([]);
  expect((await clipped(page, "main")).wide).toEqual([]);
  const brandBox = await page.locator(".mobile-brand .tyaga-symbol").boundingBox();
  expect(brandBox).not.toBeNull();
  expect(Math.abs(brandBox!.width - brandBox!.height)).toBeLessThanOrEqual(1);
  expect(brandBox!.width).toBeGreaterThanOrEqual(30);
  const barBox = await page.locator("aside.sidebar").boundingBox();
  expect(barBox).not.toBeNull();
  expect(barBox!.height).toBeLessThanOrEqual(68);
  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/today-390.png`, fullPage: true });
    await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
    await page.screenshot({ path: `${process.env.SHOTS}/workout-390.png`, fullPage: true });
  }
});

function todayRoutine(day: number) {
  const { exercises } = makeWorkout(["bench", "squat", "rdl", "ohp", "lateral", "curl"], [], "Europe/Saratov");
  return { ...TrainingProgram.empty(), id: "today-mobile", name: "Верх тела · силовая тренировка", days: [day], exercises, revision: 1 };
}

test("Сегодня: на телефоне старт и возврат первыми, план и прогноз доступны при 200%", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page, {
    routines: [todayRoutine(1)],
    workouts: [doneWorkout("Жим со штангой на горизонтальной скамье", "2026-11-09", [["bench", 82.5, 8, 3]])],
  });
  const hero = page.locator(".training-hero");
  const start = hero.getByRole("button", { name: "Начать тренировку", exact: true });
  await expect(hero.getByRole("button").first()).toHaveAccessibleName("Начать тренировку");
  await expect(start).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("group", { name: "Другие действия" }).getByRole("button", { name: "Пустая тренировка" })).toBeVisible();
  const forecast = page.locator(".today-forecast > summary");
  await expect(page.locator(".wprev-card")).toBeHidden();
  const rows = page.locator(".plan-exercises li");
  await expect(rows).toHaveCount(4);
  await page.getByRole("button", { name: "Показать ещё 2 упражнения" }).click();
  await expect(rows).toHaveCount(6);
  await page.locator(".plan-preview").getByRole("button", { name: "Свернуть", exact: true }).click();
  await expect(rows).toHaveCount(4);
  await forecast.click();
  await expect(page.locator(".wprev-muscle-row").first()).toBeVisible();
  await page.locator(".today-readiness-summary").click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 });
    for (const scale of [100, 200]) {
      await page.evaluate((percent) => { document.documentElement.style.fontSize = `${percent}%`; }, scale);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const label = `${width}px · ${scale}%`;
      expect(await clipped(page, ".today-dashboard"), label).toEqual({ wide: [], overlaps: [] });
      const overflowing = await page.locator(".today-dashboard, .today-training, .training-hero, .plan-preview, .wprev-card, .today-rail, .recent-panel")
        .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className));
      expect(overflowing, label).toEqual([]);
    }
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await start.click();
  await expect(page.getByRole("textbox", { name: "Название тренировки", exact: true })).toHaveValue("Верх тела · силовая тренировка");
  await expect(page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })).toHaveValue("82.5");
  await page.getByRole("button", { name: "Свернуть тренировку", exact: true }).click();
  await expect(hero.getByRole("button")).toHaveCount(1);
  await expect(hero.locator(".hero-live-timer")).toBeVisible();
  await hero.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  await expect(page.locator(".workout-screen")).toBeVisible();
});

test("Сегодня: в день отдыха запуск свободной тренировки и один вход в следующую программу", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page, { routines: [todayRoutine(3)] });
  const hero = page.locator(".training-hero");
  await expect(hero.getByRole("button")).toHaveCount(1);
  await expect(hero.locator(".plan-next")).toContainText("Следующая: Чт · Верх тела");
  await expect(hero.locator(".plan-next time")).toHaveAttribute("datetime", "2026-11-12");
  await expect(page.getByRole("group", { name: "Другие действия" }).getByRole("button", { name: "Начать тренировку" })).toBeVisible();
  await hero.getByRole("button", { name: "Выбрать программу" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Программы" })).toBeVisible();
});

test("Сегодня: выполненный план открывает запись, неделя не считает разминку, черновые и будущие подходы", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const routine = todayRoutine(1);
  const workout = {
    ...doneWorkout("Жим по программе", "2026-11-10", [["bench", 82.5, 8, 3]]),
    routineId: routine.id,
    programDate: "2026-11-10",
  };
  workout.exercises[0].sets[1].warmup = true;
  workout.exercises[0].sets[2].done = false;
  const fixture = await round01Fixture(page, {
    routines: [routine],
    workouts: [workout, doneWorkout("Будущая тренировка", "2026-11-11", [["bench", 85, 8, 1]])],
  });
  const week = page.getByRole("region", { name: "Текущая неделя (Пн–Вс)" });
  await expect(week).toContainText("09.11–15.11");
  await expect(week).toContainText("1 тренировка");
  await expect(week).toContainText("1 подход");
  await expect(week.locator('[aria-current="date"] time')).toHaveAttribute("datetime", "2026-11-10");
  await expect(week.locator(".week-day-cell.has-workout")).toHaveCount(1);
  const hero = page.locator(".training-hero");
  await expect(hero).toContainText("Выполнено");
  await expect(hero.getByRole("button").first()).toHaveAccessibleName("Посмотреть запись");
  await expect(hero.getByRole("button", { name: "Начать тренировку", exact: true })).toHaveCount(0);
  await hero.getByRole("button", { name: "Посмотреть запись", exact: true }).click();
  await expect(page.getByRole("dialog", { name: workout.name, exact: true })).toContainText(/82,5 кг × 8/);
  expect(fixture.savedBodies).toHaveLength(0);
});
