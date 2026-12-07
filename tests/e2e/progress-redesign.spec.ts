import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.use({ locale: "ru-RU", timezoneId: "Europe/Saratov", serviceWorkers: "block" });

test("Прогресс без ИИ-слопа: силовой тотал, симулятор цели и пульс недели работают на desktop и mobile (320px)", async ({ page }) => {
  const history = [
    doneWorkout("Ноги", "2026-11-02", [["squat", 120, 1, 1]]),
    doneWorkout("Жим", "2026-11-04", [["bench", 100, 1, 1]]),
    doneWorkout("Тяга", "2026-11-06", [["deadlift-bar", 160, 1, 1]]),
    doneWorkout("Плечи", "2026-11-09", [["ohp-bar", 65, 1, 1]]),
  ];
  await page.setViewportSize({ width: 1280, height: 900 });
  await round01Fixture(page, { workouts: history });
  await nav(page, "Прогресс").click();
  await expect(page.getByRole("heading", { name: "Прогресс", exact: true })).toBeVisible();

  // Нет ИИ-слоп фраз
  const bodyText = await page.locator("main").innerText();
  expect(bodyText).not.toContain("Твой тренировочный ритм");
  expect(bodyText).not.toContain("Сравнение с предыдущим периодом той же длины");
  expect(bodyText).not.toContain("Зал личных рекордов");

  // Силовой тотал: 120 + 100 + 160 = 380 кг, до вехи 400 кг ещё 20 кг
  const totalCard = page.getByRole("region", { name: "Силовой тотал" });
  await expect(totalCard).toContainText("380");
  await expect(totalCard).toContainText("Веха 400 кг");
  await expect(totalCard).toContainText("ещё 20 кг");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/overview-1280.png`, fullPage: true });
  }

  // Симулятор цели: добавляем +10 кг к приседу (4 клика +2,5 кг) → тотал 390 кг (+10 кг)
  await totalCard.getByRole("button", { name: "Прикинуть цель", exact: true }).click();
  const plusSquat = totalCard.getByRole("button", { name: "Присед плюс 2,5 кг", exact: true });
  for (let i = 0; i < 4; i++) await plusSquat.click();
  await expect(totalCard).toContainText("390");
  await expect(totalCard).toContainText("+10 кг");
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/simulator-1280.png`, fullPage: true });
  }

  // Возвращаемся в факт и переходим кликом по Жиму в «Силу»
  await totalCard.getByRole("button", { name: "Факт", exact: true }).click();
  await expect(totalCard).toContainText("380");
  await totalCard.getByRole("button", { name: "Динамика: Жим лёжа", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Сила", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("main")).not.toContainText("Прогрессу нужна точка отсчёта");

  // Проверяем вкладку «Мышцы»
  await page.getByRole("tab", { name: "Мышцы", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Баланс недели", exact: true })).toBeVisible();
  if (process.env.SHOTS) {
    await page.screenshot({ path: `${process.env.SHOTS}/muscles-1280.png`, fullPage: true });
  }

  // Проверяем 320px на «Обзор» — без переполнения, обрезки и мелких кнопок
  await page.getByRole("tab", { name: "Обзор", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  expect(await smallTargets(page)).toEqual([]);
  expect((await clipped(page, "main")).wide).toEqual([]);
  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOTS}/overview-390.png`, fullPage: true });
  }
});

test("Обзор отделяет записи от расчётного разбора", async ({ page }) => {
  await round01Fixture(page, { workouts: [doneWorkout("Жим", "2026-11-09", [["bench", 60, 5, 2]])] });
  await nav(page, "Прогресс").click();
  await expect(page.getByRole("heading", { name: "Сводка за период" })).toBeVisible();
  const analysis = page.getByText("Дополнительный анализ", { exact: true });
  const report = page.getByRole("region", { name: "Контроль усталости" });
  await expect(report).toBeHidden();
  await analysis.focus();
  await page.keyboard.press("Enter");
  await expect(report).toBeVisible();
});

test("Подходы по неделям можно прочитать без попадания в столбец", async ({ page }) => {
  await round01Fixture(page, { workouts: [doneWorkout("Жим", "2026-11-09", [["bench", 60, 5, 2]])] });
  await nav(page, "Прогресс").click();
  await page.getByRole("button", { name: "Год", exact: true }).click();
  const trend = page.getByRole("figure", { name: "Подходы по неделям" });
  const week = trend.getByLabel("Неделя на графике");
  await week.selectOption("2026-11-09");
  await expect(trend.getByRole("status")).toContainText("2 подхода");
  await week.selectOption("2026-11-02");
  await expect(trend.getByRole("status")).toContainText("Нет тренировок");
});

test("Динамика упражнения без внешнего веса показывает повторы, не вес и не 1ПМ", async ({ page }) => {
  const history = [
    doneWorkout("Первая запись", "2026-11-02", [["body-squat", 0, 5, 1]]),
    doneWorkout("Последняя запись", "2026-11-09", [["body-squat", 0, 8, 1]]),
  ];
  await round01Fixture(page, { workouts: history });
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Сила", exact: true }).click();
  const metrics = page.getByRole("region", { name: "Показатели силы" });
  await expect(metrics).toContainText("Изменение повторов");
  await expect(metrics).toContainText("+3 повт.");
  await expect(metrics).not.toContainText("1ПМ");
});

test("Без записей во вкладке Сила нет подставленного упражнения", async ({ page }) => {
  await round01Fixture(page);
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Сила", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Нет рабочих подходов" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Показатели силы" })).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть каталог" }).click();
  await expect(page.getByRole("heading", { name: "Упражнения", exact: true })).toBeVisible();
});

test("Ссылка с экрана Сегодня открывает разбор только для этого перехода", async ({ page }) => {
  await round01Fixture(page, { workouts: [doneWorkout("Жим", "2026-11-09", [["bench", 60, 5, 2]])] });
  await page.getByRole("button", { name: /Умный коуч/ }).click();
  await expect(page.getByRole("tab", { name: "Обзор", exact: true })).toHaveAttribute("aria-selected", "true");
  const report = page.getByRole("region", { name: "Контроль усталости" });
  await expect(report).toBeVisible();
  await page.getByText("Дополнительный анализ", { exact: true }).click();
  await expect(report).toBeHidden();
  await nav(page, "Сегодня").click();
  await nav(page, "Прогресс").click();
  await expect(page.getByRole("heading", { name: "Сводка за период" })).toBeVisible();
  await expect(report).toBeHidden();
});

test.describe("Часовой пояс журнала", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("Сегодняшняя по профилю запись доступна в выборе и на графике", async ({ page }) => {
    await round01Fixture(page, { workouts: [
      doneWorkout("Вчера", "2026-11-09", [["squat", 60, 5, 1]]),
      doneWorkout("Сегодня по профилю", "2026-11-10", [["bench", 55, 5, 1]]),
    ] });
    // В браузере ещё 9 ноября, в профиле (Europe/Saratov) уже 10-е.
    await page.clock.setFixedTime(new Date("2026-11-10T00:30:00Z"));
    await nav(page, "Прогресс").click();
    await page.getByRole("tab", { name: "Сила", exact: true }).click();
    await expect(page.getByRole("img", { name: /Динамика:.*жим/i })).toBeVisible();
    await expect(page.getByLabel("Выбрать запись")).toContainText("10 нояб. 2026");
  });
});
