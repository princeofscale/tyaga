import { test, expect } from "@playwright/test";
import { round01Fixture } from "./fixtures/round01";

test("nutrition supports Lite and Pro on desktop and narrow mobile screens", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: [] });

  await page
    .getByRole("navigation", { name: "Основная навигация" })
    .getByRole("button", { name: "Прогресс", exact: true })
    .click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();

  const panel = page.locator(".nut-shell");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".nut-mode-badge")).toContainText("Оценка по весу");
  await expect(panel).toContainText("Нижний предел безопасности");

  // Record a weigh-in so trend & Pro calibration have a baseline
  await page.getByLabel("Вес, кг").fill("82.0");
  await page.getByRole("button", { name: /Сохранить замер|Обновить замер/ }).click();

  // Select lean_bulk phase via choice card & test DUP v2 carb-cycling tabs
  await panel.getByText("Сухой набор").click();
  await panel.getByRole("tab", { name: /Отдых/ }).click();
  await expect(panel.locator(".nut-macro-tag")).toContainText("Отдых");
  await panel.getByRole("tab", { name: /Ноги/ }).click();
  await expect(panel.locator(".nut-macro-tag")).toContainText("Ноги");

  // Log calories to activate Pro mode
  await panel.locator('input[name="caloriesKcal"]').fill("3250");
  await panel.locator('input[name="proteinG"]').fill("155");
  await panel.getByRole("button", { name: "Сохранить день" }).click();

  await expect(panel.locator(".nut-mode-badge")).toContainText("Точный расчёт");
  await expect(panel).toContainText("1 дн. в базе");

  // Desktop 1280px overflow check & screenshot
  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(desktopOverflow).toBeLessThanOrEqual(1);
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: testInfo.outputPath("nutrition-desktop-1280.png") });

  // Mobile 390px overflow check & screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(mobileOverflow).toBeLessThanOrEqual(1);
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: testInfo.outputPath("nutrition-mobile-390.png") });

  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(panel.locator(".nut-kpi")).toHaveCount(4);
  await expect(panel.locator(".nut-log-form")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Сохранить снимок расчёта" })).toBeVisible();
  for (const selector of [".nut-kpi", ".nut-log-form", ".nut-checkin-bar"]) {
    const overflow = await panel.locator(selector).evaluateAll((elements) =>
      Math.max(...elements.map((element) => element.scrollWidth - element.clientWidth)),
    );
    expect(overflow, `Переполнение ${selector} на 320px при 200%`).toBeLessThanOrEqual(1);
  }
});
