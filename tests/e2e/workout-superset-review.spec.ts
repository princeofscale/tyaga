import { expect, test } from "@playwright/test";
import { mark, NOW, round01Fixture, startWith } from "./fixtures/round01";

const A = "Жим штанги лёжа";
const B = "Приседания со штангой";

test("рабочие подходы в суперсете чередуются, таймер и фокус следуют тому же переходу", async ({ page }) => {
  const fixture = await round01Fixture(page);
  await startWith(page, A, B);
  await page.getByRole("button", { name: `Суперсет: ${B}`, exact: true }).click();
  await page.getByRole("button", { name: "Режим «В зале»", exact: true }).click();
  const next = page.locator(".gym-next-set");
  const rest = page.getByRole("region", { name: "Таймер отдыха" });
  const readRest = () => page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem("tyaga-draft-account:round01-user") ?? "null");
    return { until: draft?.restUntil, exercise: draft?.restFocus?.exerciseId };
  });
  await expect(next).toContainText(B);
  await mark(page, 1, A);
  await expect(page.getByRole("button", { name: `Отметить выполненным: ${B}, подход 1`, exact: true })).toBeVisible();
  await expect.poll(readRest).toEqual({ until: NOW.getTime() + 15000, exercise: "squat" });
  await expect(rest).toContainText("00:15");
  await expect(next).toContainText(A);
  await mark(page, 1, B);
  await expect(page.getByRole("button", { name: `Отметить выполненным: ${A}, подход 2`, exact: true })).toBeVisible();
  await expect.poll(async () => (await readRest()).exercise).toBe("bench");
  expect((await readRest()).until).toBeGreaterThan(NOW.getTime() + 15000);
  // В режиме зала только прямой ввод в A2 попадает в диалог (не автоматически заполненный A3).
  const reps = page.getByLabel(`${A}, подход 2, повторы`, { exact: true });
  const originalReps = await reps.inputValue();
  await reps.fill("11");
  const finish = page.getByRole("button", { name: "Завершить тренировку", exact: true });
  await finish.click();
  const review = page.getByRole("dialog", { name: "Есть неотмеченные подходы" });
  await expect(review.getByRole("listitem")).toHaveCount(1);
  await expect(review).toContainText(`${A} · подход 2:`);
  await review.getByRole("button", { name: "Вернуться к подходам" }).click();
  expect(fixture.savedBodies).toHaveLength(0);
  await reps.fill(originalReps);
  // Числа разнесло в соседние строки, но вручную редактировались лишь две уже отмеченные.
  await finish.click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(1);
});
