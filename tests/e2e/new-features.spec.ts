import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

test("History exports UTF-8 BOM CSV with workout sets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, {
    workouts: [doneWorkout("Грудь и спина", "2026-11-08", [["bench", 85, 5, 3]])],
  });

  await nav(page, "История").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Экспорт CSV", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^tyaga-workouts-.*\.csv$/);
  const path = await download.path();
  expect(path).toBeTruthy();
  const content = await readFile(path!, "utf8");
  expect(content.startsWith("\uFEFFDate,Workout Name,Duration,")).toBe(true);
  expect(content).toContain("2026-11-08,Грудь и спина,50,Жим штанги лёжа,1,85,5,1,0");
});

test("WorkoutDetailModal / SessionInsights displays prior session comparison deltas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("Силовая", "2026-11-08", [["bench", 85, 5, 3]]),
      doneWorkout("Силовая", "2026-11-02", [["bench", 80, 5, 3]]),
    ],
  });

  await nav(page, "История").click();
  await page.getByTestId("session-item").first().click();
  const compare = page.getByRole("dialog").locator(".session-compare");
  await expect(compare).toBeVisible();
  await expect(compare.locator("summary")).toContainText("+5 кг");
  await compare.locator("summary").click();
  await expect(compare).toContainText("8 нояб. 2026");
  await expect(compare).toContainText("2 нояб. 2026");
  await expect(compare).not.toContainText("Сегодня");
  await expect(compare).toContainText("Жим штанги лёжа");
  await expect(compare).toContainText("80 × 5 → 85 × 5");
  await expect(compare.locator(".session-compare-delta.is-up")).toContainText("+5 кг");
});

test("ProgressOverview compares current and prior periods cleanly at 390px and 320px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, {
    workouts: [
      doneWorkout("Ноябрь", "2026-11-05", [["bench", 90, 5, 3]]),
      doneWorkout("Октябрь", "2026-10-06", [["bench", 80, 5, 2]]),
    ],
  });

  await nav(page, "Прогресс").click();
  const disclosure = page.locator(".progress-period-compare");
  await expect(disclosure).toBeVisible();
  await disclosure.locator("summary").click();

  const table = disclosure.locator(".progress-compare-table");
  await expect(table).toBeVisible();
  await expect(table).toContainText("Тренировки");
  await expect(table).toContainText("Подходы");
  await expect(table).toContainText("+50%");
  await expect(table).toContainText("Тоннаж");
  await expect(table).toContainText("+69%");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 568 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test("AdaptiveNutritionPanel renders mini SVG TDEE trend chart with 2+ check-in snapshots", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: [] });

  const priorCheckin = {
    checkinDate: "2026-11-03",
    engineMode: "lite",
    tdeeStatus: "prior",
    goalMode: "maintenance",
    priorTdeeKcal: 2550,
    adaptiveTdeeKcal: 2550,
    confidence: 0.3,
    trendWeightKg: 81.4,
    ratePctPerWeek: 0,
    nextTargetKcal: 2550,
    safetyFloorKcal: 2100,
    safetyFloorHit: false,
    neatPlateauDetected: false,
    dietBreakRecommended: false,
    dietBreakReason: null,
    energyStatus: "maintenance",
    capacityMultiplier: 1,
    adjustmentReason: "Прошлый снимок",
    createdAt: 1762160000000,
  };
  const storedCheckins: Array<Record<string, unknown>> = [priorCheckin];

  await page.route("**/api/nutrition/checkins", async (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accountId: "round01-user", checkins: storedCheckins }),
      });
    }
    if (req.method() === "POST") {
      const body = req.postDataJSON() as { checkin?: Record<string, unknown> } & Record<string, unknown>;
      const raw = (body.checkin ?? body) as Record<string, unknown>;
      const saved: Record<string, unknown> = { ...raw, createdAt: 1762776000000 };
      const rest = storedCheckins.filter((c) => c.checkinDate !== saved.checkinDate);
      storedCheckins.splice(0, storedCheckins.length, saved, ...rest);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accountId: "round01-user", checkin: saved }),
      });
    }
    return route.fallback();
  });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  await page.getByLabel("Вес, кг", { exact: true }).fill("81.0");
  await page.getByRole("button", { name: /Сохранить замер|Обновить замер/ }).click();

  const postCheckin = page.waitForResponse(
    (res) =>
      new URL(res.url()).pathname === "/api/nutrition/checkins" &&
      res.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Сохранить снимок расчёта", exact: true }).click();
  await postCheckin;

  const panel = page.locator(".nut-shell");
  await expect(panel.getByText("История перерасчётов (2)")).toBeVisible();
  await panel.getByText("История перерасчётов (2)").click();

  const chart = panel.locator(".nut-checkin-chart");
  await expect(chart).toBeVisible();
  await expect(chart.locator("svg polyline.nut-checkin-line")).toHaveCount(1);
  await expect(chart.locator("svg circle.nut-checkin-dot")).toHaveCount(2);
  await expect(chart.locator("figcaption")).toContainText("2550");
});

test("BodyMeasurementsCard saves 2 dates, computes delta, persists across reload, and fits 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, { workouts: [] });

  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  const fold = page.locator(".bw-measurements-fold");
  await fold.locator("summary").click();

  await fold.getByLabel("Дата замеров", { exact: true }).fill("2026-11-01");
  await fold.getByLabel("Талия, см", { exact: true }).fill("84");
  await fold.getByRole("button", { name: "Сохранить замеры", exact: true }).click();

  await fold.getByLabel("Дата замеров", { exact: true }).fill("2026-11-10");
  await fold.getByLabel("Талия, см", { exact: true }).fill("82,5");
  await fold.getByRole("button", { name: "Сохранить замеры", exact: true }).click();

  await expect(fold.locator(".bw-measurement-tile")).toContainText("82,5 см");
  await expect(fold.locator(".bw-measurement-delta")).toContainText("-1,5 см");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  await page.reload();
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();
  await page.locator(".bw-measurements-fold summary").click();
  await expect(page.locator(".bw-measurement-tile")).toContainText("82,5 см");
  await expect(page.locator(".bw-measurement-delta")).toContainText("-1,5 см");
});
