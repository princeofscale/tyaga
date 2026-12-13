import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

async function openDetector(page: Page) {
  await nav(page, "Прогресс").click();
  await page.getByText("Пропорции силы и слабые звенья", { exact: true }).click();
  return page.getByRole("region", { name: "Детектор слабых звеньев и пропорции силы" });
}

test("детектор показывает исходные подходы, расчётный период и отклонение у границы без ложного округления", async ({ page }) => {
  await round01Fixture(page, { workouts: [
    doneWorkout("Недавние подходы", "2026-11-09", [["bench", 100, 1, 1], ["row", 79.96, 1, 1]]),
    doneWorkout("Старый рекорд вне окна", "2026-07-13", [["row", 400, 1, 1]]),
  ] });
  const detector = await openDetector(page);
  await expect(detector).toContainText("Последние 120 дней");
  await expect(detector.locator("time[datetime='2026-07-14']")).toBeVisible();
  await expect(detector).toContainText("Рассчитано 1 из 6 осей");
  await expect(detector).toContainText("Соотношение: < 0,80");
  await expect(detector).toContainText("Балл оси: 84/100");
  await expect(detector).toContainText("100 кг · Жим штанги лёжа");
  await expect(detector).toContainText("Тяга горизонтального блока");
  await expect(detector).not.toContainText("400 кг");
  await expect(detector).toContainText("предварительная оценка");
  await expect(detector.locator(".wl-radar-area")).toHaveCount(0);
  await expect(detector.getByRole("button", { name: /^Открыть исходный подход:/ })).toHaveCount(2);

  await detector.getByText("Как считается балл", { exact: true }).click();
  await expect(detector).toContainText("среднее только по осям с данными");
  await expect(detector.getByText(/не оценка здоровья/)).toBeVisible();
});

test("нет массы тела: тяга сверху остаётся без балла, а выбор оси доступен с клавиатуры на 320 px", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await round01Fixture(page, { workouts: [
    doneWorkout("Жим и подтягивания", "2026-11-09", [["bench", 100, 1, 1], ["pullup", 0, 8, 1]]),
  ] });
  const detector = await openDetector(page);
  const target = detector.getByRole("button", { name: /Тяга сверху \/ Жим лёжа: Нет данных/ });
  await target.focus();
  await page.keyboard.press("Enter");
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(detector).toContainText("не указана масса тела");
  await expect(detector).toContainText("Рассчитано 0 из 6 осей");
  await expect(detector).not.toContainText("78 кг");
  await expect(detector).not.toContainText("Балл оси");
  await expect(detector.locator(".wl-radar-area, .wl-radar-dot")).toHaveCount(0);
  expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  if (process.env.SHOTS) await detector.screenshot({ path: testInfo.outputPath("weak-link-mobile-320.png") });
});

test("десятичное округление 0,595 не показывает вход в диапазон от 0,60", async ({ page }) => {
  await round01Fixture(page, { workouts: [
    doneWorkout("Два жима", "2026-11-09", [["bench", 100, 1, 1], ["ohp-bar", 59.5, 1, 1]]),
  ] });
  const detector = await openDetector(page);
  await expect(detector).toContainText("Соотношение: < 0,60");
  await expect(detector).toContainText("Ориентир: 0,60–0,74");
  await expect(detector).toContainText("Балл оси: 83/100");
  await expect(detector.getByRole("button", { name: /Жим стоя \/ Жим лёжа: Ниже диапазона/ })).toHaveAttribute("aria-pressed", "true");
});

test("320 px: есть жим, нет тяги, клавиатура открывает именно исходную строку", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const workout = doneWorkout("Один жим", "2026-11-09", [["bench", 100, 1, 2]]);
  workout.exercises[0].sets[0].weight = 70;
  await round01Fixture(page, { workouts: [
    workout,
    doneWorkout("Тяга до начала окна", "2026-07-13", [["row", 200, 1, 1]]),
  ] });
  const detector = await openDetector(page);
  const pair = detector.getByRole("button", { name: /^Тяга к поясу \/ Жим лёжа: Нет данных/ });
  await expect(pair).toContainText("Есть: Жим лёжа.");
  await expect(pair).toContainText("Тяга в горизонте (нет записи за период)");
  const source = detector.getByRole("button", { name: /Открыть исходный подход: Жим штанги лёжа, Один жим/ });
  await expect(detector.getByRole("button", { name: /^Открыть .* подход:/ })).toHaveCount(1);
  expect((await source.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await source.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Один жим", exact: true });
  const focused = dialog.getByRole("group", { name: "Исходный подход: Жим штанги лёжа" });
  await expect(focused).toBeFocused();
  await expect(focused).toContainText("100 кг × 1");
  await expect(focused).not.toContainText("70 кг");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(source).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("390 px: пустой дневник перечисляет обе недостающие записи в каждой паре без мёртвых кнопок", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page, { workouts: [] });
  const detector = await openDetector(page);
  const gaps = detector.getByRole("button", { name: /Нет данных.*Нет сопоставимой записи/ });
  await expect(gaps).toHaveCount(6);
  for (const gap of await gaps.all()) expect((await gap.innerText()).match(/нет записи за период/g)).toHaveLength(2);
  await expect(detector.getByRole("button", { name: /^Открыть .* подход:/ })).toHaveCount(0);
  await expect(detector.getByRole("img", { name: /Радар/ })).toHaveCount(0);
  await expect(detector).toContainText("Рассчитано 0 из 6 осей");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("390 px: неверный вес и неотмеченный подход раскрываются раздельно, открывается только записанный подход", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const bad = doneWorkout("Неверная запись", "2026-11-09", [["row", -10, 5, 1]]);
  const unmarked = doneWorkout("Без отметки", "2026-11-09", [["ohp-bar", 65, 1, 1]]);
  unmarked.exercises[0].sets[0].done = false;
  await round01Fixture(page, { workouts: [
    bad, unmarked, doneWorkout("Жим есть", "2026-11-09", [["bench", 100, 1, 1]]),
  ] });
  const detector = await openDetector(page);
  const row = detector.getByRole("button", { name: /^Тяга к поясу \/ Жим лёжа: Нет данных/ });
  await expect(row).toContainText("в записи нет допустимого веса");
  await row.click();
  await detector.getByRole("button", { name: /Открыть исключённый подход: Тяга горизонтального блока, Неверная запись/ }).click();
  const dialog = page.getByRole("dialog", { name: "Неверная запись", exact: true });
  await expect(dialog.getByRole("group", { name: "Исходный подход: Тяга горизонтального блока" })).toBeFocused();
  await dialog.getByRole("button", { name: "Закрыть окно" }).click();
  await expect(dialog).toHaveCount(0);
  const ohp = detector.getByRole("button", { name: /^Жим стоя \/ Жим лёжа: Нет данных/ });
  await expect(ohp).toContainText("подходы не отмечены выполненными");
  await ohp.click();
  await expect(detector.getByRole("button", { name: /^Открыть исключённый подход:/ })).toHaveCount(0);
  await expect(detector.getByRole("button", { name: /Открыть исходный подход: Жим штанги лёжа, Жим есть/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
