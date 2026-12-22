import { expect, test } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

const todayName = "Недавняя нагрузка на мышцы";
const coachGroups = "Недавняя нагрузка по мышцам";

test("empty journal shows no local load, not a percent or permission to train", async ({ page }) => {
  const fixture = await round01Fixture(page);
  const today = page.getByRole("region", { name: todayName, exact: true });
  await expect(today).toContainText(/нет данных/i);
  await today.locator("summary").click();
  await expect(today.locator(".readiness-tile").filter({ hasText: "Нет данных" })).toHaveCount(12);
  await expect(today).not.toContainText(/\d\s*%|можно тренирова/i);
  await expect(page.getByRole("button", { name: /Текущая неделя \(Пн–Вс\): 09\.11–15\.11/ })).toBeVisible();

  await nav(page, "Прогресс").click();
  await page.getByText("Дополнительный анализ", { exact: true }).click();
  const recorded = page.getByRole("region", { name: "Нагрузка по журналу", exact: true });
  await expect(recorded).toContainText("Нет данных");
  const groups = page.getByRole("region", { name: coachGroups, exact: true });
  await expect(groups.locator(".coach-readiness-chip").filter({ hasText: "Нет данных" })).toHaveCount(12);
  await expect(groups).not.toContainText(/\d\s*%|можно тренирова/i);
  expect(fixture.errors).toEqual([]);
});

test("ordinary bench: Today and coach show the same chest and triceps indices and the time of the entry", async ({ page }) => {
  const bench = doneWorkout("Жим", "2026-11-10", [["bench", 80, 8, 3]]);
  bench.createdAt = "2026-11-10T12:00:00Z";
  bench.exercises[0].sets.forEach((s) => { s.rir = 2; });
  const fixture = await round01Fixture(page, { workouts: [bench] });
  const today = page.getByRole("region", { name: todayName, exact: true });
  await today.locator("summary").click();
  const chest = today.locator(".readiness-tile").filter({ hasText: "Грудь" });
  await expect(chest).toContainText("19,5 усл. ед.");
  await expect(chest).toContainText("прямые: 3");
  await expect(chest).toContainText("Из индекса: в растяжении 19,5 усл. ед. (по каталогу)");
  await expect(today.locator(".readiness-tile").filter({ hasText: "Трицепс" })).not.toContainText("в растяжении");
  await expect(chest).toContainText("менее часа назад");
  await expect(today.locator(".readiness-tile").filter({ hasText: "Трицепс" })).toContainText("8,8 усл. ед.");
  await nav(page, "Прогресс").click();
  await page.getByText("Дополнительный анализ", { exact: true }).click();
  const recorded = page.getByRole("region", { name: "Нагрузка по журналу", exact: true });
  await expect(recorded).toContainText(/не измерение/i);
  const groups = page.getByRole("region", { name: coachGroups, exact: true });
  await expect(groups.locator(".coach-readiness-chip").filter({ hasText: "Грудь" })).toContainText("19,5 усл. ед.");
  await expect(groups.locator(".coach-readiness-chip").filter({ hasText: "Трицепс" })).toContainText("косвенные: 3");
  await expect(groups.locator(".coach-readiness-chip").filter({ hasText: "Икры" })).toContainText("Нет данных");
  expect(fixture.errors).toEqual([]);
});

test("RDL without time or RIR separates stabilization, unknown effort and date precision", async ({ page }) => {
  const rdl = doneWorkout("Румынская тяга", "2026-11-09", [["rdl", 100, 8, 3]]);
  delete rdl.createdAt;
  rdl.exercises[0].sets.forEach((s) => { s.rir = null; });
  const fixture = await round01Fixture(page, { workouts: [rdl] });
  const today = page.getByRole("region", { name: todayName, exact: true });
  await today.locator("summary").click();
  const low = today.locator(".readiness-tile").filter({ hasText: "Поясница" });
  await expect(low).toContainText("стабилизация: 3");
  await expect(low).toContainText("только дата");
  await expect(low).not.toContainText(/Нет данных|усл\. ед\.|ч назад/);
  await expect(today.locator(".readiness-tile").filter({ hasText: "Задняя поверхность бедра" })).toContainText("Без RIR: 3 подх. · множитель 1");
  expect(fixture.errors).toEqual([]);
});
