import { expect, test, type Locator, type Page } from "@playwright/test";
import { makeExerciseEntry, makeSets } from "../../src/lib/model";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

const title = "План-" + "ОченьДлинноеИмяБезПробелов".repeat(4);
const baseExercises = ["bench", "squat", "rdl", "deadlift-bar", "row"];
const routines = Array.from({ length: 18 }, (_, i) => ({
  ...TrainingProgram.empty(),
  id: "program-qa-" + i,
  revision: 1,
  name: i === 0 ? title : "Зальный план " + i,
  days: [(i + 1) % 7],
  exercises: baseExercises.map((id) => ({ ...makeExerciseEntry(id), sets: makeSets(3, 60, 8) })),
}));
const workouts = Array.from({ length: 180 }, (_, i) =>
  doneWorkout("Тренировка " + (i + 1), new Date(Date.UTC(2026, 10, 9 - i)).toISOString().slice(0, 10),
    [["bench", 75, 8, 3], ["squat", 90, 8, 3]]));

async function expectNoHorizontalScroll(page: Page) {
  const horizontal = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(horizontal).toBeLessThanOrEqual(1);
}

async function pressEnter(page: Page, target: Locator) {
  await target.focus();
  await expect(target).toBeFocused();
  await page.keyboard.press("Enter");
}

const create = (page: Page) => page.getByRole("region", { name: "Сохранённые программы", exact: true })
  .getByRole("button", { name: "Создать программу", exact: true });

test.use({ reducedMotion: "reduce", serviceWorkers: "block" });

test("empty Programs can reach starter choices and open a named editor by keyboard on 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fixture = await round01Fixture(page);
  await pressEnter(page, nav(page, "Программы"));
  const shortcuts = page.getByLabel("Разделы программ", { exact: true });
  const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
  await pressEnter(page, shortcuts.getByRole("button", { name: "Мои планы", exact: true }));
  await expect(library.getByRole("heading", { name: "Сохранённые программы", exact: true })).toBeFocused();
  await expect(library).toContainText(/нет сохранённых программ/i);
  await pressEnter(page, shortcuts.getByRole("button", { name: "Шаблоны", exact: true }));
  const templates = page.getByRole("region", { name: "Шаблоны", exact: true });
  const templateHeading = templates.getByRole("heading", { name: "Шаблоны", exact: true });
  await expect(templateHeading).toBeFocused();
  await expect(templateHeading).toBeInViewport();
  await expect(templates.getByRole("button", { name: /^Всё тело(?: |$)/ })).toBeVisible();

  await pressEnter(page, create(page));
  const editor = page.getByRole("dialog", { name: "Новая программа", exact: true });
  await expect(editor.getByRole("textbox", { name: "Название программы", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(create(page)).toBeFocused();
  await expectNoHorizontalScroll(page);
  expect(fixture.errors).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`dense Programs preserves distinct week dates, long plan name and keyboard focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await round01Fixture(page, { workouts, routines });
    await pressEnter(page, nav(page, "Программы"));
    const week = page.getByRole("region", { name: "План на неделю", exact: true });
    const expectedWeek = (first: number) => Array.from({ length: 7 }, (_, i) => `2026-11-${String(first + i).padStart(2, "0")}`);
    const dates = (): Promise<(string | null)[]> => week.getByRole("list").locator(":scope > li > time")
      .evaluateAll((days) => days.map((date) => date.getAttribute("datetime")));
    await expect.poll(dates).toEqual(expectedWeek(9));
    const next = week.getByRole("button", { name: "Следующая неделя плана", exact: true });
    await pressEnter(page, next);
    await expect.poll(dates).toEqual(expectedWeek(16));
    await expect(next).toBeFocused();
    const jumpToday = week.getByRole("button", { name: "Сегодня", exact: true });
    await pressEnter(page, jumpToday);
    await expect.poll(dates).toEqual(expectedWeek(9));
    await expect(jumpToday).toBeFocused();
    await expect(week.locator("time[aria-current='date']")).toHaveAttribute("datetime", "2026-11-10");

    const library = page.getByRole("region", { name: "Сохранённые программы", exact: true });
    const heading = library.getByRole("heading", { name: title, exact: true });
    await expect(heading).toBeVisible();
    const titleBounds = await heading.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].map(({ left, right }) => ({ left, right }));
    });
    expect(titleBounds.length).toBeGreaterThan(0);
    expect(titleBounds.every(({ left, right }) => left >= -1 && right <= width + 1)).toBe(true);
    await expectNoHorizontalScroll(page);
    const edit = library.getByRole("button", { name: "Редактировать программу " + title, exact: true });
    await pressEnter(page, edit);
    const editor = page.getByRole("dialog", { name: "Редактировать программу", exact: true });
    await expect(editor.getByRole("textbox", { name: "Название программы", exact: true })).toHaveValue(title);
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    await expect(edit).toBeFocused();
    expect(fixture.errors).toEqual([]);
  });
}

test("320px editor touch targets fit and dirty confirmation returns to the correct keyboard control", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fixture = await round01Fixture(page);
  await pressEnter(page, nav(page, "Программы"));
  const opener = create(page);
  await pressEnter(page, opener);
  const editor = page.getByRole("dialog", { name: "Новая программа", exact: true });
  const name = editor.getByRole("textbox", { name: "Название программы", exact: true });
  await expect(name).toBeFocused();

  const weekdays = editor.getByRole("button", { name: /^(Пн|Вт|Ср|Чт|Пт|Сб|Вс)$/ });
  await expect(weekdays).toHaveCount(7);
  const dimensions = await weekdays.evaluateAll((elements) => elements.map((element) => {
    const { width, height } = element.getBoundingClientRect();
    return { day: element.textContent?.trim(), width, height };
  }));
  expect.soft(dimensions.filter(({ width, height }) => width < 43.9 || height < 43.9)).toEqual([]);
  const add = editor.getByRole("button", { name: "Добавить упражнение в программу", exact: true });
  expect.soft(await add.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);

  await name.fill("Правки не потерялись");
  await page.keyboard.press("Escape");
  const confirmation = page.getByRole("dialog", { name: "Сохранить программу?", exact: true });
  await expect(confirmation).toBeVisible();
  await pressEnter(page, confirmation.getByRole("button", { name: "Продолжить правку", exact: true }));
  await expect(confirmation).toBeHidden();
  await expect.soft(name).toBeFocused();
  await expect(name).toHaveValue("Правки не потерялись");

  await page.keyboard.press("Escape");
  await expect(confirmation).toBeVisible();
  await pressEnter(page, confirmation.getByRole("button", { name: "Не сохранять", exact: true }));
  await expect(editor).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.getByRole("heading", { name: "Правки не потерялись", exact: true })).toHaveCount(0);
  expect(fixture.errors).toEqual([]);
});
