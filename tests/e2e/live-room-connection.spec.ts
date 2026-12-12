import { test, expect } from "@playwright/test";
import { round01Fixture, startWith } from "./fixtures/round01";
import { BENCH, LOST, SIZES3, lift, liveWithMyState, overflow, roomReads, round09Mobile } from "./fixtures/round09";

test.use(round09Mobile);

// ───────────── REQ05: «Нет связи» в шапке комнаты ─────────────
test("R09-REQ05: в комнате без сети ≤ 15 с появляется «Нет связи …», подходы считаются; со связью строка исчезает ≤ 15 с", async ({ page }) => {
  test.setTimeout(150_000);
  await round01Fixture(page);
  const net: { left: number; down: boolean } = { left: 0, down: false };
  const live = await liveWithMyState(page, net);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  await expect(page.locator(".room-badge-lost")).toHaveCount(0);
  net.down = true;
  const off = Date.now();
  await lift(page, 2, "60", "8");
  await lift(page, 3, "60", "8");
  // работа не блокируется: счётчик и итог растут
  await expect(page.locator(".workout-live-hud")).toContainText("3");
  await expect(page.locator(".hud-tonnage-inline b")).toContainText("1 440");
  const lost = page.locator(".room-badge-lost");
  await expect(lost).toBeVisible({ timeout: 15_000 });
  expect(Date.now() - off, "строка появилась позже 15 с").toBeLessThanOrEqual(15_500);
  await expect(lost).toHaveText(LOST);
  const box = await lost.evaluate((el) => ({ h: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), wide: el.scrollWidth > el.clientWidth + 1 }));
  expect(box.h, "одна строка").toBeLessThan(box.line * 1.6);
  expect(box.wide).toBe(false);
  expect(await page.locator(".room-badge").innerText()).not.toMatch(/сервер|синхрон/i);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  // связь вернулась: строка исчезает, напарник получает 3/3
  net.down = false;
  const back = Date.now();
  await expect(lost).toHaveCount(0, { timeout: 15_000 });
  expect(Date.now() - back).toBeLessThanOrEqual(15_500);
  await expect.poll(() => live.pushed.at(-1)?.setsDone, { timeout: 15_000 }).toBe(3);
});

test("R09-REQ05: без комнаты строки нет даже без сети", async ({ page, context }) => {
  test.setTimeout(90_000);
  await round01Fixture(page);
  await startWith(page, BENCH);
  await context.setOffline(true);
  await lift(page, 1, "60", "8");
  await page.waitForTimeout(14_000);
  await expect(page.locator(".room-badge-lost, .room-badge")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toContain("Нет связи");
});

test("R09-REQ05: один пропущенный запрос «Нет связи» не показывает", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page);
  const live = await liveWithMyState(page, { left: 1 });
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  // первый запрос оборван, повтор через несколько секунд дошёл
  await expect.poll(() => live.pushed.at(-1)?.setsDone, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(12_000);
  await expect(page.locator(".room-badge-lost")).toHaveCount(0);
});

// QA-R09-04: потеря связи в простое; QA-R09-07: одна строка на 390/360/320
for (const size of SIZES3) {
  test(`R09-QA-04/07: в простое (без нажатий) «Нет связи» ≤ 15 с и в одну строку; со связью исчезает ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(size);
    await round01Fixture(page);
    const net: { left: number; down: boolean } = { left: 0, down: false };
    const live = await liveWithMyState(page, net);
    const reads = roomReads(page);
    await page.reload();
    await startWith(page, BENCH);
    await lift(page, 1, "60", "8");
    await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
    // два опроса комнаты подряд успели пройти: связь «известна», дальше тишина без нажатий
    await expect.poll(reads, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    net.down = true;
    const off = Date.now();
    const lost = page.locator(".room-badge-lost");
    await expect(lost).toBeVisible({ timeout: 16_000 });
    expect(Date.now() - off, "строка появилась позже 15 с").toBeLessThanOrEqual(15_500);
    await expect(lost).toHaveText(LOST);
    const box = await lost.evaluate((el) => ({ h: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), wide: el.scrollWidth > el.clientWidth + 1 }));
    expect(box.h, "одна строка").toBeLessThan(box.line * 1.6);
    expect(box.wide).toBe(false);
    for (const label of ["Поделиться", "Выйти из комнаты"]) {
      const b = (await page.locator(".room-badge").getByRole("button", { name: label, exact: true }).boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(43.99);
      expect(b.height).toBeGreaterThanOrEqual(43.99);
    }
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    net.down = false;
    await expect(lost).toHaveCount(0, { timeout: 15_000 });
  });
}

test("R09-QA-04: «offline» браузера — строка появляется быстро и без нажатий", async ({ page, context }) => {
  test.setTimeout(120_000);
  await round01Fixture(page);
  const net: { left: number; down: boolean } = { left: 0, down: false };
  const live = await liveWithMyState(page, net);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  net.down = true;
  await context.setOffline(true);
  const off = Date.now();
  await expect(page.locator(".room-badge-lost")).toBeVisible({ timeout: 15_000 });
  expect(Date.now() - off).toBeLessThanOrEqual(15_500);
  net.down = false;
  await context.setOffline(false);
  await expect(page.locator(".room-badge-lost")).toHaveCount(0, { timeout: 15_000 });
});
