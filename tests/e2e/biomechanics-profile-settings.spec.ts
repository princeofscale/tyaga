import { expect, test, type Page } from "@playwright/test";
import { round01Fixture } from "./fixtures/round01";

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Ещё", exact: true }).last().click();
  await page.getByRole("button", { name: /^Мои цели/ }).click();
  return page.getByRole("region", { name: "Антропометрия и длинные рычаги" });
}

test("shoulder measurement is saved explicitly and shows a flat-bench reference, not a safety claim", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fixture = await round01Fixture(page);
  const section = await openSettings(page);
  const toggle = section.getByRole("checkbox", { name: /^Учитывать длинные конечности/ });
  await toggle.check();

  const shoulder = section.getByRole("textbox", { name: /^Ширина плеч/ });
  const save = section.getByRole("button", { name: "Сохранить ширину плеч" });
  await expect(save).toBeDisabled();
  await shoulder.fill("40,5");
  await expect(section).not.toContainText("61 см");
  await shoulder.press("Enter");
  await expect(section.getByRole("status")).toHaveText("Ширина плеч сохранена.");
  await expect(section).toContainText(/горизонтальной скамье около 61 см/);
  await expect(section).toContainText(/не персональная норма и не гарантия безопасности/);

  await shoulder.fill("62");
  await save.click();
  await expect(shoulder).toHaveAttribute("aria-invalid", "true");
  await expect(section.getByRole("alert")).toBeVisible();
  await expect(section).toContainText(/По сохранённому замеру:.*61 см/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  await page.reload();
  await openSettings(page);
  await expect(shoulder).toHaveValue("40,5");
  await shoulder.clear();
  await save.click();
  await expect(section.getByRole("status")).toHaveText("Ширина плеч удалена.");
  await expect(section).not.toContainText("61 см");
  await page.reload();
  await openSettings(page);
  await expect(shoulder).toHaveValue("");
  expect(fixture.errors).toEqual([]);
});
