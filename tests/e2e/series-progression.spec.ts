import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", locale: "ru-RU" });

async function setGoal(page: Page) {
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  const card = page.getByRole("region", { name: "Цель на серию" });
  await card.getByRole("button", { name: "Задать цель" }).tap();
  await card.getByLabel("Повторы в каждом").fill("8");
  await card.getByRole("button", { name: "Сохранить цель" }).tap();
  return { card, step: page.getByRole("region", { name: "Следующая тренировка" }) };
}

test("Двойная прогрессия: цель, шаг штанги, отмена и тот же старт из совета тренера после перезагрузки", async ({ page }) => {
  const workout = doneWorkout("Свежий жим", "2026-11-09", [["bench", 80, 8, 3]]);
  workout.exercises[0].sets.forEach(s => { s.rir = 2; });
  const fixture = await round01Fixture(page, { workouts: [workout] });
  const { card, step } = await setGoal(page);
  await expect(card).toContainText("Цель выполнена");
  await expect(step).toContainText("Двойная прогрессия · 80 кг · 3 × 8");
  await expect(step).toContainText("Начни с 82,5 кг · 3 × 6");
  await expect(step).toContainText("по 1,25 кг на сторону");
  await expect(step.getByRole("combobox")).toHaveCount(0);
  await step.locator("summary").press("Enter");
  await expect(step).toContainText("два выполнения подряд");
  for (const size of [100, 200]) {
    await page.evaluate(n => { document.documentElement.style.fontSize = `${n}%`; }, size);
    expect(await clipped(page, ".exercise-guidance")).toEqual({ wide: [], overlaps: [] });
    expect(await step.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect((await smallTargets(page)).filter(item => item.parent.includes("goal-change") || item.parent.includes("series-rule"))).toEqual([]);
  }
  const increase = step.getByRole("button", { name: "Поставить цель: 82,5 кг · 3 × 8" });
  await increase.press("Enter");
  await expect(card).toContainText("82,5 кг · 3 × 8");
  await expect(card).toContainText("ещё нет подходов");
  await expect(step).toContainText("Начни с 82,5 кг · 3 × 6");
  const undo = step.getByRole("button", { name: "Вернуть прежнюю цель: 80 кг · 3 × 8" });
  await expect(undo).toBeFocused();
  await undo.tap();
  await expect(card).toContainText("Цель выполнена");
  const sent = page.waitForRequest(r => r.url().endsWith("/api/preferences") && r.method() === "PUT" && r.postDataJSON().preferences.seriesGoals?.[0]?.load === 82.5);
  await increase.tap();
  await sent;
  await page.reload();
  await nav(page, "Прогресс").tap();
  await expect(page.getByRole("region", { name: "Цели на серии" })).toContainText("82,5 кг · 3 × 8");
  await page.locator("summary").filter({ hasText: "Дополнительный анализ" }).tap();
  const actions = page.getByRole("region", { name: "Главные действия" });
  await expect(actions).toContainText("82,5 кг · 3 × 6");
  await actions.getByRole("button", { name: "Открыть цель и график" }).press("Enter");
  await expect(page.getByRole("tabpanel", { name: "Сила" })).toBeFocused();
  await expect(step).toContainText("Начни с 82,5 кг · 3 × 6");
  await expect(step.getByRole("button")).toHaveCount(0);
  expect(fixture.savedBodies).toEqual([]);
  expect(fixture.deleted).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("В серии не хватает двух повторов: один дополнительный в третьем, без изменения веса", async ({ page }) => {
  const workout = doneWorkout("Свежий жим", "2026-11-09", [["bench", 80, 8, 3]]);
  workout.exercises[0].sets[0].reps = 10;
  Object.assign(workout.exercises[0].sets[2], { reps: 6, rir: 2 });
  const fixture = await round01Fixture(page, { workouts: [workout] });
  const { card, step } = await setGoal(page);
  await expect(card).toContainText("22 из 24");
  await expect(step).toContainText("подход №3 на этой отметке: 6 → 7 повт.");
  await expect(step.getByRole("button")).toHaveCount(0);
  await expect(step).not.toContainText("82,5");
  expect(fixture.errors).toEqual([]);
});

test("Два дня с запасом 1 и малые блины: точные 81,25 кг; сбой записи не выдаётся за успех", async ({ page }) => {
  const workouts = ["2026-11-02", "2026-11-09"].map(date => doneWorkout(date, date, [["bench", 80, 8, 3]]));
  const fixture = await round01Fixture(page, { workouts });
  const { card, step } = await setGoal(page);
  await page.evaluate(() => {
    localStorage.setItem("tyaga-gym-inventory-v1:round01-user", JSON.stringify({ barWeightKg: 20, minPlateKg: 0.625 }));
    window.dispatchEvent(new CustomEvent("tyaga:gym-inventory-change"));
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("tyaga-series-goals-v1:")) throw new DOMException("full", "QuotaExceededError");
      save.call(this, key, value);
    };
  });
  await expect(step).toContainText("Начни с 81,25 кг · 3 × 6");
  await expect(step).toContainText("по 0,625 кг на сторону");
  await step.getByRole("button", { name: /Поставить цель/ }).tap();
  await expect(step.getByRole("alert")).toContainText("Не удалось изменить цель");
  await expect(card).toContainText("80 кг · 3 × 8");
  await expect(step).not.toContainText("Цель обновлена");
  expect(fixture.errors).toEqual([]);
});
