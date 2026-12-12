import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, round01Fixture, startWith } from "./fixtures/round01";

const bench = "Жим штанги лёжа";
const past = () => doneWorkout("Верх", "2026-11-07", [["bench", 62.5, 8, 3]]);
const field = (page: Page, n: number, name: string) => page.getByLabel(`${bench}, подход ${n}, ${name}`, { exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const mark = (page: Page, n: number) => button(page, `Отметить выполненным: ${bench}, подход ${n}`);
const rest = (page: Page) => page.getByRole("region", { name: "Таймер отдыха" });

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test("Первый вход с телефона: один подход, вес и повторы уже в полях, RIR не подставлен; список запоминается", async ({ page }) => {
  const fixture = await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await expect(page.locator(".gym-set-fields")).toHaveCount(1);
  await expect(field(page, 1, "вес")).toHaveValue("62.5");
  await expect(field(page, 1, "повторы")).toHaveValue("8");
  await expect(field(page, 1, "RIR")).toHaveValue("");
  await expect(page.locator(".gym-set-context")).toContainText("В прошлый раз: RIR 1");
  await mark(page, 1).tap();
  await expect(field(page, 2, "RIR")).toHaveValue("");
  await expect(rest(page)).toBeVisible();
  await page.locator(".gym-thumb-rir-btn").filter({ hasText: /^0$/ }).tap();
  await button(page, "Подставить прошлый результат: 62,5 × 8").tap();
  await expect(field(page, 2, "RIR")).toHaveValue("0");
  await mark(page, 2).tap();
  await expect(field(page, 3, "RIR")).toHaveValue("");
  await button(page, "Весь список").tap();
  await expect(page.locator(".set-row")).toHaveCount(3);
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await expect(page.locator(".set-row")).toHaveCount(3);
  await button(page, "Завершить тренировку").tap();
  await expect.poll(() => fixture.savedBodies.length).toBe(1);
  // The workout also keeps unfinished rows with reps for later editing. Only checked rows count.
  const sets = fixture.savedBodies[0].exercises[0].sets;
  expect(sets.map(s => [s.weight, s.reps, s.rir, s.done])).toEqual([
    [62.5, 8, null, true], [62.5, 8, 0, true], [62.5, 8, null, false],
  ]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [320, 360, 390, 430]) {
  test(`Ввод при ${width}px: поверх уменьшенного visualViewport и при изменении layout, без перекрытий`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    const fixture = await round01Fixture(page, { workoutView: "device" });
    await startWith(page, bench);
    const weight = field(page, 1, "вес");
    const reps = field(page, 1, "повторы");
    const rir = field(page, 1, "RIR");
    const bar = page.getByRole("group", { name: "Ввод подхода" });
    const record = bar.getByRole("button", { name: "Записать подход" });
    await weight.tap();
    await expect(bar).toBeVisible();
    // Chromium touch emulation doesn't spawn an OS keyboard. Exercise both browser viewport responses.
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 326 });
      Object.defineProperty(vv, "offsetTop", { configurable: true, get: () => 31 });
      vv.dispatchEvent(new Event("resize"));
    });
    const geometry = () => bar.evaluate(root => {
      const vv = window.visualViewport!;
      const rect = root.getBoundingClientRect();
      const active = document.activeElement!.getBoundingClientRect();
      const errors = Array.from(root.querySelectorAll("button")).filter(b => {
        const box = b.getBoundingClientRect();
        return box.width < 48 || box.height < 48 || box.left < 0 || box.right > innerWidth + 1 ||
          !b.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }).map(b => b.outerHTML);
      if (active.top < vv.offsetTop - 1 || active.bottom > rect.top + 1) errors.push(`field ${active.top}-${active.bottom}, bar ${rect.top}`);
      if (Math.abs(rect.bottom - vv.offsetTop - vv.height) > 1) errors.push(`bottom ${rect.bottom}`);
      if (document.documentElement.scrollWidth > vv.width + 1) errors.push(`overflow ${document.documentElement.scrollWidth}`);
      return errors;
    });
    await expect.poll(geometry).toEqual([]);
    await record.tap();
    await expect(weight).toBeFocused();
    await expect(weight).toHaveAttribute("aria-invalid", "true");
    await weight.fill("62.5");
    await bar.getByRole("button", { name: /Увеличить/ }).tap();
    await expect(weight).toBeFocused();
    expect(Number(await weight.inputValue())).toBeGreaterThan(62.5);
    await weight.fill("62.5");
    await record.tap();
    await expect(reps).toBeFocused();
    await reps.fill("8");
    await button(page, "Перейти к RIR").tap();
    await expect(rir).toBeFocused();
    await rir.fill("0");
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      Reflect.deleteProperty(vv, "height");
      Reflect.deleteProperty(vv, "offsetTop");
      document.documentElement.style.fontSize = "200%";
      vv.dispatchEvent(new Event("resize"));
    });
    await page.setViewportSize({ width, height: 352 });
    await expect.poll(geometry).toEqual([]);
    await record.tap();
    await expect(bar).toHaveCount(0);
    await expect(field(page, 2, "RIR")).toHaveValue("");
    await expect(button(page, "Рабочий 1 из 3, выполнен")).toBeVisible();
    await page.setViewportSize({ width, height: 760 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "100%"; });
    await button(page, "Рабочий 1 из 3, выполнен").tap();
    await weight.tap();
    await weight.fill("");
    await button(page, "Закончить ввод").tap();
    await expect(weight).toHaveAttribute("aria-invalid", "true");
    await expect(weight).toBeFocused();
    await weight.fill("63.75");
    await button(page, "Закончить ввод").tap();
    await expect(weight).toHaveValue("63.75");
    await expect(rir).toHaveValue("0");
    await expect(button(page, `Снять отметку: ${bench}, подход 1`)).toBeVisible();
    await expect(rest(page)).toBeVisible();
    expect(fixture.errors).toEqual([]);
  });
}

test("Только снятие последней отметки выключает её отдых, в том числе после паузы и перезагрузки", async ({ page }) => {
  await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await button(page, "Весь список").tap();
  await mark(page, 1).tap();
  await mark(page, 2).tap();
  await button(page, "Приостановить таймер").tap();
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await button(page, `Снять отметку: ${bench}, подход 1`).tap();
  await expect(button(page, "Продолжить таймер")).toBeVisible();
  await button(page, `Снять отметку: ${bench}, подход 2`).tap();
  await expect(rest(page)).toBeHidden();
  await mark(page, 1).tap();
  await expect(rest(page)).toBeVisible();
  await button(page, `Снять отметку: ${bench}, подход 1`).tap();
  await expect(rest(page)).toBeHidden();
});

test("Удалённую строку можно вернуть и после скрытия уведомления и последующих правок", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await button(page, "Удалить выбранный подход").tap();
  await button(page, "Скрыть уведомление").tap();
  await expect(page.locator(".workout-undo")).toBeHidden();
  await field(page, 1, "вес").fill("65");
  await button(page, "Параметры тренировки").tap();
  await page.getByRole("menuitem", { name: /Вернуть подход/ }).tap();
  await button(page, "Весь список").tap();
  await expect(field(page, 1, "вес")).toHaveValue("62.5");
  await expect(field(page, 2, "вес")).toHaveValue("65");
  await expect(page.locator(".set-row")).toHaveCount(3);
});


test("Отдых, отмена и меню не перекрывают подход при 200% и не выходят за край экрана", async ({ page }) => {
  await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await mark(page, 1).tap();
  await button(page, "Удалить выбранный подход").tap();
  await expect(page.locator(".workout-undo")).toBeVisible();
  for (const width of [320, 360, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    for (const scale of [100, 200]) {
      await page.evaluate(s => { document.documentElement.style.fontSize = `${s}%`; }, scale);
      await expect.poll(() => page.evaluate(() => {
        const errors: string[] = [];
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const dock = rect(".workout-dock");
        const pin = rect(".workout-command-strip");
        if (document.documentElement.scrollWidth > innerWidth + 1) errors.push(`page: ${document.documentElement.scrollWidth}`);
        if (getComputedStyle(document.querySelector(".workout-dock")!).position === "sticky" && innerHeight - dock.height - pin.height < 155) errors.push("нет места для полей");
        for (const el of document.querySelectorAll<HTMLElement>(".workout-dock button, .gym-set-check, .gym-thumb-controls button, .gym-set-pill, .gym-utility-btn, .workout-undo-copy, .rest-copy, .rest-digits")) {
          const box = el.getBoundingClientRect();
          if (box.width && (el.scrollWidth > el.clientWidth + 1 || box.left < -1 || box.right > innerWidth + 1)) errors.push(`${el.className} ${el.scrollWidth}/${el.clientWidth} @${box.left}-${box.right}`);
          if (el.matches(".gym-set-check, .gym-thumb-controls button, .gym-set-pill, .rest-body button, .workout-undo-actions button") && (box.width < 48 || box.height < 48)) errors.push(`${el.outerHTML.slice(0, 60)} ${box.width}x${box.height}`);
        }
        return errors;
      }), { message: `${width}px × ${scale}%`, timeout: 1800 }).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await button(page, "Параметры тренировки").tap();
  const menu = page.getByRole("menu", { name: "Параметры тренировки" });
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  await menu.getByRole("menuitem", { name: /Вернуть подход/ }).tap();
  await expect(button(page, "Рабочий 3 из 3")).toBeVisible();
});


test("Если после отметки стереть повторы, завершение возвращает к полю без отправки испорченной записи", async ({ page }) => {
  const fixture = await round01Fixture(page, { workoutView: "device", workouts: [past()] });
  await startWith(page, bench);
  await mark(page, 1).tap();
  await button(page, "Рабочий 1 из 3, выполнен").tap();
  const reps = field(page, 1, "повторы");
  await reps.fill("");
  await button(page, "Рабочий 2 из 3").tap();
  await button(page, "Завершить тренировку").tap();
  await expect(reps).toBeFocused();
  await expect(reps).toHaveAttribute("aria-invalid", "true");
  expect(fixture.savedBodies).toHaveLength(0);
  await reps.fill("9");
  await button(page, "Закончить ввод").tap();
  await button(page, "Завершить тренировку").tap();
  await expect.poll(() => fixture.savedBodies.length).toBe(1);
  expect(fixture.savedBodies[0].exercises[0].sets[0]).toMatchObject({ reps: 9, done: true, rir: null });
});
