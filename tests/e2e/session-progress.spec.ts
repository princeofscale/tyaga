import { expect, test } from "@playwright/test";
import { doneWorkout, mark, nav, round01Fixture, startWith } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const bench = "Жим штанги лёжа";
const squat = "Приседания со штангой";
test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", locale: "ru-RU", timezoneId: "Europe/Saratov" });

test("Итоги после сохранения: видна прибавка в конце серии, Enter открывает разбор и график, удаление убирает итог", async ({ page }) => {
  const older = doneWorkout("Прошлый жим", "2026-11-02", [["bench", 80, 8, 3]]);
  older.exercises[0].sets[1].reps = 7;
  older.exercises[0].sets[2].reps = 6;
  const fixture = await round01Fixture(page, { workouts: [older] });
  await startWith(page, bench);
  for (const [i, reps] of [8, 8, 7].entries()) {
    await page.getByLabel(`${bench}, подход ${i + 1}, вес`, { exact: true }).fill("80");
    await page.getByLabel(`${bench}, подход ${i + 1}, повторы`, { exact: true }).fill(String(reps));
    await mark(page, i + 1, bench);
  }
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  const recap = page.locator(".session-insights .session-compare");
  const summary = recap.locator("summary");
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(`${bench} · +2 повт. за 3 подхода`);
  await summary.press("Enter");
  await expect(recap).toContainText("8 + 7 + 6 → 8 + 8 + 7");
  await expect(recap).toContainText("всего 21 → 23");
  await expect(recap).not.toContainText("Рекорд повторов");
  expect(await smallTargets(page)).toEqual([]);
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await clipped(page, ".session-compare")).toEqual({ overlaps: [], wide: [] });
  const layout = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const wide = Array.from(document.querySelectorAll("main *")).filter(el => el.getBoundingClientRect().right > width + 1)
      .slice(0, 20).map(el => `${el.tagName}.${el.className} ${Math.round(el.getBoundingClientRect().right)}`);
    return { overflow: document.documentElement.scrollWidth - width, wide };
  });
  expect(layout.overflow, layout.wide.join(", ")).toBeLessThanOrEqual(0);
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await recap.getByRole("button", { name: /График: Жим/ }).press("Enter");
  const panel = page.getByRole("tabpanel", { name: "Сила" });
  await expect(panel).toBeFocused();
  await expect(panel.getByRole("region", { name: "Сравнение подходов" })).toContainText("+2 повт.");
  await nav(page, "История").tap();
  await page.getByTestId("session-item").first().tap();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).tap();
  await page.getByRole("dialog", { name: "Удалить тренировку?" }).getByRole("button", { name: "Удалить", exact: true }).tap();
  await expect(page.getByTestId("session-item")).toHaveCount(1);
  await expect(page.locator(".session-insights")).toHaveCount(0);
  expect(fixture.savedBodies).toHaveLength(1);
  expect(fixture.deleted).toEqual([fixture.savedBodies[0].id]);
  expect(fixture.errors).toEqual([]);
});

test("История: даты по упражнениям, рекорд повторов, без влияния будущей записи и переход к нужному графику", async ({ page }) => {
  const current = doneWorkout("Смешанная", "2026-11-08", [["bench", 80, 10, 1], ["squat", 105, 6, 1], ["body-squat", 0, 12, 1]]);
  const fixture = await round01Fixture(page, { workouts: [
    doneWorkout("Более поздняя", "2026-11-09", [["bench", 80, 14, 1]]), current,
    doneWorkout("Ноги", "2026-11-06", [["squat", 100, 8, 1]]),
    doneWorkout("Верх", "2026-11-03", [["bench", 80, 8, 1]]),
    doneWorkout("Давно", "2026-10-12", [["bench", 80, 6, 1], ["squat", 95, 10, 1]]),
  ] });
  await nav(page, "История").tap();
  await page.getByTestId("session-item").filter({ hasText: current.name }).tap();
  const dialog = page.getByRole("dialog", { name: current.name });
  const recap = dialog.locator(".session-compare");
  await recap.locator("summary").tap();
  const rows = recap.locator(".session-compare-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: bench })).toContainText("3 нояб. 2026 · «Верх»");
  await expect(rows.filter({ hasText: bench })).toContainText("Рекорд повторов на этом весе");
  await expect(rows.filter({ hasText: squat })).toContainText("6 нояб. 2026 · «Ноги»");
  await expect(rows.filter({ hasText: squat })).toContainText("100 × 8 → 105 × 6");
  await expect(rows.filter({ hasText: squat }).locator(".is-up")).toHaveCount(0);
  await expect(recap).toContainText("Точка отсчёта");
  await expect(recap).not.toContainText("Более поздняя");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await clipped(page, "dialog .session-compare")).toEqual({ overlaps: [], wide: [] });
  expect(await recap.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await recap.getByRole("button", { name: new RegExp(`График: ${squat}`) }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("tabpanel", { name: "Сила" })).toBeFocused();
  await expect(page.getByLabel(`Упражнение: ${squat}`, { exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(0);
  expect(fixture.errors).toEqual([]);
});

test("Без сети: локальная запись сразу получает разбор, после синхронизации итог и тренировка остаются в одном экземпляре", async ({ page }) => {
  const fixture = await round01Fixture(page, { workouts: [doneWorkout("База", "2026-11-08", [["bench", 60, 7, 1]])] });
  let offline = true;
  await page.route("**/api/workouts", route => offline && route.request().method() === "PUT" ? route.abort("internetdisconnected") : route.fallback());
  await startWith(page, bench);
  await page.getByLabel(`${bench}, подход 1, повторы`, { exact: true }).fill("8");
  await mark(page, 1, bench, "60", "8");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  const summary = page.locator(".session-insights .session-compare summary");
  await expect(summary).toContainText("+1 повт.");
  await expect(page.locator(".pending-banner")).toContainText("Ждёт отправки: 1");
  expect(fixture.savedBodies).toHaveLength(0);
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".pending-banner")).toHaveCount(0);
  await expect(summary).toContainText("+1 повт.");
  await expect(page.getByTestId("session-item")).toHaveCount(2);
  expect(fixture.savedBodies).toHaveLength(1);
  expect(fixture.errors).toEqual([]);
});
