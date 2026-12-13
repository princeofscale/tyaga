import { expect, test, type Page } from "@playwright/test";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { makeExerciseEntry } from "../../src/lib/model";
import type { Routine } from "../../src/lib/types";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

const plan = (id: string, name: string, day: number): Routine => ({
  ...TrainingProgram.empty(), id, name, revision: 1, days: [day], exercises: [makeExerciseEntry("bench")],
});

const MONDAY = "2026-11-09";
const TODAY = "2026-11-10";
const MOVED_DATE = "2026-12-14";
const THURSDAY = "2026-11-12";
const calendar = (page: Page) => page.getByRole("region", { name: "План на неделю" });
const day = (page: Page, date: string) => calendar(page).locator(`[data-date="${date}"]`);
const previous = (page: Page) => calendar(page).getByRole("button", { name: "Предыдущая неделя плана", exact: true });
const next = (page: Page) => calendar(page).getByRole("button", { name: "Следующая неделя плана", exact: true });
const todayButton = (page: Page) => calendar(page).getByRole("button", { name: "Сегодня", exact: true });
const datePickerButton = (page: Page) => calendar(page).getByRole("button", { name: "К дате", exact: true });
const datePicker = (page: Page) => page.getByRole("dialog", { name: "Перейти к дате", exact: true });

async function openCalendar(page: Page) {
  await nav(page, "Программы").click();
  await expect(calendar(page)).toBeVisible();
}

test("calendar jumps straight to a date across years and keeps keyboard control", async ({ page }) => {
  const fixture = await round01Fixture(page);
  await openCalendar(page);
  await expect(day(page, TODAY).locator("time[aria-current=date]")).toHaveAttribute("datetime", TODAY);
  await datePickerButton(page).press("Enter");
  const field = datePicker(page).getByLabel("Дата в календаре");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(TODAY);
  await page.keyboard.press("Escape");
  await expect(datePicker(page)).toBeHidden();
  await expect(datePickerButton(page)).toBeFocused();

  await datePickerButton(page).press("Enter");
  await field.fill("2025-12-31");
  await expect(datePicker(page)).toContainText("Выбрано: 31 декабря 2025");
  await datePicker(page).getByRole("button", { name: "Показать день" }).press("Enter");
  await expect(datePicker(page)).toBeHidden();
  await expect(day(page, "2025-12-31")).toBeFocused();
  await expect(day(page, "2025-12-31")).toBeInViewport();
  await expect(calendar(page).locator(".program-week-range")).toHaveText("29 декабря 2025 — 4 января 2026");
  await expect(calendar(page).getByRole("listitem")).toHaveCount(7);
  await expect(calendar(page).getByRole("group", { name: "Итог недели" })).toContainText("Тренировок в плане не было");
  await next(page).press("Enter");
  await expect(day(page, "2026-01-05")).toBeVisible();
  await expect(next(page)).toBeFocused();
  await previous(page).press("Enter");
  await expect(day(page, "2025-12-31")).toBeVisible();
  await todayButton(page).press("Enter");
  await expect(todayButton(page)).toBeFocused();
  await expect(day(page, TODAY)).toBeVisible();
  expect(fixture.errors).toEqual([]);
});

test("mobile week has usable date shortcuts, clear outcomes and links to real records", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const missed = plan("calendar-missed", "Тяга · не записана", 0);
  const moved = { ...plan("calendar-moved", "Тяга · длинный перенос", 0), occurrenceOverrides: [{ from: MONDAY, to: MOVED_DATE }] };
  const skipped = { ...plan("calendar-skipped", "Ноги · пропуск", 1), occurrenceOverrides: [{ from: TODAY, to: null }] };
  const nextPlan = plan("calendar-now", "Жим · в плане", 1);
  const otherPlan = plan("calendar-other", "Спина · в плане", 1);
  const early = plan("calendar-early", "Жим · записан раньше", 3);
  const independent = doneWorkout("Быстрая тренировка", TODAY, [["bench", 42, 8, 1]]);
  const earlyRecord = { ...doneWorkout(early.name, TODAY, [["bench", 55, 8, 1]]), routineId: early.id, programDate: THURSDAY };
  const fixture = await round01Fixture(page, {
    routines: [missed, moved, skipped, nextPlan, otherPlan, early], workouts: [independent, earlyRecord],
  });
  await openCalendar(page);
  const rail = calendar(page).getByRole("group", { name: "Дни выбранной недели" });
  await expect(rail.getByRole("button")).toHaveCount(7);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const dimensions = await rail.getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
      const { width, height } = button.getBoundingClientRect();
      return { width, height };
    }));
    expect(dimensions.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }

  const denseDay = day(page, TODAY);
  const label = (await denseDay.locator("time").boundingBox())!;
  const firstSession = (await denseDay.locator(".day-session").first().boundingBox())!;
  expect(Math.abs(label.y - firstSession.y)).toBeLessThan(12);
  const currentDay = rail.getByRole("button", { name: /10 ноября: в плане 2, записано 2, пропущено 1/ });
  await expect(currentDay).toHaveAttribute("aria-current", "date");
  await currentDay.press("Enter");
  await expect(day(page, TODAY)).toBeFocused();
  await expect(day(page, MONDAY)).toContainText("Не записано");
  await expect(day(page, TODAY)).toContainText("Пропущено");
  await expect(day(page, THURSDAY)).toContainText(/Записано 10 нояб?\./);
  await expect(calendar(page).getByRole("group", { name: "Итог недели" })).toContainText("Пропущено: 1");
  await day(page, TODAY).getByRole("button", { name: /^Быстрая тренировка Вне плана/ }).click();
  const details = page.getByRole("dialog", { name: "Быстрая тренировка", exact: true });
  await expect(details).toContainText(/42 кг × 8/);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(day(page, TODAY)).toContainText("По плану на 12 ноября");

  await day(page, MONDAY).getByRole("button", { name: /^К новой дате: Тяга · длинный перенос, 14 декабря/ }).click();
  await expect(day(page, MOVED_DATE)).toBeFocused();
  await expect(day(page, MOVED_DATE)).toContainText(/С 9 нояб?\./);
  await expect(calendar(page).getByRole("listitem")).toHaveCount(7);
  await todayButton(page).click();
  await expect(day(page, TODAY)).toBeVisible();
  expect(fixture.errors).toEqual([]);
});
