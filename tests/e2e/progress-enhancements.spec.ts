import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

test("WeeklyTrendChart switches metrics, handles bar clicks and fits 320px/390px viewports", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("Неделя 1", "2026-10-20", [["bench", 80, 5, 3]]),
      doneWorkout("Неделя 2", "2026-10-27", [["squat", 110, 5, 4]]),
      doneWorkout("Неделя 3", "2026-11-08", [["bench", 90, 5, 2]]),
    ],
  });

  await nav(page, "Прогресс").click();
  await expect(page.getByRole("heading", { name: "Подходы по неделям" })).toBeVisible();

  const weekSelect = page.getByLabel("Неделя на графике");
  const initialWeek = await weekSelect.inputValue();

  await page.locator(".weekly-trend-bars i:not(.empty)").first().click();
  await expect(weekSelect).not.toHaveValue(initialWeek);
  await expect(page.locator(".weekly-trend-detail output")).toContainText("тренировка");

  const metricsGroup = page.getByRole("group", { name: "Показатель по неделям" });
  await metricsGroup.getByRole("button", { name: "Тоннаж", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Тоннаж по неделям" })).toBeVisible();

  await metricsGroup.getByRole("button", { name: "Тренировки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Тренировки по неделям" })).toBeVisible();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("StrengthProgressPanel filters periods, toggles 1RM/Volume and omits 1RM for bodyweight lifts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("Старый рекорд", "2026-09-20", [["bench", 100, 5, 2]]),
      doneWorkout("После перерыва", "2026-10-25", [
        ["bench", 80, 5, 2],
        ["pullup", 0, 12, 3],
      ]),
      doneWorkout("Прошлая неделя", "2026-11-08", [
        ["bench", 90, 5, 2],
        ["pullup", 0, 15, 3],
      ]),
    ],
  });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Сила", exact: true }).click();

  const metricsSection = page.getByRole("region", { name: "Показатели силы" });
  await expect(metricsSection).toContainText("100 кг");

  await page.getByRole("group", { name: "Период динамики" }).getByRole("button", { name: "4 нед.", exact: true }).click();
  await expect(metricsSection).toContainText("90 кг");
  await expect(metricsSection).not.toContainText("100 кг");

  const metricGroup = page.getByRole("group", { name: "Метрика графика" });
  await metricGroup.getByRole("button", { name: "1ПМ", exact: true }).click();
  await expect(page.getByRole("img", { name: /1ПМ:/ })).toBeVisible();

  await metricGroup.getByRole("button", { name: "Объём", exact: true }).click();
  await expect(page.getByRole("img", { name: /Объём:/ })).toBeVisible();

  await page.getByLabel(/Упражнение:/).click();
  await page.getByRole("option", { name: /Подтягивания прямым хватом/ }).first().click();

  await expect(page.getByRole("group", { name: "Метрика графика" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Динамика:.*Подтягивания прямым хватом/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "1ПМ", exact: true })).toHaveCount(0);
});

test("ProgressOverview exposes 4 independent non-exclusive analysis accordions", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, {
    workouts: [doneWorkout("База", "2026-11-08", [["bench", 85, 5, 3]])],
  });

  await nav(page, "Прогресс").click();
  const details = page.getByRole("region", { name: "Дополнительный анализ", exact: true })
    .locator(":scope > details");
  await expect(details).toHaveCount(4);

  // Expanded panels can add their own <details>; those must not shift these selectors.
  const forecast = details.filter({ has: page.getByText("Тренировочный DOTS и прогноз целей", { exact: true }) });
  const audit = details.filter({ has: page.getByText("Аудит гипертрофии", { exact: true }) });
  await forecast.locator(":scope > summary").click();
  await expect(forecast).toHaveJSProperty("open", true);
  await audit.locator(":scope > summary").click();
  await expect(audit).toHaveJSProperty("open", true);
  await expect(forecast).toHaveJSProperty("open", true);
});

test("BodyweightModal removes duplicate current-weight card and legacy NEAT verdict block", async ({ page }) => {
  await round01Fixture(page);
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  await expect(page.locator(".bw-neat-card")).toHaveCount(0);
  const bwStats = page.getByRole("region", { name: "Показатели веса" });
  await expect(bwStats).toContainText("Диапазон");
  await expect(bwStats).not.toContainText("Текущий вес");
});

test("AdaptiveNutritionPanel hides technical jargon and syncs logs across page reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: [] });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  const panel = page.locator(".nut-shell");
  await expect(panel).toBeVisible();
  for (const jargon of ["Калман", "RED-S", "Deload v2", "David Laid DUP v2"]) {
    await expect(panel).not.toContainText(jargon);
  }

  // Record a weigh-in so AdaptiveNutritionEngine activates Pro mode (trendSeries > 0)
  await page.getByLabel("Вес, кг").fill("82.0");
  await page.getByRole("button", { name: /Сохранить замер|Обновить замер/ }).click();

  const putPromise = page.waitForResponse(
    (res) => res.url().includes("/api/nutrition") && res.request().method() === "PUT" && res.status() === 200,
  );
  await panel.locator('input[name="caloriesKcal"]').fill("3100");
  await panel.locator('input[name="proteinG"]').fill("150");
  await panel.getByRole("button", { name: "Сохранить день" }).click();
  await putPromise;

  await expect(panel.locator(".nut-sync-btn")).toContainText("Синхронизировано");
  await expect(panel).toContainText("1 дн. в базе");

  // Clear local cache before reload so restoration proves D1 GET /api/nutrition round-trip.
  await page.evaluate(() => {
    localStorage.removeItem("tyaga-nutrition-v5:round01-user");
    localStorage.removeItem("tyaga-nutrition-sync-v5:round01-user");
  });
  const getPromise = page.waitForResponse(
    (res) => res.url().includes("/api/nutrition") && res.request().method() === "GET" && res.status() === 200,
  );
  await page.reload();
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();
  await getPromise;

  await expect(page.locator(".nut-shell .nut-mode-badge")).toContainText("Точный расчёт");
  await expect(page.locator(".nut-shell .nut-sync-btn")).toContainText("Синхронизировано");
  await expect(page.locator(".nut-shell")).toContainText("1 дн. в базе");
  await page.locator(".nut-shell").getByText("Последние записи питания (1)").click();
  await expect(page.locator(".nut-shell .nut-logs-list")).toContainText("3100 ккал");
});
