import { beginSession, expect, test } from "./device";
import type { Workout } from "../../src/lib/types";

test("Амплитуда сохраняется в локальном журнале, системный возврат оставляет выбранный подход", async ({ page }) => {
  await beginSession(page);
  const open = page.getByRole("button", { name: /Подходы и мышцы:/ });
  await open.tap();
  const dialog = page.getByRole("dialog", { name: "Нагрузка по мышцам" });
  await dialog.getByText("Амплитуда по подходам", { exact: true }).tap();
  await dialog.getByRole("combobox").selectOption("lengthened_partial");
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("tyaga:back", { cancelable: true })))).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  await expect(page.getByText("Тренировка сохранена", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Сегодня", exact: true }).first()).toBeVisible();
  const saved = await page.evaluate(async () => (await (await fetch("/api/data")).json() as { workouts: Workout[] }).workouts);
  expect(saved).toHaveLength(1);
  const done = saved[0].exercises[0].sets.filter(s => s.done);
  expect(done).toHaveLength(1);
  expect(done[0]).toMatchObject({ weight: 60, reps: 10, execution: { rom: "lengthened_partial" } });
  const load = page.getByRole("region", { name: "Недавняя нагрузка на мышцы", exact: true });
  await load.locator("summary").tap();
  await expect(load.locator(".readiness-tile").filter({ hasText: "Грудь" })).toContainText(/в растяжении .+по записи/);
});
