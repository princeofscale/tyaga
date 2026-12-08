import { expect, test, type Page } from "@playwright/test";
import type { Draft } from "../../src/lib/draft";
import { NOW, mark, round01Fixture, startWith } from "./fixtures/round01";

const BENCH = "Жим штанги лёжа";
const EDIT = "Исправить записанный подход";
const FINISH = "Завершить тренировку";
const minutes = 60_000;
const dock = (page: Page) => page.getByRole("region", { name: "После подхода", exact: true });
const rest = (page: Page) => page.getByRole("region", { name: "Таймер отдыха", exact: true });
const finish = (page: Page) => page.getByRole("button", { name: FINISH, exact: true });
const field = (page: Page, n: number, label: string) => page.getByLabel(`${BENCH}, подход ${n}, ${label}`, { exact: true });
const begin = async (page: Page, phone = false) => {
  const fixture = await round01Fixture(page, { workoutMode: phone ? "auto" : "list" });
  await startWith(page, BENCH);
  if (!phone) await page.getByRole("button", { name: "Режим «В зале»", exact: true }).click();
  return fixture;
};
const read = (page: Page, id: string): Promise<Draft | null> => page.evaluate((id) => JSON.parse(localStorage.getItem(`tyaga-draft-account:${id}`) ?? "null"), id);

test.describe("narrow gym dock", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("correction keeps paused rest, next selected set, and the untouched pending values", async ({ page }) => {
    const fixture = await begin(page, true);
    await mark(page, 1, BENCH, "70", "8");
    const panel = dock(page);
    await expect(panel).toContainText(`Записано: ${BENCH} · 70 кг × 8`);
    await expect(panel).toContainText(`Дальше: ${BENCH} · подход 2/3`);
    await expect(panel.getByRole("region", { name: "Таймер отдыха", exact: true })).toBeVisible();
    const edit = panel.getByRole("button", { name: EDIT, exact: true });
    expect((await edit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const sections = await panel.locator(".workout-receipt-head, .rest-bar, .rest-body, .rest-copy, .rest-notify-strip, .workout-receipt-next").evaluateAll((nodes) => nodes.map((node) => {
      const r = node.getBoundingClientRect();
      const css = getComputedStyle(node);
      return { classes: node.className, width: r.width, height: r.height, columns: css.gridTemplateColumns, rows: css.gridTemplateRows };
    }));
    expect((await panel.boundingBox())!.height, JSON.stringify(sections)).toBeLessThan(180);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);

    await page.getByRole("button", { name: "Рабочий 3 из 3", exact: true }).tap();
    await field(page, 3, "вес").fill("72.5");
    await field(page, 3, "повторы").fill("9");
    await rest(page).getByRole("button", { name: "Приостановить таймер", exact: true }).tap();
    await expect(panel).toContainText(`Дальше: ${BENCH} · подход 3/3 · 72,5 кг × 9`);
    await expect(rest(page).getByRole("button", { name: "Продолжить таймер", exact: true })).toBeVisible();
    await expect.poll(async () => (await read(page, fixture.profile.id))?.pausedRest).toBeGreaterThan(0);
    const before = (await read(page, fixture.profile.id))!;

    await edit.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Исправить подход", exact: true });
    await expect(dialog.getByLabel("Вес, кг", { exact: true })).toBeFocused();
    await dialog.getByLabel("Вес, кг", { exact: true }).fill("75");
    await dialog.getByLabel("Повторы", { exact: true }).fill("7");
    await dialog.getByRole("button", { name: "Сохранить подход", exact: true }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(panel).toContainText(`Записано: ${BENCH} · 75 кг × 7`);
    await expect(panel).toContainText(`Дальше: ${BENCH} · подход 3/3 · 72,5 кг × 9`);
    await expect(rest(page).getByRole("button", { name: "Продолжить таймер", exact: true })).toBeVisible();
    await expect(field(page, 3, "вес")).toHaveValue("72.5");
    await expect(field(page, 3, "повторы")).toHaveValue("9");
    await expect.poll(async () => (await read(page, fixture.profile.id))?.workout.exercises[0].sets[0].weight).toBe(75);
    const after = (await read(page, fixture.profile.id))!;
    expect(after.workout.exercises[0].sets[0]).toMatchObject({ weight: 75, reps: 7, done: true });
    expect(after.workout.exercises[0].sets.slice(1)).toEqual(before.workout.exercises[0].sets.slice(1));
    for (const key of ["restUntil", "pausedRest", "restFocus", "lastCompletedSet"] as const) expect(after[key]).toEqual(before[key]);
    expect(fixture.savedBodies).toHaveLength(0);
  });
});

test("last mark cancels rest, offers one finish button, keeps adding and routes to the duration review", async ({ page }) => {
  const fixture = await begin(page);
  await page.clock.setFixedTime(new Date(NOW.getTime() + 37 * minutes));
  await mark(page, 1);
  await expect(rest(page)).toBeVisible();
  await mark(page, 2);
  await expect(rest(page)).toBeVisible();
  await mark(page, 3);
  await expect(rest(page)).toHaveCount(0);
  await expect(finish(page)).toHaveCount(1);
  await expect(dock(page).getByRole("button", { name: FINISH, exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(0);
  await expect.poll(async () => ({ ...(await read(page, fixture.profile.id)) })).toMatchObject({ restUntil: null, pausedRest: null });
  expect((await read(page, fixture.profile.id))?.restFocus).toBeUndefined();

  await page.getByRole("button", { name: "Добавить рабочий подход", exact: true }).click();
  await expect(dock(page)).toContainText(`Дальше: ${BENCH} · подход 4/4`);
  await expect(dock(page).getByRole("button", { name: FINISH, exact: true })).toHaveCount(0);
  await expect(finish(page)).toHaveCount(1);
  await expect(rest(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Удалить выбранный подход", exact: true }).click();
  await expect(dock(page).getByRole("button", { name: FINISH, exact: true })).toBeVisible();

  await page.clock.setFixedTime(new Date(NOW.getTime() + 4 * 60 * minutes));
  await finish(page).click();
  const review = page.getByRole("dialog", { name: "Проверь длительность тренировки", exact: true });
  await expect(review.getByLabel("Длительность тренировки, минуты", { exact: true })).toHaveValue("37");
  expect(fixture.savedBodies).toHaveLength(0);
  await review.getByRole("button", { name: "Подтвердить и сохранить", exact: true }).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies[0]).toMatchObject({ duration: 37, exercises: [{ sets: [expect.objectContaining({ done: true }), expect.objectContaining({ done: true }), expect.objectContaining({ done: true })] }] });
});

test("backdated entries have no live receipt", async ({ page }) => {
  await round01Fixture(page);
  await startWith(page, BENCH);
  await page.getByRole("button", { name: "Дата, длительность и заметки", exact: true }).click();
  await page.getByRole("group", { name: "Дата и длительность записи" }).getByLabel("Дата", { exact: true }).fill("2026-11-09");
  await mark(page, 1);
  await expect(dock(page)).toHaveCount(0);
  await expect(finish(page)).toHaveCount(1);
});
