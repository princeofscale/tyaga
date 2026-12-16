import { expect, test } from "@playwright/test";
import { adaptiveDays, adaptiveRoutine } from "../../src/domain/AdaptiveTemplates";
import { ROW_GRIPS } from "../../src/domain/RegionalVolume";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

for (const width of [320, 390]) {
  test(`Региональный объём · источники, личные упражнения и смена периода · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion: width === 320 ? "reduce" : "no-preference" });
    const w = doneWorkout("Тяги", "2026-11-04", [["row-chest-supported", 55, 10, 3], ["bench", 30, 8, 2]]);
    const [row, custom] = w.exercises;
    row.execution = { grip: ROW_GRIPS.close };
    row.sets[0].warmup = true;
    row.sets[1].execution = { grip: ROW_GRIPS.wide };
    custom.exerciseId = "custom:example";
    custom.displayNameSnapshot = "Моя тяга в тренажёре";
    const routines = adaptiveDays("Balanced", true).flatMap(d => d ? [adaptiveRoutine("Balanced", d, true, "2026-11-09")] : []);
    const { errors } = await round01Fixture(page, { workouts: [w], routines });
    if (width === 320) await page.addStyleTag({ content: "html { font-size: 120% !important }" });
    await nav(page, "Прогресс").click();
    await page.locator(".progress-disclosure > summary").filter({ hasText: "Аудит гипертрофии" }).click();
    const card = page.getByRole("region", { name: "Аудит гипертрофии" });
    await expect(card.locator(".ha-volumes")).toHaveCount(1);
    await expect(card).toContainText("Учтено 2 из 4 рабочих подходов");
    await card.locator(".ha-omitted summary").click();
    await expect(card.getByText("Моя тяга в тренажёре")).toBeVisible();
    const lats = card.locator('[data-region="lats"]');
    await lats.locator("summary").press("Enter");
    await expect(lats.getByText(ROW_GRIPS.close)).toBeVisible();
    await expect(lats.getByText(ROW_GRIPS.wide)).toBeVisible();
    await expect(lats).toContainText("Прямые: 1 · Косвенные: 1");
    await expect(lats.locator(".ha-source")).toHaveCount(2);
    const fits = async () => {
      await expect.poll(() => card.evaluate(el => Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - window.innerWidth))).toBeLessThanOrEqual(1);
    };
    await fits();
    await card.getByRole("button", { name: "План", exact: true }).click();
    await expect(card.locator(".ha-volumes")).toHaveCount(1);
    await expect(card).toContainText("Учтено 89 из 89 рабочих подходов");
    await expect(card.locator(".ha-omitted")).toHaveCount(0);
    await card.getByRole("button", { name: "Все зоны (21)" }).click();
    await expect(card.locator(".ha-region")).toHaveCount(21);
    await expect(lats).toHaveJSProperty("open", false);
    await lats.locator("summary").click();
    await expect(lats.getByText(ROW_GRIPS.close)).toBeVisible();
    await expect(lats.getByText(ROW_GRIPS.wide)).toBeVisible();
    await card.locator(".ha-model summary").click();
    await expect(card.getByText("Покрытие 18 зон")).toBeVisible();
    await fits();
    await card.getByRole("button", { name: "7 дн." }).click();
    await expect(card.locator(".ha-volumes")).toHaveCount(1);
    await expect(card).toContainText("Учтено 2 из 4 рабочих подходов");
    await expect(card.locator(".ha-model")).toHaveJSProperty("open", false);
    expect(errors).toEqual([]);
  });
}
