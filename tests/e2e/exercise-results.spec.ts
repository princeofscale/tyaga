import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const bench = "Жим штанги лёжа";
const summaryName = "Что изменилось в упражнениях";
const compareName = "Сравнение подходов";

test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

test("Сводка и сравнение: одинаковый лучший жим, два дополнительных повтора, фокус на исходном подходе", async ({ page }) => {
  const first = doneWorkout("Первая", "2026-11-02", [["bench", 80, 8, 3], ["squat", 100, 8, 1]]);
  const last = doneWorkout("Вторая", "2026-11-09", [["bench", 80, 8, 3], ["squat", 105, 6, 1]]);
  first.exercises[0].sets[1].reps = 7;
  first.exercises[0].sets[2].reps = 6;
  last.exercises[0].sets[2].reps = 7;
  last.exercises[0].sets[0].rir = 0;
  last.exercises[0].sets.unshift({ ...last.exercises[0].sets[0], id: "warm", weight: 40, warmup: true });
  const fixture = await round01Fixture(page, { workouts: [last, first] });
  await nav(page, "Прогресс").tap();
  const summary = page.getByRole("region", { name: summaryName });
  const press = summary.getByRole("button", { name: new RegExp(bench) });
  await expect(press).toContainText("80 кг × 8 → 80 кг × 8");
  await expect(press).toContainText("+2 повт. за 3 подхода");
  await expect(press).toContainText("RIR 1 → 0");
  await expect(summary).toContainText("+5 кг · -2 повт.");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  expect(await clipped(page, ".exercise-changes")).toEqual({ wide: [], overlaps: [] });
  await press.press("Enter");
  const panel = page.getByRole("tabpanel", { name: "Сила" });
  await expect(panel).toBeFocused();
  const compare = panel.getByRole("region", { name: compareName });
  await expect(compare).toContainText("8 + 7 + 6 = 21 повт.");
  await expect(compare).toContainText("8 + 8 + 7 = 23 повт.");
  expect(await clipped(page, ".visit-comparison")).toEqual({ wide: [], overlaps: [] });
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  const source = compare.getByRole("button", { name: /^Стало/ });
  await source.press("Enter");
  const detail = page.getByRole("dialog", { name: last.name, exact: true });
  const focus = detail.getByRole("group", { name: `Исходный подход: ${bench}` });
  await expect(focus).toBeFocused();
  await expect(focus).toContainText("RIR 0");
  await expect(detail).toContainText("40 кг");
  await expect(detail).toContainText("Приседания со штангой");
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  expect(fixture.errors).toEqual([]);
});

test("Повторы на одном весе: смена веса и периода обновляет график, статистику, источник и историю", async ({ page }) => {
  const old = doneWorkout("Старая", "2026-09-10", [["bench", 80, 6, 1]]);
  const first = doneWorkout("Начало", "2026-10-25", [["bench", 80, 7, 2]]);
  const second = doneWorkout("Середина", "2026-11-03", [["bench", 80, 8, 2]]);
  const third = doneWorkout("Последняя", "2026-11-09", [["bench", 80, 9, 3]]);
  third.exercises[0].sets[0].weight = 90;
  third.exercises[0].sets[0].reps = 4;
  third.exercises[0].sets[1].rir = null;
  const fixture = await round01Fixture(page, { workouts: [third, first, second, old, doneWorkout("[Разгрузка]", "2026-11-10", [["bench", 80, 3, 1]])] });
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  const metric = page.getByRole("group", { name: "Метрика графика" });
  await metric.getByRole("button", { name: "Повторы", exact: true }).tap();
  const load = page.getByLabel("Вес для сравнения");
  await expect(load).toHaveValue("80");
  await expect(page.getByRole("img", { name: `Повторы: ${bench} · 80 кг` })).toBeVisible();
  const metrics = page.getByRole("region", { name: "Показатели силы" });
  await expect(metrics).toContainText("+3 повт.");
  await expect(metrics).not.toContainText("1ПМ");
  const compare = page.getByRole("region", { name: compareName });
  const baseline = compare.getByLabel("С чем сравнить последнюю тренировку");
  await expect(baseline).toHaveValue(second.id);
  await baseline.selectOption(old.id);
  await expect(compare).toContainText("+3 повт. в лучшем подходе");
  await expect(compare).toContainText("Число подходов разное (1 и 2)");
  await expect(compare).toContainText("RIR не указан");
  await page.getByRole("group", { name: "Период динамики" }).getByRole("button", { name: "4 нед." }).tap();
  await expect(metrics).toContainText("+2 повт.");
  await expect(baseline).toHaveValue(second.id);
  await expect(page.getByLabel("Выбрать запись").locator("option")).toHaveCount(3);
  await expect(page.getByText("История · 3 записи", { exact: true })).toBeVisible();
  await page.getByLabel("Выбрать запись").selectOption(first.id);
  await expect(page.locator(".progress-chart-readout strong")).toContainText("7 повт.");
  await load.focus();
  await load.selectOption("90");
  await expect(load).toBeFocused();
  await expect(page.locator(".progress-chart-readout strong")).toContainText("4 повт.");
  await expect(page.getByRole("img", { name: `Повторы: ${bench} · 90 кг` })).toBeVisible();
  await expect(compare).toContainText("одна обычная тренировка");
  await expect(metrics).toContainText("4 повт.");
  await expect(metrics).toContainText("Нужны две записи");
  await expect(page.getByText("История · 1 запись", { exact: true })).toBeVisible();
  await load.selectOption("80");
  expect(await smallTargets(page)).toEqual([]);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 });
    for (const size of [100, 200]) {
      await page.evaluate(n => { document.documentElement.style.fontSize = `${n}%`; }, size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px, ${size}%`).toBeLessThanOrEqual(1);
      expect(await clipped(page, ".visit-comparison")).toEqual({ wide: [], overlaps: [] });
    }
  }
  expect(fixture.errors).toEqual([]);
});

test("Обзор не сравнивает разную амплитуду; расширение периода открывает нужный вариант упражнения", async ({ page }) => {
  const history = ["2026-10-10", "2026-11-01", "2026-11-09"].map((date, i) => doneWorkout(`Жим ${i}`, date, [["bench", 80, 5 + i, 1]]));
  for (const w of [history[0], history[2]]) w.exercises[0].sets[0].execution = { rom: "shortened_partial" };
  await round01Fixture(page, { workouts: history });
  await nav(page, "Прогресс").tap();
  const overview = page.getByRole("region", { name: summaryName });
  await expect(overview).toHaveCount(0);
  await page.getByRole("button", { name: "8 нед.", exact: true }).tap();
  await overview.getByRole("button", { name: /частичная в сокращённой позиции/ }).tap();
  const compare = page.getByRole("region", { name: compareName });
  await expect(compare).toContainText("+2 повт. в лучшем подходе");
  await expect(compare).toContainText("10 окт. 2026");
  await expect(page.getByRole("button", { name: "1ПМ", exact: true })).toHaveCount(0);
});
