import { expect, test, type Page } from "@playwright/test";
import { round01Fixture, startWith } from "./fixtures/round01";
import { BiomechanicsProfileStore } from "../../src/domain/BiomechanicsProfile";

test("Открытая тренировка: подсказка следует за вариантом тяги при выборе упражнения и смене режима", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await round01Fixture(page, { workoutView: "gym" });
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ longLevers: true })), BiomechanicsProfileStore.key(fixture.profile.id));
  const cable = "Тяга горизонтального блока";
  const dumbbell = "Тяга гантели одной рукой с опорой";
  await startWith(page, cable, dumbbell);
  const cue = page.locator(".lever-cue");
  await expect(cue).toContainText("без раскачивания");
  await page.getByRole("button", { name: "Упражнения", exact: true }).click();
  await page.getByRole("button", { name: dumbbell, exact: true }).click();
  await expect(cue).toContainText("свободной рукой");
  await page.getByRole("button", { name: "Весь список", exact: true }).click();
  await expect(cue).toHaveText([/без раскачивания/, /свободной рукой/]);
  expect(fixture.errors).toEqual([]);
});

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
