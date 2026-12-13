import { expect, test } from "@playwright/test";
import { LaidDupPlan } from "../../src/domain/LaidDupPlan";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { makeExerciseEntry } from "../../src/lib/model";
import type { Routine } from "../../src/lib/types";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

const plan = (id: string, name: string, days: number[]): Routine => ({
  ...TrainingProgram.empty(), id, name, days, revision: 1,
  exercises: [makeExerciseEntry("squat"), makeExerciseEntry("bench")],
});

test("Programs shows the remaining sessions today and links directly to the correct date", async ({ page }) => {
  const logged = plan("programs-logged", "Уже выполнена", [1]);
  const moved = { ...plan("programs-moved", "Перенесённый жим", [0]), occurrenceOverrides: [{ from: "2026-11-09", to: "2026-11-10" }] };
  const strength = plan("programs-strength", "Силовая", [1]);
  const recorded = {
    ...doneWorkout(logged.name, "2026-11-10", [["squat", 65, 8, 3]]),
    routineId: logged.id, programDate: "2026-11-10",
  };
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await round01Fixture(page, { routines: [logged, moved, strength], workouts: [recorded] });
  await nav(page, "Программы").click();
  const top = page.getByRole("region", { name: "По плану сегодня", exact: true });
  await expect(top).toContainText(moved.name);
  await expect(top).toContainText("10 ноября · перенос с 9 ноября · ещё 1 тренировка сегодня");
  await expect(top).not.toContainText(logged.name);
  await page.getByRole("button", { name: "Следующая неделя плана", exact: true }).click();
  await expect(page.locator(".program-day").first()).toHaveAttribute("data-date", "2026-11-16");
  await top.getByRole("button", { name: "В календаре", exact: true }).press("Enter");
  const actualDay = page.locator('.program-day[data-date="2026-11-10"]');
  await expect(actualDay).toContainText(moved.name);
  await expect(actualDay).toBeInViewport();
  expect(await actualDay.evaluate((day) => day === document.activeElement || day.contains(document.activeElement))).toBe(true);
  await page.getByRole("button", { name: `Превью программы ${moved.name}`, exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Перенесено с 9 ноября. План и веса считаются по исходной дате.");
  expect(fixture.errors).toEqual([]);
});

test("Programs jumps to the real next week after a postponed and a skipped occurrence", async ({ page }) => {
  const moved: Routine = { ...plan("programs-later", "Верх и спина", [0]), occurrenceOverrides: [
    { from: "2026-11-09", to: "2026-11-21" },
    { from: "2026-11-16", to: null },
  ] };
  await page.setViewportSize({ width: 360, height: 800 });
  await round01Fixture(page, { routines: [moved] });
  await nav(page, "Программы").click();
  const top = page.getByRole("region", { name: "Ближайшая по плану", exact: true });
  await expect(top).toContainText(moved.name);
  await expect(top).toContainText("21 ноября · перенос с 9 ноября");
  await top.getByRole("button", { name: "В календаре", exact: true }).click();
  const actualDay = page.locator('.program-day[data-date="2026-11-21"]');
  await expect(actualDay).toContainText(moved.name);
  await expect(actualDay).toBeInViewport();
  const card = page.locator(".routine-card").filter({ has: page.getByRole("heading", { name: moved.name, exact: true }) });
  await expect(card).toContainText("По плану");
  await expect(card).toContainText("21 ноября");
  await expect(card).toContainText("Обычно: Пн");
  await expect(card).not.toContainText("Сегодня");
});

test("Saved plans are ordered by actual due date, searchable and editable on a narrow phone", async ({ page }) => {
  const longName = `Тяжёлый подъём ${"длинноеназвание".repeat(7)}`;
  const unscheduled = plan("programs-unscheduled", longName, []);
  const moved = { ...plan("programs-incoming", "Верх: перенос", [0]), occurrenceOverrides: [{ from: "2026-11-09", to: "2026-11-10" }] };
  const next = plan("programs-next", "Ноги", [2]);
  const later = plan("programs-later", "Верх на пятницу", [4]);
  const loggedToday = plan("programs-logged", "На сегодня уже записана", [1]);
  const recorded = {
    ...doneWorkout(loggedToday.name, "2026-11-10", [["squat", 65, 8, 3]]), routineId: loggedToday.id,
  };
  await page.setViewportSize({ width: 320, height: 740 });
  const fixture = await round01Fixture(page, { routines: [unscheduled, later, loggedToday, next, moved], workouts: [recorded] });
  await nav(page, "Программы").click();
  const index = page.getByRole("group", { name: "Разделы программ" });
  await index.getByRole("button", { name: "Мои планы", exact: true }).press("Enter");
  const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
  await expect(library.getByRole("heading", { name: "Сохранённые программы" })).toBeFocused();
  await expect(library.locator(".routine-card h3")).toHaveText([moved.name, next.name, later.name, loggedToday.name, longName]);

  const search = library.getByRole("searchbox", { name: "Поиск отдельных программ по названию" });
  await search.fill(" ТЯЖЕЛЫЙ ПОДЪЕМ ");
  await expect(library.getByRole("status")).toHaveText("Найдено: 1 из 5");
  const card = library.locator(".routine-card");
  await expect(card).toContainText(longName);
  await expect(card).toContainText("Без расписания");
  await expect(library.getByRole("button", { name: /Удалить все программы/ })).toHaveCount(0);
  const title = card.getByRole("heading", { name: longName, exact: true });
  const wrapping = await title.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return {
      lines: range.getClientRects().length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(wrapping.lines).toBeGreaterThan(1);
  expect(wrapping.overflow).toBe(0);
  await card.getByRole("button", { name: `Редактировать программу ${longName}` }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Редактировать программу", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  await search.fill("нет плана");
  await expect(library).toContainText("Программ с таким названием нет.");
  await library.getByRole("button", { name: "Сбросить поиск", exact: true }).press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(library.locator(".routine-card")).toHaveCount(5);
  expect(fixture.errors).toEqual([]);
});

test("Removing all matching personal plans does not hide management for a remaining cycle", async ({ page }) => {
  const personal = [1, 2, 3, 4].map((number) => plan(`programs-delete-${number}`, `На удаление ${number}`, []));
  const cycle = LaidDupPlan.routines({
    startMonday: "2026-11-09", extras: true, light: false,
    maxes: { squat: 100, bench: 80, deadlift: 140, ohp: 60 },
  });
  await round01Fixture(page, { routines: [...personal, ...cycle] });
  await page.route("**/api/routines/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    return route.fulfill({ json: { deleted: new URL(route.request().url()).pathname.split("/").at(-1) } });
  });
  await nav(page, "Программы").click();
  const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
  const search = library.getByRole("searchbox", { name: "Поиск отдельных программ по названию" });
  await search.fill("На удаление");
  const bulk = library.getByRole("button", { name: /Удалить все программы/ });
  await expect(bulk).toHaveCount(0);
  for (const routine of personal) {
    await library.getByRole("button", { name: `Удалить программу ${routine.name}`, exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "Удалить программу?", exact: true });
    await confirmation.getByRole("button", { name: "Удалить программу", exact: true }).click();
    await expect(confirmation).toBeHidden();
  }
  await expect(search).toHaveCount(0);
  await expect(bulk).toHaveCount(0);
  await library.locator("summary").filter({ hasText: "Управление списком" }).press("Enter");
  await expect(bulk).toHaveText(`Удалить все программы (${cycle.length})`);
});

test("Template comparison filters frequency and previews days without installing a plan", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await round01Fixture(page);
  const saved: Routine[] = [];
  await page.route("**/api/routines", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const routine = { ...route.request().postDataJSON(), revision: 1 } as Routine;
    saved.push(routine);
    return route.fulfill({ json: { routine } });
  });
  await nav(page, "Программы").click();
  await page.getByRole("region", { name: "Расписание", exact: true }).getByRole("button", { name: "Выбрать шаблон", exact: true }).click();
  const templates = page.getByRole("region", { name: "Шаблоны", exact: true });
  await expect(templates.getByRole("heading", { name: "Шаблоны", exact: true })).toBeFocused();
  const filter = templates.getByRole("group", { name: "Тренировочных дней в неделю" });
  await expect(templates.getByRole("status")).toHaveText("7 шаблонов");
  await filter.getByRole("button", { name: "5 дней", exact: true }).press("Enter");
  await expect(filter.getByRole("button", { name: "5 дней", exact: true })).toBeFocused();
  await expect(filter.getByRole("button", { name: "5 дней", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(templates.getByRole("status")).toHaveText("2 шаблона");
  const v2 = templates.getByRole("button", { name: /^Программа v2 · 5 дней/ });
  await expect(v2).toContainText("Разгрузка каждую 5-ю неделю");
  await expect(templates.getByRole("button", { name: /^Hypertrophy Max/ })).toContainText("6 недель · последняя разгрузочная");
  const v2Days = templates.getByLabel("Дни по умолчанию: Программа v2 · 5 дней", { exact: true });
  await v2Days.press("Enter");
  await expect(v2Days.locator("..").getByRole("list")).toContainText("Ноги и икры");

  await filter.getByRole("button", { name: "3 дня", exact: true }).click();
  const full = templates.getByRole("button", { name: /^Всё тело/ });
  await expect(templates.getByRole("status")).toHaveText("3 шаблона");
  const fullDays = templates.getByLabel("Дни по умолчанию: Всё тело", { exact: true });
  await fullDays.click();
  const schedule = fullDays.locator("..").getByRole("list");
  await expect(schedule).toContainText("Пн · Ср · Пт");
  await expect(schedule).toContainText("6 упражнений");
  expect(saved).toEqual([]);
  await full.click();
  const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
  await expect(library.getByRole("heading", { name: "Всё тело", exact: true })).toBeVisible();
  expect(saved.map(({ name, days, exercises }) => ({ name, days, count: exercises.length })))
    .toEqual([{ name: "Всё тело", days: [0, 2, 4], count: 6 }]);
  await filter.getByRole("button", { name: "6 дней", exact: true }).click();
  await expect(templates.getByRole("status")).toHaveText("1 шаблон");
  await templates.getByRole("button", { name: /^Дэвид Лейд · DUP/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Дэвид Лейд");
  expect(fixture.errors).toEqual([]);
});

test("mass deletion is out of the default Programs view and cancel does not change the plans", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const fixtures = [plan("polish-push", "Жим", [1]), plan("polish-legs", "Ноги", [4])];
  const fixture = await round01Fixture(page, { routines: fixtures });
  const deletes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "DELETE" && /\/api\/routines(?:\/|$)/.test(new URL(request.url()).pathname)) deletes.push(request.url());
  });
  await nav(page, "Программы").click();
  const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
  const bulk = library.getByRole("button", { name: "Удалить все программы (2)", exact: true });
  const manage = library.locator("summary").filter({ hasText: "Управление списком" });
  await expect(bulk).toHaveCount(0);
  await manage.press("Enter");
  await expect(bulk).toBeVisible();
  expect(deletes).toEqual([]);
  await bulk.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Удалить программы разом?", exact: true });
  await expect(dialog.getByRole("list", { name: "Удаляемые программы" }).getByRole("listitem")).toHaveText(["Жим", "Ноги"]);
  await expect(dialog.getByRole("button", { name: "Отмена", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Отмена", exact: true }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(bulk).toBeFocused();
  await expect(library.locator(".routine-card")).toHaveCount(2);
  expect(deletes).toEqual([]);
  expect(fixture.errors).toEqual([]);
});
