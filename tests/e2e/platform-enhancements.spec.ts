import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

test("DailyVolumeChart selects dates interactively and fits 320px/360px history layout", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("День ног", "2026-10-25", [["squat", 100, 5, 3]]),
      doneWorkout("День жима", "2026-11-08", [["bench", 80, 5, 4]]),
    ],
  });

  await nav(page, "История").click();
  await page.locator(".volume-fold summary").click();
  const select = page.getByLabel("День за 28 дней");
  await expect(select).toBeVisible();
  const output = page.locator(".volume-chart-detail output");
  await expect(output).toContainText("8 нояб.");

  await select.selectOption("2026-10-25");
  await expect(output).toContainText("25 окт.");
  await expect(output).toContainText("1,5 т");

  await page.locator(".volume-chart .bar-column").last().click();
  await expect(output).toContainText("10 нояб.");

  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("History SessionCard 1-tap repeat avoids nested buttons and opens workout draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, {
    workouts: [doneWorkout("Верх тела", "2026-11-08", [["bench", 85, 5, 3]])],
  });

  await nav(page, "История").click();
  const row = page.locator(".session-item-row").first();
  await expect(row).toBeVisible();
  expect(await row.locator("button button").count()).toBe(0);

  await row.getByRole("button", { name: "Повторить тренировку Верх тела", exact: true }).click();
  await expect(page.locator(".workout-athletic")).toBeVisible();
  await expect(page.locator("main")).toContainText("Жим штанги лёжа");
});

test("StrengthProgressPanel highlights PR sessions on badge, select option and chart", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("Старт", "2026-10-20", [["bench", 80, 5, 3]]),
      doneWorkout("Прогресс", "2026-11-08", [["bench", 92.5, 5, 3]]),
    ],
  });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Сила", exact: true }).click();

  await expect(page.locator(".progress-chart-pr-badge")).toHaveText("Рекорд");
  await expect(page.locator(".progress-chart-pr-dot")).toHaveCount(1);
  const select = page.getByLabel("Выбрать запись", { exact: true });
  await expect(select.locator("option", { hasText: "Рекорд" })).toHaveCount(1);
});

test("AdaptiveNutritionPanel saves check-in snapshot and restores it from D1 on reload", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: [] });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  await page.getByLabel("Вес, кг", { exact: true }).fill("81.0");
  await page.getByRole("button", { name: /Сохранить замер|Обновить замер/ }).click();

  const postCheckin = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === "/api/nutrition/checkins" &&
      res.request().method() === "POST" &&
      res.status() === 200,
  );
  await page.getByRole("button", { name: "Сохранить снимок расчёта", exact: true }).click();
  await postCheckin;

  const panel = page.locator(".nut-shell");
  await expect(panel.getByText("История перерасчётов (1)")).toBeVisible();
  await panel.getByText("История перерасчётов (1)").click();
  await expect(panel).toContainText("ккал");

  await page.evaluate(() => {
    localStorage.removeItem("tyaga-nutrition-v5:round01-user");
    localStorage.removeItem("tyaga-nutrition-sync-v5:round01-user");
    localStorage.removeItem("tyaga-nutrition-checkins-v5:round01-user");
  });

  const getCheckins = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === "/api/nutrition/checkins" &&
      res.request().method() === "GET" &&
      res.status() === 200,
  );
  await page.reload();
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();
  await getCheckins;

  await expect(page.locator(".nut-shell").getByText("История перерасчётов (1)")).toBeVisible();
});

test("PWA shortcut /?tab=bodyweight opens bodyweight tab and cleans query params", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, { workouts: [] });

  await page.goto("/?tab=bodyweight");
  await expect(page.getByRole("region", { name: "Сводка веса тела", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.location.search)).toBe("");
});
