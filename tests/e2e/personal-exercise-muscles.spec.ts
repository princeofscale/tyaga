import { expect, test } from "@playwright/test";
import { nav, round01Fixture } from "./fixtures/round01";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("группы мышц выбираются нажатием на подписи и сохраняются в каталоге", async ({ page }) => {
  const app = await round01Fixture(page);
  const openOwnCatalog = async () => {
    await nav(page, "Упражнения").tap();
    await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /Мои/ }).tap();
  };
  await openOwnCatalog();
  await page.getByRole("button", { name: "Создать упражнение", exact: true }).tap();

  const name = "Тяга в моём тренажёре";
  const dialog = page.getByRole("dialog", { name: "Своё упражнение", exact: true });
  const groups = dialog.getByRole("group", { name: "Группы мышц упражнения" });
  await dialog.getByLabel("Название упражнения", { exact: true }).fill(name);
  await expect(groups.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await groups.getByText("Грудь", { exact: true }).tap();
  await groups.getByText("Спина", { exact: true }).tap();
  await groups.getByText("Сгибатели рук", { exact: true }).tap();
  await groups.getByText("Грудь", { exact: true }).tap();
  await expect(groups.getByRole("checkbox", { name: "Спина", exact: true })).toBeChecked();
  await expect(groups.getByRole("checkbox", { name: "Сгибатели рук", exact: true })).toBeChecked();
  await expect(groups.getByRole("checkbox", { name: "Грудь", exact: true })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Сохранить упражнение", exact: true }).tap();
  await expect(dialog).toBeHidden();
  expect(app.customs.find((exercise) => exercise.name === name)?.custom?.declaredZones).toEqual(["back", "biceps"]);

  const filter = page.getByRole("group", { name: "Мышечная группа", exact: true });
  const card = page.getByRole("button", { name, exact: true });
  await filter.getByRole("button", { name: "Грудь", exact: true }).tap();
  await expect(card).toHaveCount(0);
  await filter.getByRole("button", { name: "Спина", exact: true }).tap();
  await expect(card).toBeVisible();

  await page.reload();
  await openOwnCatalog();
  await page.getByRole("button", { name: `Редактировать ${name}`, exact: true }).tap();
  const editor = page.getByRole("dialog", { name: "Редактировать своё упражнение", exact: true });
  await expect(editor.getByRole("checkbox", { name: "Спина", exact: true })).toBeChecked();
  await expect(editor.getByRole("checkbox", { name: "Сгибатели рук", exact: true })).toBeChecked();
  await expect(editor.getByRole("checkbox", { name: "Грудь", exact: true })).not.toBeChecked();
});

test("ручной выбор заменяет группы базового движения, не оставляя грудь в разметке", async ({ page }) => {
  const app = await round01Fixture(page);
  await nav(page, "Упражнения").tap();
  await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /Мои/ }).tap();
  await page.getByRole("button", { name: "Создать упражнение", exact: true }).tap();

  const dialog = page.getByRole("dialog", { name: "Своё упражнение", exact: true });
  const groups = dialog.getByRole("group", { name: "Группы мышц упражнения" });
  await dialog.getByLabel("Название упражнения", { exact: true }).fill("Тяга с упором грудью");
  await dialog.getByLabel("Базовое движение для карты мышц").tap();
  await dialog.getByRole("option", { name: "Жим штанги лёжа", exact: true }).tap();
  const chest = groups.getByRole("checkbox", { name: "Грудь", exact: true });
  await expect(chest).toBeChecked();
  await chest.press("Space");
  await groups.getByText("Трицепс", { exact: true }).tap();
  await groups.getByText("Спина", { exact: true }).tap();
  await dialog.getByRole("button", { name: "Сохранить упражнение", exact: true }).tap();
  await expect(dialog).toBeHidden();
  expect(app.customs[0]?.custom).toMatchObject({ declaredZones: ["back"] });
  expect(app.customs[0]?.custom?.basedOnExerciseId).toBeUndefined();
  expect(app.customs[0]?.primary).toEqual([]);
});
