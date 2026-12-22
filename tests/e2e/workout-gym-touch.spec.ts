import { expect, test, type Locator, type Page } from "@playwright/test";
import { doneWorkout, round01Fixture, startWith } from "./fixtures/round01";

const bench = "Жим штанги лёжа";
const past = () => doneWorkout("Верх", "2026-11-07", [["bench", 62.5, 8, 3]]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const mark = (page: Page, n: number) => button(page, `Отметить выполненным: ${bench}, подход ${n}`);
const weight = (page: Page, n: number) => page.getByLabel(`${bench}, подход ${n}, вес`, { exact: true });

test.use({ viewport: { width: 360, height: 720 }, isMobile: true, hasTouch: true });

// Unlike locator.tap(), raw screen coordinates cannot auto-scroll a covered button into view.
async function hitTarget(target: Locator) {
  await expect.poll(() => target.evaluate(node => {
    const r = node.getBoundingClientRect();
    const points = [0.2, 0.5, 0.8];
    if (r.width < 48 || r.height < 48 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) {
      return `${node.className}: ${JSON.stringify(r)}`;
    }
    for (const x of points) for (const y of points) {
      const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
      if (!node.contains(hit)) return `Касание перехвачено: ${hit?.className ?? "вне окна"}`;
    }
    return "";
  })).toBe("");
}

async function tapRecord(page: Page, n: number) {
  const target = mark(page, n);
  await hitTarget(target);
  const bounds = (await target.boundingBox())!;
  expect(bounds.y + bounds.height / 2).toBeGreaterThan(page.viewportSize()!.height * 0.6);
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(button(page, `Рабочий ${n} из 3, выполнен`)).toHaveAttribute("data-done", "true");
  await expect(weight(page, n + 1)).toHaveCount(1);
}

for (const [width, height] of [[320, 640], [360, 720], [390, 844]]) {
  test(`${width}×${height}: касания записи, таймера и отмены после первого подхода`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const fixture = await round01Fixture(page, { workoutView: "device", workouts: [past()] });
    await startWith(page, bench);
    await tapRecord(page, 1);
    const prompt = button(page, "Включить уведомление на телефон");
    const dismiss = button(page, "Скрыть предложение уведомлений до конца тренировки");
    const plus = button(page, "Плюс 15 секунд");
    await hitTarget(prompt);
    await hitTarget(dismiss);
    await hitTarget(plus);
    await hitTarget(mark(page, 2));
    await plus.tap();
    await expect(page.locator(".rest-digits")).toHaveText("02:15");
    await dismiss.tap();
    await expect(prompt).toHaveCount(0);
    await button(page, "Удалить выбранный подход").tap();
    const undo = button(page, "Отменить удаление");
    for (const scale of [100, 150, 200]) {
      await page.evaluate(percent => { document.documentElement.style.fontSize = `${percent}%`; }, scale);
      await hitTarget(undo);
      await hitTarget(plus);
      await hitTarget(mark(page, 2));
    }
    await undo.tap();
    await expect(button(page, "Рабочий 3 из 3")).toBeVisible();
    await button(page, "Рабочий 2 из 3").tap();
    await tapRecord(page, 2);
    await expect(prompt).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Таймер отдыха" })).toBeVisible();
    expect(fixture.errors).toEqual([]);
  });
}

test("Тяжёлые подтягивания: открытый расчёт не меняет таймер, а пауза сохраняется с исходной подсказкой", async ({ page }) => {
  const name = "Подтягивания с дополнительным весом";
  const fixture = await round01Fixture(page, { workoutView: "gym", workouts: [doneWorkout("Тяга", "2026-11-07", [["pullup-weighted", 40, 4, 3]])] });
  await startWith(page, name);
  await page.getByLabel(`${name}, подход 1, RIR`, { exact: true }).fill("0");
  await button(page, `Отметить выполненным: ${name}, подход 1`).tap();
  const rest = page.getByRole("region", { name: "Таймер отдыха" });
  const toggle = rest.locator("summary");
  const reason = rest.locator(".rest-advice p");
  await expect(toggle).toContainText("Многосуставное · 3:00");
  await expect(rest.locator(".rest-digits")).toHaveText("03:00");
  await expect(reason).toBeHidden();
  await toggle.tap();
  await expect(reason).toContainText("+30 с — 4 повт.");
  await expect(reason).toContainText("+30 с — до отказа (RIR 0)");
  await button(page, "Приостановить таймер").tap();
  await button(page, "Плюс 15 секунд").tap();
  await expect(rest.locator(".rest-digits")).toHaveText("03:15");
  await button(page, "Весь список").tap();
  await expect(toggle).toContainText("Многосуставное · 3:00");
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await expect(rest.locator(".rest-digits")).toHaveText("03:15");
  await toggle.press("Enter");
  await expect(reason).toBeVisible();
  await expect(reason).toContainText("RIR 0");
  await button(page, "Пропустить отдых").tap();
  await expect(rest).toBeHidden();
  expect(fixture.errors).toEqual([]);
});

test("Свой шаг веса действует и над клавиатурой, скрытые кнопки не удаляют поля и выбор сохраняется", async ({ page }) => {
  const fixture = await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await page.getByText("Настроить быстрые действия", { exact: true }).tap();
  await button(page, "Шаг веса").tap();
  await page.getByRole("option", { name: "1,25 кг", exact: true }).tap();
  await page.getByRole("checkbox", { name: "Кнопки RIR" }).uncheck();
  await expect(page.locator(".gym-thumb-rir-btn")).toHaveCount(0);
  await expect(page.getByLabel(`${bench}, подход 1, RIR`, { exact: true })).toHaveValue("");
  await button(page, "+1,25").tap();
  await expect(weight(page, 1)).toHaveValue("63.75");
  await weight(page, 1).tap();
  await button(page, "Увеличить на 1,25").tap();
  await expect(weight(page, 1)).toHaveValue("65");
  await page.getByRole("group", { name: "Ввод подхода" }).getByRole("button", { name: "Записать подход" }).tap();
  await expect(weight(page, 2)).toHaveCount(1);
  await hitTarget(mark(page, 2));
  await button(page, "Скрыть предложение уведомлений до конца тренировки").tap();
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await expect(page.getByRole("region", { name: "Таймер отдыха" })).toBeVisible();
  await expect(button(page, "Включить уведомление на телефон")).toHaveCount(0);
  await expect(button(page, "+1,25")).toBeVisible();
  await expect(page.locator(".gym-thumb-rir-btn")).toHaveCount(0);
  await expect(weight(page, 2)).toHaveValue("65");
  expect(fixture.errors).toEqual([]);
});
