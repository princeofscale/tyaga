import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const dates = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"];
test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

test("Стабильная тяжёлая серия: возможное плато, шаг без прибавки, динамика и переход к последнему подходу", async ({ page }) => {
  const workouts = dates.slice(-4).map(date => doneWorkout("Тяжёлая серия", date, [["bench", 80, 8, 3]]));
  for (const w of workouts) w.exercises[0].sets[2].reps = 6;
  const fixture = await round01Fixture(page, { workouts });
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  const advice = page.getByRole("region", { name: "Следующая тренировка" });
  await expect(advice).toContainText("Возможное плато");
  await expect(advice).toContainText("22 → 22 → 22 → 22");
  await expect(advice).toContainText("Не повышай нагрузку");
  const change = page.getByRole("region", { name: "От первого подхода к последнему" });
  await expect(change).toContainText("-2 повт. (-25%)");
  await expect(change).toContainText("8 → 6 повт.");
  const end = change.getByRole("button", { name: /^Последний/ });
  await end.press("Enter");
  const source = page.getByRole("group", { name: "Исходный подход: Жим штанги лёжа" });
  await expect(source).toBeFocused();
  await expect(source).toContainText("80 кг × 6");
  await page.keyboard.press("Escape");
  await expect(end).toBeFocused();
  await expect(page.getByRole("region", { name: "Прогноз цели" })).toContainText("Нет устойчивого роста");
  expect(fixture.errors).toEqual([]);
});

test("Смена диапазона меняет подсказку с одного повтора на шаг штанги, не меняя журнал", async ({ page }) => {
  const w = doneWorkout("Верх", dates[5], [["bench", 80, 8, 3]]);
  w.exercises[0].sets[1].rir = 2;
  const fixture = await round01Fixture(page, { workouts: [w] });
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  const advice = page.getByRole("region", { name: "Следующая тренировка" });
  await expect(advice).toContainText("подход №2 на этой отметке: 8 → 9 повт.");
  await advice.getByLabel("Диапазон для подсказки").selectOption({ label: "6–8 повт." });
  await expect(advice).toContainText("Попробуй 82,5 кг × 6");
  await expect(page.getByRole("region", { name: "Прогноз цели" })).toContainText("Нужны 4 разных дня");
  expect(fixture.savedBodies).toHaveLength(0);
  expect(fixture.errors).toEqual([]);
});

test("Сценарные даты и надёжность, одна цель в двух разделах, переключение периода и мобильная вёрстка", async ({ page }) => {
  const workouts = dates.map((date, i) => doneWorkout("Жим", date, [["bench", 90 + i, 1, 1]]));
  const fixture = await round01Fixture(page, { workouts });
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  const goal = page.getByRole("region", { name: "Прогноз цели", exact: true });
  await expect(goal).toContainText("Надёжность: высокая");
  await expect(goal).toContainText("8 дек. 2026 – 27 дек. 2026");
  await expect(goal.locator(".sf-target-kg")).toHaveText("100 кг");
  await goal.getByRole("button", { name: /Увеличить цель/ }).press("Enter");
  await expect(goal.locator(".sf-target-kg")).toHaveText("102,5 кг");
  const datesText = await goal.locator(".sf-eta-pill").innerText();
  expect(datesText).not.toContain("8 дек. 2026 – 27 дек. 2026");
  await page.getByRole("button", { name: "4 нед.", exact: true }).tap();
  await expect(goal).toContainText("Надёжность: низкая");
  await page.getByRole("button", { name: "Всё", exact: true }).tap();
  expect(await smallTargets(page)).toEqual([]);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 });
    for (const size of [100, 200]) {
      await page.evaluate(n => { document.documentElement.style.fontSize = `${n}%`; }, size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      for (const scope of [".exercise-goal", ".exercise-guidance"]) expect(await clipped(page, scope)).toEqual({ wide: [], overlaps: [] });
    }
  }
  await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
  await page.getByRole("tab", { name: "Обзор", exact: true }).tap();
  await page.getByText("Тренировочный DOTS и прогноз целей", { exact: true }).tap();
  const card = page.getByRole("region", { name: "Тренировочный DOTS и прогноз целей", exact: true });
  await expect(card.locator(".sf-target-kg")).toHaveText("102,5 кг");
  await expect(card.locator(".sf-eta-pill")).toHaveText(datesText);
  await card.getByRole("button", { name: /Уменьшить цель/ }).tap();
  await card.getByRole("button", { name: "График" }).tap();
  await expect(goal.locator(".sf-target-kg")).toHaveText("100 кг");
  expect(fixture.errors).toEqual([]);
});
