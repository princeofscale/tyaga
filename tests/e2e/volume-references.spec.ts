import { expect, test } from "@playwright/test";
import { DEFAULT_SETTINGS, type Settings } from "../../src/lib/model";
import { validSettings } from "../../server/validation";
import { nav, round01Fixture } from "./fixtures/round01";

test("account volume references: validate, save, reopen and reset without touching direct goals", async ({ page }) => {
  const { errors } = await round01Fixture(page);
  let settings: Settings = { ...DEFAULT_SETTINGS, timeZone: "Europe/Saratov", revision: 0 };
  await page.route("**/api/settings", async (route) => {
    settings = { ...validSettings(route.request().postDataJSON()), revision: (settings.revision ?? 0) + 1 };
    await route.fulfill({ json: { settings } });
  });
  await page.route("**/api/data", (route) => route.fulfill({ json: { workouts: [], settings } }));

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const open = async () => {
    await nav(page, "Прогресс").click();
    await button("Настройки целей").click();
    await button("Настроить ориентиры объёма").click();
  };
  const save = button("Сохранить ориентиры");
  const goal = page.getByLabel("Недельная цель: Грудь", { exact: true });
  const mrv = page.getByLabel("MRV · верхний ориентир", { exact: true });
  const chooseBack = async () => {
    await page.getByLabel("Группа для настройки ориентиров объёма").click();
    await page.getByRole("option", { name: "Спина", exact: true }).click();
  };
  await open();
  await goal.fill("11");
  await mrv.fill("19"); // below the upper MAV line (20)
  await expect(page.getByRole("alert").filter({ hasText: "Грудь: соблюдай порядок" })).toBeVisible();
  await expect(save).toBeDisabled();
  await mrv.fill("");
  await expect(save).toBeDisabled();
  await mrv.fill("25.5");
  await expect(save).toBeEnabled();
  await chooseBack();
  await mrv.fill("27");
  await save.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(settings.volumeReferences?.chest?.mrv).toBe(25.5);
  expect(settings.volumeReferences?.back?.mrv).toBe(27);
  await page.reload();
  await open();
  await expect(goal).toHaveValue("11");
  await expect(mrv).toHaveValue("25.5");
  await button("Вернуть справочные для этой группы").click();
  await expect(mrv).toHaveValue("22");
  await button("Закрыть окно").click(); // discard the draft reset
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(settings.volumeReferences?.chest?.mrv).toBe(25.5);
  await open();
  await expect(mrv).toHaveValue("25.5");
  await button("Вернуть справочные для этой группы").click();
  await chooseBack();
  await expect(mrv).toHaveValue("27");
  await button("Вернуть справочные для всех групп").click();
  await expect(mrv).toHaveValue("25");
  await expect(goal).toHaveValue("11");
  await save.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(settings.volumeReferences).toBeUndefined();
  expect(settings.goals.chest).toBe(11);
  expect(errors).toEqual([]);
});
