import { expect, test } from "@playwright/test";
import { nav, round01Fixture } from "./fixtures/round01";

test("Назад закрывает верхний слой редактора, а не теряет черновик программы", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page);
  await nav(page, "Программы").click();
  await page.getByRole("button", { name: "Создать программу", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Новая программа", exact: true });
  const name = editor.getByLabel("Название программы");
  const prompt = page.getByRole("dialog", { name: "Сохранить программу?", exact: true });
  await name.fill("Мой новый план");

  await editor.getByRole("button", { name: "Добавить упражнение в программу", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Упражнения для программы", exact: true });
  await expect(picker).toBeVisible();
  await page.goBack();
  await expect(picker).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expect(name).toHaveValue("Мой новый план");

  await page.goBack();
  await expect(prompt).toBeVisible();
  await page.goBack();
  await expect(prompt).toHaveCount(0);
  await expect(name).toHaveValue("Мой новый план");

  await page.goBack();
  await prompt.getByRole("button", { name: "Не сохранять", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Программы", exact: true })).toBeVisible();
});
