import type { Locator, Page } from "@playwright/test";
import type { Draft } from "../../src/lib/draft";
import { expect, test } from "./device";

const bench = "Жим штанги лёжа";
const pull = "Тяга верхнего блока";
const squat = "Приседания со штангой";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const grip = (page: Page, name: string) => button(page, `Переместить: ${name}`);
const field = (page: Page, set: number, kind: string) => page.getByLabel(`${bench}, подход ${set}, ${kind}`, { exact: true });
const draft = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((key) => key.startsWith("tyaga-draft-account:"))!;
  return JSON.parse(localStorage.getItem(key)!) as Draft;
});

async function start(page: Page, names = [bench, pull, squat]) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "Начать тренировку").first().tap();
  const picker = page.getByRole("dialog", { name: "Добавить упражнения" });
  for (const name of names) {
    await picker.getByRole("searchbox").fill(name);
    await picker.getByRole("button", { name: `Добавить ${name}`, exact: true }).tap();
  }
  await button(page, "Готово").tap();
  await expect(field(page, 1, "вес")).toBeVisible();
}

const center = (locator: Locator) => locator.evaluate((el) => {
  const { x, y, width, height } = el.getBoundingClientRect();
  const point = { x: x + width / 2, y: y + height / 2 };
  if (!el.contains(document.elementFromPoint(point.x, point.y))) throw new Error(`Перекрыта цель: ${el.outerHTML}`);
  return point;
});
const reveal = (locator: Locator) => locator.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));

// Browser-generated pointer events (including native scrolling and pointercancel),
// rather than dispatching a synthetic DOM event that would bypass touch-action.
async function swipe(page: Page, from: { x: number; y: number }, endY: number, cancel = false, hold = false) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    if (hold) await expect(page.locator(".workout-grip[data-drag]")).toHaveCount(1, { timeout: 1800 });
    // Реальное касание с замедлением перед отпусканием, а не бросок списка:
    // при инерции Chromium использует следующий тап только для её остановки.
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const progress = 1 - (1 - i / steps) ** 3;
      const point = { x: from.x, y: from.y + (endY - from.y) * progress };
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    }
    await client.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
  } finally {
    await client.detach();
  }
}

test("В зале: зажатие названия переносит без выбора упражнения, а короткое касание по-прежнему выбирает", async ({ page }) => {
  await start(page);
  const menu = page.getByRole("navigation", { name: "Упражнения тренировки" });
  const open = button(page, "Упражнения");
  await open.tap();
  const names = menu.locator(".gym-exercise-name");
  await reveal(names.nth(1));
  const original = await draft(page);
  const [a, b, c] = original.workout.exercises;
  // Long-press on a non-current exercise, not its dedicated drag grip.
  const from = await center(names.last());
  await swipe(page, from, from.y, false, true);
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(names).toHaveText([bench, pull, squat]);
  for (const cancel of [true, false]) {
    await swipe(page, await center(names.last()), (await center(names.first())).y, cancel, true);
    await expect(names).toHaveText(cancel ? [bench, pull, squat] : [squat, bench, pull]);
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("button", { name: bench, exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-drag], [data-drop], .exercise-drag-preview")).toHaveCount(0);
    await expect.poll(async () => (await draft(page)).workout.exercises).toEqual(cancel ? [a, b, c] : [c, a, b]);
  }
  await button(page, "Отменить перенос").tap();
  await expect(names).toHaveText([bench, pull, squat]);
  await names.nth(1).tap();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".gym-set-heading h2")).toHaveText(pull);
});

test("Длинный список: свайп листает упражнения, а после удержания край меню открывает скрытые цели", async ({ page }) => {
  const exercises = [bench, pull, squat, "Жим ногами", "Сгибание ног сидя", "Жим штанги стоя", "Гоблет-присед",
    "Тяга гантели одной рукой с опорой", "Становая тяга со штангой", "Румынская тяга с гантелями"];
  await start(page, exercises);
  await button(page, "Упражнения").tap();
  const menu = page.locator(".gym-exercise-list");
  const names = menu.locator(".gym-exercise-name");
  await reveal(menu);
  const middle = await center(names.nth(3));
  await swipe(page, middle, middle.y - 120);
  await expect.poll(() => menu.evaluate(el => el.scrollTop)).toBeGreaterThan(30);
  await expect(names).toHaveText(exercises);
  await expect(page.locator(".exercise-drag-preview")).toHaveCount(0);
  await reveal(names.first());
  const client = await page.context().newCDPSession(page);
  try {
    const from = await center(names.first());
    const bottom = await menu.evaluate(el => el.getBoundingClientRect().bottom);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await expect(grip(page, bench)).toHaveAttribute("data-drag", "Место 1");
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: bottom - 4 }] });
    await expect(grip(page, bench)).toHaveAttribute("data-drag", `Место ${exercises.length}`);
    await expect(names.last()).toBeInViewport();
    const preview = page.locator(".exercise-drag-preview");
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(preview).toContainText(bench);
    await expect(preview).toContainText(`Место ${exercises.length}`);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally { await client.detach(); }
  await expect(names).toHaveText([...exercises.slice(1), bench]);
  await expect(field(page, 1, "вес")).toBeVisible();
});

test("Весь список: удержание заголовка переносит суперсет, прокручивает длинные карточки и переживает перезапуск", async ({ page }) => {
  await start(page);
  await button(page, "Весь список").tap();
  await button(page, `Суперсет: ${pull}`).tap();
  const titles = page.locator(".exercise-card-head h3");
  await reveal(titles.nth(1));
  const client = await page.context().newCDPSession(page);
  try {
    const from = await center(titles.nth(1));
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await expect(grip(page, pull)).toHaveAttribute("data-drag", /Суперсет/);
    const preview = page.locator(".exercise-drag-preview");
    await expect(preview).toContainText(pull);
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: 825 }] });
    await expect(grip(page, squat)).toHaveAttribute("data-drop", "after");
    await expect(preview).toBeInViewport();
    await expect(titles).toHaveText([bench, pull, squat]);
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally { await client.detach(); }
  await expect(titles).toHaveText([squat, bench, pull]);
  await expect(page.locator(".exercise-drag-preview")).toHaveCount(0);
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await expect(titles).toHaveText([squat, bench, pull]);
  await expect(page.locator(".superset-connector-strip")).toHaveCount(1);
});

test("В зале: отмена и перенос пальцем сохраняют выбранный подход, вес, выполненные и отдых после перезапуска", async ({ page }) => {
  await start(page);
  await field(page, 1, "вес").fill("60");
  await field(page, 1, "повторы").fill("10");
  await field(page, 1, "повторы").blur();
  await button(page, `Отметить выполненным: ${bench}, подход 1`).tap();
  await field(page, 2, "вес").fill("65");
  await field(page, 2, "вес").blur();
  const menu = page.getByRole("navigation", { name: "Упражнения тренировки" });
  const open = menu.getByRole("button", { name: "Упражнения", exact: true });
  await open.tap();
  const names = menu.locator(".gym-exercise-name");
  await expect(names).toHaveText([bench, pull, squat]);
  await expect.poll(async () => (await draft(page)).workout.exercises[0].sets[1].weight).toBe(65);
  const before = await draft(page);
  expect(before.restUntil).not.toBeNull();
  expect(before.workout.exercises[0].sets[0].done).toBe(true);
  const first = grip(page, bench);
  const last = grip(page, squat);
  const rect = (await first.boundingBox())!;
  expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
  for (const cancel of [true, false]) {
    await reveal(grip(page, pull));
    await swipe(page, await center(first), (await center(last)).y, cancel);
    await expect(names).toHaveText(cancel ? [bench, pull, squat] : [pull, squat, bench]);
    await expect(menu.locator("[data-drop], [data-drag], .workout-order-picker")).toHaveCount(0);
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await expect(field(page, 2, "вес")).toHaveValue("65");
  }
  const [a, b, c] = before.workout.exercises;
  await expect.poll(async () => (await draft(page)).workout.exercises).toEqual([b, c, a]);
  const after = await draft(page);
  expect(after.workout.name).toBe(before.workout.name);
  expect(after.restUntil).toBe(before.restUntil);
  expect(after.restSourceSetId).toBe(before.restSourceSetId);
  expect(after.restFocus).toEqual(before.restFocus);
  await page.reload();
  await button(page, "Продолжить тренировку").first().tap();
  await expect(field(page, 2, "вес")).toHaveValue("65");
  await expect(page.getByRole("region", { name: "Таймер отдыха" })).toBeVisible();
  await open.tap();
  await expect(names).toHaveText([pull, squat, bench]);
});

test("Список на 320 px: при крупном тексте доступны перенос, отмена и запись подхода", async ({ page }) => {
  await start(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
  await button(page, "Весь список").tap();
  await grip(page, bench).tap();
  const below = button(page, "На позицию ниже");
  await below.tap();
  await below.tap();
  await expect(below).toBeDisabled();
  await button(page, "Применить перенос").tap();
  await expect(page.locator(".exercise-card-head h3")).toHaveText([pull, squat, bench]);
  const undo = button(page, "Отменить перенос");
  await expect(undo).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const control of [undo, grip(page, bench), button(page, `Отметить выполненным: ${bench}, подход 1`)]) {
    await reveal(control);
    await center(control);
    const rect = (await control.boundingBox())!;
    expect(rect.x + rect.width).toBeLessThanOrEqual(320);
    expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
  }
  await undo.tap();
  await expect(page.locator(".exercise-card-head h3")).toHaveText([bench, pull, squat]);
});

test("Список: обычный свайп прокручивает страницу, клавиатура и мышь переносят суперсет целиком", async ({ page }) => {
  await start(page);
  await button(page, "Весь список").tap();
  const titles = page.locator(".exercise-card-head h3");
  await expect(titles).toHaveText([bench, pull, squat]);
  await reveal(titles.nth(1));
  const startY = await page.evaluate(() => scrollY);
  const point = await center(titles.nth(1));
  await swipe(page, point, point.y - 150);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(startY + 40);
  // Инерция перехватывает следующее касание. После CDP-свайпа scrollend приходит не всегда:
  // проверяем фактическую остановку страницы несколько кадров подряд.
  await expect.poll(() => page.evaluate(async () => {
    const y = scrollY;
    for (let frame = 0; frame < 6; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (scrollY !== y) return false;
    }
    return true;
  })).toBe(true);
  await expect(titles).toHaveText([bench, pull, squat]);
  await button(page, `Суперсет: ${pull}`).tap();
  await expect(page.locator(".superset-connector-strip")).toHaveCount(1);
  const handle = grip(page, pull);
  await handle.press("Space");
  await handle.press("ArrowDown");
  await handle.press("Escape");
  await expect(titles).toHaveText([bench, pull, squat]);
  await handle.press("Enter");
  await handle.press("ArrowDown");
  await handle.press("Enter");
  await expect(titles).toHaveText([squat, bench, pull]);
  await expect(handle).toBeFocused();
  await field(page, 2, "вес").fill("70");
  await field(page, 2, "вес").blur();
  await button(page, "Отменить перенос").tap();
  await expect(titles).toHaveText([bench, pull, squat]);
  await expect(field(page, 2, "вес")).toHaveValue("70");

  // On a phone the next full card may not fit. Holding near the lower edge
  // must reveal the last target without requiring a second finger.
  await reveal(handle);
  const mouse = await center(handle);
  await page.mouse.move(mouse.x, mouse.y);
  await page.mouse.down();
  await page.mouse.move(mouse.x, 830, { steps: 8 });
  await expect(grip(page, squat)).toHaveAttribute("data-drop", "after");
  await page.mouse.up();
  await expect(titles).toHaveText([squat, bench, pull]);
  await expect(page.locator(".superset-connector-strip")).toHaveCount(1);
  await expect(field(page, 2, "вес")).toHaveValue("70");
  await expect(page.locator(".workout-order-picker")).toHaveCount(0);
});
