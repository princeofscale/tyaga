import { expect, test, type Page } from "@playwright/test";
import { newDraft } from "../../src/lib/draft";
import { NOW, doneWorkout, mark, nav, round01Fixture, startWith } from "./fixtures/round01";

const BENCH = "Жим штанги лёжа";
const DURATION = "Длительность тренировки, минуты";
const MINUTE = 60_000;
const finish = (page: Page) => page.getByRole("button", { name: "Завершить тренировку", exact: true });
const review = (page: Page) => page.getByRole("dialog", { name: "Проверь длительность тренировки", exact: true });

test("a forgotten workout suggests its last completed set and waits for confirmation", async ({ page }) => {
  const fixture = await round01Fixture(page);
  await startWith(page, BENCH);
  await page.clock.setFixedTime(new Date(NOW.getTime() + 37 * MINUTE));
  await mark(page, 1);
  const completed = page.getByRole("button", { name: `Снять отметку: ${BENCH}, подход 1`, exact: true });
  await expect(completed).toBeVisible();
  await page.clock.setFixedTime(new Date(NOW.getTime() + 7 * 60 * MINUTE));
  await finish(page).click();
  const dialog = review(page);
  await expect(dialog.getByLabel(DURATION, { exact: true })).toHaveValue("37");
  await expect(dialog.getByText(/последнего отмеченного подхода/)).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(0);
  await dialog.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(completed).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(0);

  await finish(page).click();
  await dialog.getByLabel(DURATION, { exact: true }).fill("42.5");
  await dialog.getByRole("button", { name: "Подтвердить и сохранить", exact: true }).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(1);
  expect(fixture.savedBodies[0]).toMatchObject({ duration: 42.5, exercises: [{ exerciseId: "bench" }] });
  expect(fixture.savedBodies[0].exercises[0].sets.filter((set) => set.done))
    .toMatchObject([{ done: true, weight: 60, reps: 8 }]);
});

test("a legacy draft with no reliable completion time asks for minutes without guessing", async ({ page }) => {
  const fixture = await round01Fixture(page);
  const old = newDraft(doneWorkout("Старый черновик", "2026-11-09", [["bench", 62, 6, 1]]), false, NOW.getTime() - 24 * 60 * MINUTE);
  await page.evaluate(({ id, old }) => localStorage.setItem(`tyaga-draft-account:${id}`, JSON.stringify(old)), { id: fixture.profile.id, old });
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  await finish(page).click();
  const dialog = review(page);
  await expect(dialog.getByLabel(DURATION, { exact: true })).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Подтвердить и сохранить", exact: true })).toBeDisabled();
  expect(fixture.savedBodies).toHaveLength(0);
  await dialog.getByLabel(DURATION, { exact: true }).fill("48");
  await dialog.getByRole("button", { name: "Подтвердить и сохранить", exact: true }).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies[0]).toMatchObject({ duration: 48, date: "2026-11-09", exercises: [{ exerciseId: "bench", sets: [{ done: true, weight: 62, reps: 6 }] }] });
});

test("manual duration is saved for both a live workout and an edited history item", async ({ page }) => {
  const fixture = await round01Fixture(page, { workouts: [doneWorkout("Из истории", "2026-11-09", [["bench", 70, 5, 1]])] });
  await startWith(page, BENCH);
  await mark(page, 1);
  const metadata = page.getByRole("button", { name: "Дата, длительность и заметки", exact: true });
  const field = page.getByRole("group", { name: "Дата и длительность записи" }).getByLabel(DURATION, { exact: true });
  await metadata.click();
  await field.fill("39");
  await finish(page).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  await expect(review(page)).toHaveCount(0);
  expect(fixture.savedBodies[0].duration).toBe(39);

  await nav(page, "История").click();
  await page.locator(".session-item").filter({ hasText: "Из истории" }).click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await metadata.click();
  await expect(field).toHaveValue("50");
  await field.fill("54");
  await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies.at(-1)).toMatchObject({ duration: 54, date: "2026-11-09" });
});
