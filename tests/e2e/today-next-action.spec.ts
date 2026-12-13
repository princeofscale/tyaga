import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { makeWorkout } from "../../src/lib/model";

const today = (page: Page) => page.locator('[data-view="overview"]');
const hero = (page: Page) => today(page).locator(".training-hero");
const alternatives = (page: Page) => today(page).getByRole("group", { name: "Другие действия" });
const training = {
  ...TrainingProgram.empty(),
  id: "tuesday-bench",
  name: "Верх · день А",
  days: [1], // fixture: Tuesday
  exercises: makeWorkout(["bench", "row"]).exercises,
};

async function primary(page: Page, name: string) {
  await expect(hero(page).getByRole("button")).toHaveCount(1);
  const action = hero(page).getByRole("button", { name, exact: true });
  await expect(action).toHaveClass(/\bprimary\b/);
  await expect(action).toBeInViewport({ ratio: 1 });
  const box = (await action.boundingBox())!;
  const navBox = (await page.getByRole("navigation", { name: "Основная навигация" }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y + box.height).toBeLessThan(navBox.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  return action;
}

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, timezoneId: "Europe/Saratov" });

test("Сегодня без плана: программа с клавиатуры, свободная тренировка остаётся отдельным действием", async ({ page }) => {
  await round01Fixture(page);
  const choose = await primary(page, "Выбрать программу");
  await expect(alternatives(page).getByRole("button", { name: "Начать тренировку", exact: true })).toBeVisible();
  await choose.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Программы", exact: true, level: 1 })).toBeVisible();
  await nav(page, "Сегодня").click();
  await alternatives(page).getByRole("button", { name: "Начать тренировку", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Добавить упражнение", exact: true })).toBeVisible();
});

test("Сегодня с планом: запускается нужная программа; черновик затем становится единственным главным действием", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, { routines: [training] });
  const start = await primary(page, "Начать тренировку");
  await expect(alternatives(page).getByRole("button", { name: "Пустая тренировка", exact: true })).toBeVisible();
  await start.tap();
  await expect(page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Свернуть тренировку", exact: true }).tap();
  const resume = await primary(page, "Продолжить тренировку");
  await expect(alternatives(page)).toHaveCount(0);
  await resume.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })).toBeVisible();
});

test("Завершённый план не запускается снова: короткий переход к записи и отдельная пустая тренировка", async ({ page }) => {
  const finished = {
    ...doneWorkout(training.name, "2026-11-10", [["bench", 70, 5, 2]]),
    routineId: training.id,
    programDate: "2026-11-10",
  };
  await round01Fixture(page, { routines: [training], workouts: [finished] });
  const viewRecord = await primary(page, "Посмотреть запись");
  await expect(hero(page)).toContainText("Выполнено");
  await expect(hero(page).locator(".plan-next time")).toHaveAttribute("datetime", "2026-11-17");
  await expect(hero(page).getByRole("button", { name: "Начать тренировку", exact: true })).toHaveCount(0);
  await viewRecord.tap();
  await expect(page.getByRole("dialog", { name: training.name })).toContainText("70 кг × 5");
  await page.keyboard.press("Escape");
  await alternatives(page).getByRole("button", { name: "Пустая тренировка", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Добавить упражнение", exact: true })).toBeVisible();
  await expect(page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })).toHaveCount(0);
});
