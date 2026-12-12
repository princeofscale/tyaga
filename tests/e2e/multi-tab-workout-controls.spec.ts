import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { round01Fixture, startWith } from "./fixtures/round01";
import { BENCH, SIZES, overflow, round11Mobile } from "./fixtures/round11";
import { SET_DONE, editor, follower, handoff, openSecondTab, ownerRow, resume, set, storedDraft, takeover } from "./fixtures/multi-tab-draft";

test.use(round11Mobile);

// ───────────── Доработка 1: QA-R11-01 / 02 / 04 — ведомое окно ─────────────
const sets = async (page: Page) => (await storedDraft(page))!.workout.exercises[0].sets.map((s) => `${s.weight}×${s.reps}${s.done ? "✓" : ""}`);
/** Две вкладки: в первой — жим, подход 1 = 80×5 ✓, подход 2 заполнен; вторая явно взяла управление, первая — ведомая. */
async function followerPair(page: Page, context: BrowserContext, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await round01Fixture(page);
  await startWith(page, BENCH);
  await set(page, 1, "80", "5");
  await set(page, 2, "80", "5", false);
  const tab2 = await openSecondTab(context, size);
  await resume(tab2);
  await handoff(tab2);
  await page.bringToFront();
  await expect(follower(page)).toBeVisible({ timeout: 5000 });
  return tab2;
}

for (const size of SIZES) {
  for (const how of ["tap", "click"] as const) {
    test(`R11-QA-01: первое ${how === "tap" ? "касание" : "нажатие мышью"} в ведомом окне не даёт редактировать; явная передача не ставит ✓ ${size.width}×${size.height}`, async ({ page, context }) => {
      test.setTimeout(120_000);
      await followerPair(page, context, size);
      const oldOwner = (await storedDraft(page))!.owner;
      const before = await sets(page);
      expect(before).toEqual(["80×5✓", "80×5", "0×0"].map((x, i) => (i === 2 ? before[2] : x)));
      const point = await centre(page, 2);
      const press = () => how === "tap" ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y);
      await press();
      await expect(follower(page)).toBeVisible();
      await expect(editor(page)).toHaveAttribute("inert");
      await page.waitForTimeout(600);
      expect(await sets(page)).toEqual(before);
      expect((await storedDraft(page))!.owner).toBe(oldOwner);
      await expect(page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toHaveValue("80");
      await expect(page.getByLabel(`${BENCH}, подход 2, вес`, { exact: true })).toHaveValue("80");
      await handoff(page);
      expect(await sets(page), "передача не отметила подход").toEqual(before);
      await page.getByRole("button", { name: SET_DONE(2), exact: true })[how]();
      await expect.poll(() => sets(page)).toEqual([before[0], "80×5✓", before[2]]);
      expect(await overflow(page)).toBeLessThanOrEqual(1);
    });
  }
}

test("R11-QA-01: «Продолжить здесь» передаёт управление без изменения черновика", async ({ page, context }) => {
  test.setTimeout(120_000);
  const before = await followerPair(page, context, SIZES[0]).then(() => sets(page));
  await handoff(page);
  await expect(follower(page)).toHaveCount(0);
  await expect(page.getByText("Это окно стало основным. Нажми ещё раз.")).toHaveCount(0);
  await expect(page.getByText("Это окно основное — изменения сохраняются", { exact: true })).toBeVisible();
  expect(await sets(page)).toEqual(before);
});

test("R11-QA-01: клавиатура недоступна до передачи, после передачи цифры записываются", async ({ page, context }) => {
  test.setTimeout(120_000);
  await followerPair(page, context, SIZES[0]);
  const field = page.getByLabel(`${BENCH}, подход 2, вес`, { exact: true });
  const before = await sets(page);
  await field.evaluate((el: HTMLElement) => el.focus());
  await expect(field).not.toBeFocused();
  await page.keyboard.type("87.5");
  await expect(follower(page)).toBeVisible();
  expect(await sets(page)).toEqual(before);
  await handoff(page);
  await field.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("87.5");
  await expect(field).toHaveValue("87.5");
  await expect(follower(page)).toHaveCount(0);
  await expect.poll(() => sets(page)).toEqual(["80×5✓", "87.5×5", (await sets(page))[2]]);
});

test("R11-QA-02: окно с копией sessionStorage (дублированная вкладка) не считает себя тем же владельцем — подходы не затираются, основное окно не больше одного", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]);
  await round01Fixture(page);
  await startWith(page, BENCH);
  await set(page, 1, "80", "5");
  const copy = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  const tab2 = await context.newPage();
  await tab2.setViewportSize(SIZES[0]);
  await tab2.addInitScript((dump) => {
    for (const [k, v] of Object.entries(JSON.parse(dump) as Record<string, string>)) sessionStorage.setItem(k, v);
  }, copy);
  await round01Fixture(tab2);
  await resume(tab2);
  await handoff(tab2);
  await page.bringToFront();
  await expect(follower(page)).toBeVisible({ timeout: 5000 });
  // Подход 2 отмечаем в первой вкладке, подход 3 — во второй после явной передачи.
  await handoff(page);
  await set(page, 2, "82.5", "5");
  await tab2.bringToFront();
  await expect(follower(tab2)).toBeVisible({ timeout: 5000 });
  await handoff(tab2);
  await tab2.getByLabel(`${BENCH}, подход 3, вес`, { exact: true }).fill("85");
  await tab2.getByLabel(`${BENCH}, подход 3, повторы`, { exact: true }).fill("5");
  await tab2.getByRole("button", { name: SET_DONE(3), exact: true }).click();
  await expect.poll(() => sets(tab2)).toEqual(["80×5✓", "82.5×5✓", "85×5✓"]);
  await expect.poll(() => sets(page)).toEqual(["80×5✓", "82.5×5✓", "85×5✓"]);
  const banners = (await follower(page).count()) + (await follower(tab2).count());
  expect(banners, "ровно одно окно основное, второе ведомое").toBe(1);
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  await expect(page.getByLabel(`${BENCH}, подход 2, вес`, { exact: true })).toHaveValue("82.5");
});

test("R11-QA-02: перезагрузка единственного окна — оно само остаётся основным, строка «открыта в другом окне» не мигает, ввод принимается", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    (window as unknown as { __banner: boolean }).__banner = false;
    new MutationObserver(() => {
      if (document.body && document.body.innerText.includes("открыта в другом окне")) (window as unknown as { __banner: boolean }).__banner = true;
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await round01Fixture(page);
  await startWith(page, BENCH);
  await set(page, 1, "80", "5");
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  await set(page, 2, "82.5", "5");
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { __banner: boolean }).__banner), "строка не показывалась").toBe(false);
  await expect.poll(() => sets(page)).toEqual(["80×5✓", "82.5×5✓", (await sets(page))[2]]);
  await expect(follower(page)).toHaveCount(0);
});

// ───────────── Доработка 2: QA-R11-09 / 11 — смена роли не двигает вёрстку; сообщение в строке, а не тост ─────────────
const rowH = (page: Page) => page.locator(".draft-follower").evaluate((el) => Math.round(el.getBoundingClientRect().height * 10) / 10);
const DONE_ANY = (n: number) => new RegExp(`^(Отметить выполненным|Снять отметку): ${BENCH}, подход ${n}$`);
const doneTop = (page: Page, n: number) => page.getByRole("button", { name: DONE_ANY(n), includeHidden: true }).evaluate((el) => Math.round((el.getBoundingClientRect().top + scrollY) * 10) / 10);
const centre = async (page: Page, n: number) => {
  const button = page.getByRole("button", { name: SET_DONE(n), exact: true, includeHidden: true });
  await button.scrollIntoViewIfNeeded(); // на 320×640 ✓ подхода 2 может быть ниже экрана
  const box = (await button.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const pressedRow = (page: Page) => page.getByText("Это окно стало основным. Нажми ещё раз.", { exact: true });

for (const size of SIZES) {
  for (const how of ["tap", "mouse"] as const) {
    for (const pause of [900, 2500]) {
      test(`R11-QA-09: ${how === "tap" ? "касание" : "мышь"}, повтор в ту же точку через ${pause} мс — вес, повторы и ✓ подхода 1 целы; вёрстка при смене роли не сдвигается ${size.width}×${size.height}`, async ({ page, context }) => {
        test.setTimeout(120_000);
        await followerPair(page, context, size);
        const point = await centre(page, 2);
        const [top0, h0, before] = [await doneTop(page, 2), await rowH(page), await sets(page)];
        const press = () => (how === "tap" ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y));
        await press();
        await expect(follower(page)).toBeVisible();
        await page.waitForTimeout(pause);
        await press();
        await expect(follower(page)).toBeVisible();
        expect(await sets(page)).toEqual(before);
        await handoff(page);
        // Явная смена роли не двигает ни строку, ни ✓ подхода 2.
        expect(await doneTop(page, 2), "✓ подхода 2 до и после смены роли").toBe(top0);
        expect(await rowH(page), "высота строки до и после смены роли").toBe(h0);
        expect(await sets(page)).toEqual(before);
        await page.getByRole("button", { name: SET_DONE(2), exact: true })[how === "tap" ? "tap" : "click"]();
        await expect.poll(() => sets(page)).toEqual([before[0], "80×5✓", before[2]]);
        await expect(ownerRow(page)).toBeVisible();
        expect(await doneTop(page, 2)).toBe(top0);
        await expect(page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toHaveValue("80");
        await expect(page.getByLabel(`${BENCH}, подход 1, повторы`, { exact: true })).toHaveValue("5");
        expect(await overflow(page)).toBeLessThanOrEqual(1);
      });
    }
  }
}

for (const size of [SIZES[0], SIZES[2]]) {
  for (const gap of [70, 200]) {
    test(`R11-QA-09: двойной тап (${gap} мс) по ✓ подхода 2 в ведомом окне — все подходы и роль неизменны ${size.width}×${size.height}`, async ({ page, context }) => {
      test.setTimeout(120_000);
      await followerPair(page, context, size);
      const before = await sets(page);
      const point = await centre(page, 2);
      await page.touchscreen.tap(point.x, point.y);
      await page.waitForTimeout(gap);
      await page.touchscreen.tap(point.x, point.y);
      await page.waitForTimeout(600);
      expect(await sets(page)).toEqual(before);
      await expect(follower(page)).toBeVisible();
    });
  }
  test(`R11-QA-09: двойной клик мышью по ✓ подхода 2 в ведомом окне — все подходы и роль неизменны ${size.width}×${size.height}`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await followerPair(page, context, size);
    const before = await sets(page);
    const point = await centre(page, 2);
    await page.mouse.dblclick(point.x, point.y);
    await page.waitForTimeout(600);
    expect(await sets(page)).toEqual(before);
    await expect(follower(page)).toBeVisible();
  });
}

test("R11-QA-11: сообщение о смене роли — не тост: ни одна кнопка тренировки не перекрыта, строка уходит, когда человек вышел с экрана тренировки", async ({ page, context }) => {
  test.setTimeout(120_000);
  await followerPair(page, context, SIZES[2]);
  await handoff(page);
  await expect(page.locator(".toast, [role=alert]").filter({ hasText: "Это окно основное" })).toHaveCount(0);
  await expect(pressedRow(page)).toHaveCount(0);
  const covered = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll("button[aria-label^='Снять отметку'], button[aria-label^='Отметить выполненным']")) {
      (el as HTMLElement).scrollIntoView({ block: "center" });
      const r = (el as HTMLElement).getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && hit !== el && !el.contains(hit)) out.push(`${el.getAttribute("aria-label")} ← ${hit.className}`);
    }
    return out;
  });
  expect(covered, "перекрытые элементы").toEqual([]);
  // ушёл с экрана тренировки — строка свёрнута, вернулся — её нет
  await page.getByRole("button", { name: "Свернуть тренировку", exact: true }).click();
  await page.getByRole("button", { name: /Вернуться к тренировке|Продолжить тренировку/ }).first().click();
  await expect(ownerRow(page)).toHaveCount(0);
  await expect(pressedRow(page)).toHaveCount(0);
});

// ───────────── Доработка 2: QA-R11-10 — свайп не делает окно основным; Enter на ✓ не глушится ─────────────
/** Настоящий свайп пальцем вверх (CDP): Chrome начинает прокрутку и шлёт pointercancel, касанием это не считается. */
async function swipeUp(page: Page, x: number, from: number, to: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from + ((to - from) * i) / 8 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(400);
}

for (const size of [SIZES[0], SIZES[2]]) {
  test(`R11-QA-10: свайп в ведомом окне прокручивает страницу, но роль и сообщение не меняются ${size.width}×${size.height}`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await followerPair(page, context, size);
    const before = await sets(page);
    const y0 = await page.evaluate(() => scrollY);
    await swipeUp(page, Math.round(size.width / 2), Math.round(size.height * 0.75), Math.round(size.height * 0.3));
    expect(await page.evaluate(() => scrollY), "страница прокрутилась").toBeGreaterThan(y0);
    await expect(follower(page)).toBeVisible();
    await expect(pressedRow(page)).toHaveCount(0);
    await expect(ownerRow(page)).toHaveCount(0);
    expect(await sets(page)).toEqual(before);
  });
}

test("R11-QA-10: Enter на ✓ работает после явной передачи, до неё — не меняет черновик", async ({ page, context }) => {
  test.setTimeout(120_000);
  await followerPair(page, context, SIZES[0]);
  const before = await sets(page);
  await swipeUp(page, 195, 640, 260);
  await expect(follower(page)).toBeVisible();
  const target = page.getByRole("button", { name: SET_DONE(2), exact: true, includeHidden: true });
  await target.evaluate((el: HTMLElement) => el.focus());
  await expect(target).not.toBeFocused();
  await page.keyboard.press("Enter");
  await expect(follower(page)).toBeVisible();
  expect(await sets(page)).toEqual(before);
  await takeover(page).focus();
  await page.keyboard.press("Enter");
  await expect(ownerRow(page)).toBeVisible();
  await target.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => sets(page)).toEqual([before[0], "80×5✓", before[2]]);
  await expect(ownerRow(page)).toBeVisible();
});

for (const delay of [500, 1500, 2800, 3300]) {
  test(`R11-QA-10: касание через ${delay} мс после свайпа не забирает роль, после явной передачи ✓ работает`, async ({ page, context }) => {
    test.setTimeout(120_000);
    await followerPair(page, context, SIZES[0]);
    const before = await sets(page);
    await swipeUp(page, 195, 640, 260);
    await page.waitForTimeout(delay);
    const point = await centre(page, 2);
    await page.touchscreen.tap(point.x, point.y);
    await expect(follower(page)).toBeVisible();
    expect(await sets(page)).toEqual(before);
    await handoff(page);
    await page.getByRole("button", { name: SET_DONE(2), exact: true }).tap();
    await expect.poll(() => sets(page)).toEqual([before[0], "80×5✓", before[2]]);
  });
}

// ───────────── Доработка 2: QA-R11-12 — упражнение, добавленное в ведомом окне, не пропадает молча ─────────────
const exerciseCount = async (page: Page) => (await storedDraft(page))!.workout.exercises.length;
// Жим уже в тренировке (повтор того же упражнения приложение пропускает), поэтому добавляем приседания
const addBench = (page: Page) => page.getByRole("button", { name: "Добавить Приседания со штангой", exact: true });

test("R11-QA-12: «Добавить упражнение» программным click не передаёт роль; упражнение сохраняется после явной передачи", async ({ page, context }) => {
  test.setTimeout(120_000);
  await followerPair(page, context, SIZES[0]);
  const oldOwner = (await storedDraft(page))!.owner;
  const add = page.getByRole("button", { name: "Добавить упражнение", exact: true, includeHidden: true });
  await add.evaluate((el: HTMLElement) => el.click());
  await expect(follower(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await exerciseCount(page)).toBe(1);
  expect((await storedDraft(page))!.owner).toBe(oldOwner);
  await handoff(page);
  await add.click();
  await addBench(page).evaluate((el: HTMLElement) => el.click());
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect.poll(() => exerciseCount(page)).toBe(2);
  // Упражнение не пропало ни в ключе, ни на экране.
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  await expect(page.getByLabel("Приседания со штангой, подход 1, вес", { exact: true })).toBeVisible();
  expect(await exerciseCount(page)).toBe(2);
});

test("R11-QA-12: диалог, открытый до передачи, закрывается без изменения черновика", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(SIZES[0]);
  await round01Fixture(page);
  await startWith(page, BENCH);
  await set(page, 1, "80", "5");
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  await expect(addBench(page)).toBeVisible();
  const tab2 = await openSecondTab(context, SIZES[0]);
  await resume(tab2);
  await handoff(tab2);
  await page.bringToFront();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(follower(page)).toBeVisible();
  const owner2 = (await storedDraft(page))!.owner;
  expect(await exerciseCount(page)).toBe(1);
  await handoff(page);
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  await addBench(page).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect.poll(() => exerciseCount(page)).toBe(2);
  expect((await storedDraft(page))!.owner, "ключ теперь пишет это окно").not.toBe(owner2);
  await expect(follower(page)).toHaveCount(0);
});

test("R11-QA-12: то же через «Продолжить здесь» — упражнение, добавленное после, остаётся", async ({ page, context }) => {
  test.setTimeout(120_000);
  await followerPair(page, context, SIZES[0]);
  await handoff(page);
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  await addBench(page).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect.poll(() => exerciseCount(page)).toBe(2);
});
