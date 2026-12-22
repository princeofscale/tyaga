import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const bench = "Жим штанги лёжа";
const goal = (page: Page) => page.getByRole("region", { name: "Цель на серию" });
const overview = (page: Page) => page.getByRole("region", { name: "Цели на серии" });
const open = async (page: Page) => {
  await nav(page, "Прогресс").tap();
  await page.getByRole("tab", { name: "Сила", exact: true }).tap();
  await goal(page).getByRole("button", { name: "Задать цель" }).press("Enter");
};

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", locale: "ru-RU" });

test("Серия: зачёт по каждому подходу, график, фокус на недостающем подходе, период, обзор и удаление", async ({ page }) => {
  const a = doneWorkout("Первый жим", "2026-09-10", [["bench", 80, 8, 3]]);
  const b = doneWorkout("Второй жим", "2026-11-02", [["bench", 80, 8, 3]]);
  const c = doneWorkout("Свежий жим", "2026-11-09", [["bench", 80, 8, 3]]);
  b.exercises[0].sets[2].reps = 7;
  c.exercises[0].sets[0].reps = 10;
  c.exercises[0].sets[2].reps = 6;
  const fixture = await round01Fixture(page, { workouts: [c, a, b] });
  await open(page);
  const card = goal(page);
  await expect(card.getByLabel("Нагрузка, кг")).toHaveValue("80");
  await card.getByLabel("Повторы в каждом").fill("8");
  const save = card.getByRole("button", { name: "Сохранить цель" });
  await card.getByLabel("Подходы").fill("0");
  await save.tap();
  await expect(card.getByRole("alert")).toContainText("от 1 до 20");
  await card.getByLabel("Подходы").fill("3");
  expect(await smallTargets(page)).toEqual([]);
  const sent = page.waitForRequest(r => r.url().endsWith("/api/preferences") && r.method() === "PUT" && r.postDataJSON().preferences.seriesGoals?.length === 1);
  await save.press("Enter");
  await sent;
  await expect(card.getByRole("button", { name: "Изменить цель" })).toBeFocused();
  await expect(card).toContainText("В зачёт: 22 из 24 повт.");
  await expect(card.getByRole("listitem").last()).toContainText("Не хватает 2 повт.");
  await expect(card).toContainText("Первое выполнение за период: 10 сент. 2026");
  await card.locator("summary").tap();
  const select = page.getByLabel("Выбрать попытку");
  await expect(select.locator("option")).toHaveCount(3);
  await select.selectOption(b.id);
  await expect(card.locator(".progress-chart-readout")).toContainText("8 + 8 + 7");
  const source = card.getByRole("button", { name: "Открыть попытку в истории" });
  await source.press("Enter");
  const modal = page.getByRole("dialog", { name: b.name });
  const set = modal.getByRole("group", { name: `Исходный подход: ${bench}` });
  await expect(set).toBeFocused();
  await expect(set).toContainText("80 кг × 7");
  await modal.locator(".session-compare summary").tap();
  await expect(modal.locator(".session-series-goal")).toContainText("23 из 24");
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  await page.getByRole("group", { name: "Период динамики" }).getByText("4 нед.", { exact: true }).tap();
  await expect(select.locator("option")).toHaveCount(2);
  await expect(card).not.toContainText("Первое выполнение");
  await expect(card).toContainText("Лучшая попытка за период: 23");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await clipped(page, ".series-goal")).toEqual({ wide: [], overlaps: [] });
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.reload();
  await nav(page, "Прогресс").tap();
  await expect(overview(page)).toContainText("22 из 24");
  await expect(overview(page)).toContainText("Цель уже выполнялась");
  await overview(page).getByRole("button", { name: /Жим штанги/ }).tap();
  await card.getByRole("button", { name: "Изменить цель" }).tap();
  await card.getByLabel("Нагрузка, кг").fill("82,5");
  await save.tap();
  await expect(card).toContainText("82,5 кг · 3 × 8");
  await expect(card).toContainText("ещё нет подходов");
  await card.getByRole("button", { name: "Изменить цель" }).tap();
  await card.getByRole("button", { name: "Удалить цель" }).tap();
  await card.getByRole("button", { name: "Да, удалить цель" }).tap();
  await expect(card.getByRole("button", { name: "Задать цель" })).toBeVisible();
  await page.reload();
  await nav(page, "Прогресс").tap();
  await expect(page.getByRole("region", { name: "Сводка прогресса" })).toBeVisible();
  await expect(overview(page)).toHaveCount(0);
  expect(fixture.savedBodies).toHaveLength(0);
  expect(fixture.errors).toEqual([]);
});

test("Свой вес: цель без килограммов, отказ записи не выдаётся за успех", async ({ page }) => {
  const fixture = await round01Fixture(page, { workouts: [doneWorkout("Ноги", "2026-11-09", [["body-squat", 0, 10, 2]])] });
  await open(page);
  const card = goal(page);
  await expect(card.getByRole("textbox")).toHaveCount(2);
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("tyaga-series-goals-v1:")) throw new DOMException("full", "QuotaExceededError");
      save.call(this, key, value);
    };
  });
  await card.getByRole("button", { name: "Сохранить цель" }).tap();
  await expect(card.getByRole("alert")).toContainText("Не удалось сохранить");
  await card.getByRole("button", { name: "Отмена" }).tap();
  await expect(card.getByRole("button", { name: "Задать цель" })).toBeVisible();
  expect(fixture.errors).toEqual([]);
});
