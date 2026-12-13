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
  await expect(totalCard).toBeInViewport({ ratio: 0.9 });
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
  await expect(page.getByRole("heading", { name: "Объём по мышцам", exact: true })).toBeVisible();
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

test("DOTS берёт вес перед рекордом из загруженного журнала, а не более поздний вес", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const app = await round01Fixture(page, { holdWeights: true, workouts: [
    doneWorkout("Присед", "2026-11-02", [["squat", 180, 1, 1]]),
    doneWorkout("Жим", "2026-11-04", [["bench", 120, 1, 1]]),
    doneWorkout("Тяга", "2026-11-06", [["deadlift-bar", 200, 1, 1]]),
    doneWorkout("Повтор", "2026-11-10", [["bench", 120, 1, 1]]),
  ] });
  for (const [date, weightKg] of [["2026-11-05", 83], ["2026-11-09", 95]] as const) {
    const key = `weight:${date}`;
    app.weights.documents.set(key, { key, revision: 1, mutationId: key, updatedAt: `${date}T08:00:00Z`,
      value: { id: key, date, weightKg, createdAt: Date.parse(date), note: "" } });
  }
  await nav(page, "Прогресс").click();
  const title = "Тренировочный DOTS и прогноз целей";
  await page.getByText(title, { exact: true }).click();
  const report = page.getByRole("region", { name: title });
  await expect(report.locator(".sf-dots-score")).toHaveCount(0);
  app.releaseWeights();
  await expect(report.locator(".sf-dots-score")).toHaveText("337,5 DOTS");
  await expect(report).toContainText(/Вес из журнала: 83(,0)? кг · 5 ноя/);
  await expect(report).not.toContainText(/КМС|разряд|\+4%|314,9 DOTS/);
  await report.getByText("Какие записи входят в оценку").click();
  await expect(report).toContainText(/Жим лёжа: 120 кг · 4 ноя/);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  expect(app.errors).toEqual([]);
});

test("Жим: анатомическая роль не закрывает цель трицепса, фильтр показывает пропуски RIR на 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const bench = doneWorkout("Жим", "2026-11-09", [["bench", 60, 10, 3]]);
  bench.exercises[0].sets[2].rir = null;
  const app = await round01Fixture(page, { workouts: [bench] });
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Мышцы", exact: true }).click();
  await expect(page.getByRole("region", { name: "Объём по мышцам" })).toContainText("09.11–15.11");
  const triceps = page.locator(".mv-row-card").filter({ hasText: "Трицепс" });
  await expect(triceps).toContainText(/1,5 экв\. подх\. · прямых 0 .*косвенных 3/);
  await triceps.getByRole("button").click();
  await expect(triceps.locator(".mv-anatomy-list")).toContainText("Основная роль: 3");
  await page.getByLabel("Только RIR ≤ 3").check();
  await expect(page.getByText(/Без RIR исключено: 1\./)).toBeVisible();
  await expect(triceps).toContainText(/1 экв\. подх\. · прямых 0 .*косвенных 2/);
  await expect(triceps.locator(".mv-anatomy-list")).toContainText("Основная роль: 2");
  const compare = page.getByRole("button", { name: "Сравнить последние 7 дней с предыдущими 21" });
  expect(await compare.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  expect((await clipped(page, ".mv-list")).wide).toEqual([]);
  expect(app.errors).toEqual([]);
});

test("Один жим не подменяет сумму трёх движений", async ({ page }) => {
  await round01Fixture(page, { workouts: [doneWorkout("Жим", "2026-11-09", [["bench", 100, 1, 1]])] });
  await nav(page, "Прогресс").click();
  await expect(page.locator(".total-number")).toHaveText("—");
  await page.getByText("Тренировочный DOTS и прогноз целей", { exact: true }).click();
  await expect(page.locator(".sf-dots-empty")).toContainText("1 из 3 движений. Для индекса нужны: присед, становая тяга");
  await expect(page.locator(".sf-dots-score")).toHaveCount(0);
});

test("Обзор отделяет записи от расчётного разбора", async ({ page }) => {
  await round01Fixture(page, { workouts: [doneWorkout("Жим", "2026-11-09", [["bench", 60, 5, 2]])] });
  await nav(page, "Прогресс").click();
  await expect(page.getByRole("heading", { name: "Сводка за период" })).toBeVisible();
  const analysis = page.getByText("Дополнительный анализ", { exact: true });
  const report = page.getByRole("region", { name: "Нагрузка по журналу" });
  await expect(report).toBeHidden();
  await analysis.focus();
  await page.keyboard.press("Enter");
  await expect(report).toBeVisible();
});

test("Обзор: охват RIR, объём мышц и крупный шрифт при смене периода", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const bench = doneWorkout("Жим", "2026-11-09", [["bench", 60, 10, 3]]);
  const sets = bench.exercises[0].sets;
  sets[0].rir = 0;
  sets[1].rir = 2;
  sets[2].rir = null;
  const earlier = doneWorkout("Прошлый жим", "2026-10-13", [["bench", 50, 10, 1]]);
  earlier.exercises[0].sets[0].rir = 4;
  const app = await round01Fixture(page, { workouts: [bench, earlier] });
  await nav(page, "Прогресс").click();
  const summary = page.getByRole("region", { name: "Сводка прогресса" });
  const facts = summary.locator(".progress-metrics");
  const rir = facts.getByText("RIR указан", { exact: true }).locator("..");
  await expect(rir).toContainText("2 из 3");
  await expect(rir).toContainText("Средний RIR: 1");
  await expect(facts).not.toContainText("1ПМ");
  await expect(summary.locator(".overview-strength-change")).toContainText("+20%");
  await summary.getByText("Объём по мышцам за период", { exact: true }).click();
  const triceps = summary.getByText("Трицепс", { exact: true }).locator("..");
  await expect(triceps).toContainText("1,5 экв. подх.");
  await expect(triceps).toContainText("Прямых: 0 · косвенных: 3");
  await summary.getByRole("button", { name: "8 нед.", exact: true }).click();
  await expect(rir).toContainText("3 из 4");
  await expect(rir).toContainText("Средний RIR: 2");
  await expect(triceps).toContainText("2 экв. подх.");
  await summary.getByText("Сравнить с прошлым периодом").click();
  await expect(summary.getByRole("table", { name: "Сравнение периодов" })).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await summary.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect((await clipped(page, ".progress-overview")).wide).toEqual([]);
  }
  await summary.getByRole("button", { name: "Всё", exact: true }).click();
  await expect(summary.locator(".overview-strength-change")).toHaveCount(0);
  await expect(rir).toContainText("3 из 4");
  expect(app.errors).toEqual([]);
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
  const report = page.getByRole("region", { name: "Нагрузка по журналу" });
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
    await expect(page.locator(".journal-zone-note")).toContainText(/Саратов.*Лос-Анджелес/);
    await nav(page, "Прогресс").click();
    await page.getByRole("tab", { name: "Сила", exact: true }).click();
    await expect(page.getByRole("img", { name: /Динамика:.*жим/i })).toBeVisible();
    await expect(page.getByLabel("Выбрать запись")).toContainText("10 нояб. 2026");
  });
});

for (const width of [360, 390]) {
  test(`Прогресс на ${width}px: все разделы и начало графика видны до прокрутки`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const history = [
      doneWorkout("Присед", "2026-11-02", [["squat", 120, 1, 1]]),
      doneWorkout("Жим", "2026-11-09", [["bench", 100, 1, 1]]),
    ];
    await round01Fixture(page, { workouts: history });
    await nav(page, "Прогресс").click();
    const tabs = page.getByRole("tablist", { name: "Раздел прогресса" });
    const overview = tabs.getByRole("tab", { name: "Обзор" });
    await expect(tabs.getByRole("tab")).toHaveCount(5);
    for (const tab of await tabs.getByRole("tab").all()) {
      await expect(tab).toBeInViewport({ ratio: 1 });
      const target = await tab.boundingBox();
      expect(target!.width).toBeGreaterThanOrEqual(44);
      expect(target!.height).toBeGreaterThanOrEqual(44);
    }
    const graph = page.locator(".weekly-trend-bars");
    const [bar, navigation] = await Promise.all([graph.boundingBox(), page.getByRole("navigation", { name: "Основная навигация" }).boundingBox()]);
    expect(navigation!.y - bar!.y, "видимый участок графика над навигацией").toBeGreaterThanOrEqual(24);
    await expect(page.getByRole("tabpanel", { name: "Обзор" })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);

    await overview.focus();
    await page.keyboard.press("End");
    await expect(tabs.getByRole("tab", { name: "Вес тела" })).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Вес тела" })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    const zones = page.getByRole("tab", { name: "Нагрузка по зонам" });
    await zones.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Карта мышц" })).toBeFocused();
    await expect(page.getByRole("tabpanel", { name: "Карта мышц" })).toBeVisible();
  });
}

test("Силовой тотал открывает динамику выбранного упражнения и переводит фокус к графику", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await round01Fixture(page, { workouts: [
    doneWorkout("Старый жим", "2026-11-02", [["bench", 90, 1, 1]]),
    doneWorkout("Новый жим", "2026-11-09", [["bench", 100, 1, 1]]),
    doneWorkout("Последняя тяга", "2026-11-10", [["deadlift-bar", 160, 1, 1]]),
  ] });
  await nav(page, "Прогресс").click();
  await page.getByRole("button", { name: "Динамика: Жим лёжа", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Сила" });
  await expect(panel).toBeFocused();
  await expect(panel.getByRole("heading", { name: "Динамика упражнения" })).toBeInViewport({ ratio: 1 });
  await expect(panel.getByRole("img", { name: /Динамика:.*жим/i })).toBeVisible();
});
