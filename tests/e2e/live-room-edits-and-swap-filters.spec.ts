import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { nav, NOW, round01Fixture, startWith, doneWorkout, openExerciseSwap } from "./fixtures/round01";
import type { LiveMock } from "./fixtures/live";
import { BENCH, SIZES, SIZES3, lift, liveWithMyState, overflow, round09Mobile } from "./fixtures/round09";
import { smallInDialog, clipped } from "./fixtures/touch";
import type { Workout } from "../../src/lib/types";

/**
 * Раунд 9: правка, замена упражнений и таймер отдыха на телефоне (390×844, 360×800, 320×640), приложение на подставных ответах.
 * Сегодня в фикстуре — вторник 10 нояб. 2026.
 */
test.use(round09Mobile);

// ───────────── REQ01: правка сохранённой тренировки не меняет строку в комнате ─────────────
for (const size of SIZES) {
  test(`R09-REQ01: правка сохранённой тренировки в комнате — «Закончил» остаётся, 0 т не уходит, итог пересчитывается, шапки комнаты нет ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(size);
    await page.clock.install({ time: NOW });
    await round01Fixture(page);
    const live = await liveWithMyState(page);
    await page.reload();
    await startWith(page, BENCH);
    await lift(page, 1, "80", "5");
    await lift(page, 2, "82.5", "11");
    await lift(page, 3, "82.5", "7");
    await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
    await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
    await expect.poll(() => live.pushed.at(-1)?.phase).toBe("done");
    expect(live.pushed.at(-1)!.tonnageKg).toBe(1885);
    await nav(page, "Друзья").click();
    await expect(page.locator("main")).toContainText("Закончил · 1,9 т");
    // правка: история → карточка → «Редактировать»
    await nav(page, "История").click();
    await page.locator(".session-item").first().click();
    await page.getByRole("button", { name: "Редактировать", exact: true }).click();
    // в экране правки комнаты нет: ни шапки, ни «Поделиться», ни «Выйти», ни строк напарников
    const edit = page.locator("main");
    await expect(page.getByRole("button", { name: "Сохранить изменения", exact: true })).toBeVisible();
    await expect(page.locator(".room-badge")).toHaveCount(0);
    await expect(page.locator(".live-strip, .live-member")).toHaveCount(0);
    const text = await edit.innerText();
    expect(text).not.toMatch(/Комната|Поделиться|Выйти|участник|Дмитрий|K7M2Q/);
    const before = live.pushed.length;
    await page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true }).fill("90");
    await expect(page.locator(".hud-tonnage-inline")).toContainText("1 935");
    // Проигрываем все таймеры окна за 17 с, включая отложенную отправку и проверку heartbeat.
    await page.clock.runFor(17_000);
    expect(live.pushed.slice(before), "во время правки в комнату ничего не уходило").toEqual([]);
    expect(live.pushed.slice(before).some((s) => s.phase === "idle" && s.tonnageKg === 0)).toBe(false);
    expect(live.room!.members.find((m) => m.isMe)!.state).toMatchObject({ phase: "done", tonnageKg: 1885 });
    // «Сохранить»: итог пересчитан по правке
    await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
    await expect.poll(() => live.pushed.length).toBe(before + 1);
    expect(live.pushed.at(-1)).toMatchObject({ phase: "done", tonnageKg: 1935 });
    await nav(page, "Друзья").click();
    await expect(page.locator("main")).toContainText("Закончил · 1,9 т");
    // новая тренировка в этой же комнате: «Готовится», потом подходы
    await nav(page, "Сегодня").click();
    await startWith(page, BENCH);
    await expect.poll(() => live.pushed.at(-1)?.phase).toBe("idle");
    expect(live.pushed.at(-1)!.tonnageKg).toBe(0);
    await lift(page, 1, "60", "8");
    await expect.poll(() => live.pushed.at(-1)?.phase).toMatch(/lifting|resting/);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  });
}

test("R09-REQ01: в строке участника тоннаж с запятой — «1,2 т», точки нет", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page);
  await liveWithMyState(page);
  await page.reload();
  await nav(page, "Друзья").click();
  const room = page.locator("main");
  await expect(room).toContainText("1,2 т");
  expect(await room.innerText()).not.toMatch(/\d\.\d\s*т/);
  // и в тренировке (полоска напарников над подходами)
  await nav(page, "Сегодня").click();
  await startWith(page, BENCH);
  expect(await page.locator("main").innerText()).not.toMatch(/\d\.\d\s*т/);
});

test("R09-REQ01: правка прошлой тренировки без комнаты — как раньше: «Изменения сохранены»", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page, { workouts: [doneWorkout("Грудь", "2026-11-03", [["bench", 60, 8, 3]])] });
  await nav(page, "История").click();
  await page.locator(".session-item").first().click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await expect(page.locator(".room-badge")).toHaveCount(0);
  await page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true }).fill("62.5");
  await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
  await expect(page.getByText("Изменения сохранены")).toBeVisible();
});

// ───────────── REQ02: чипы снаряда в «Заменить» ─────────────
const EQUIPMENT_CHIPS = [
  ["Гантели", "Гантели"],
  ["Штанга", "Штанга"],
  ["Блок", "Блок / Кроссовер"],
  ["Тренажёр", "Тренажёр"],
  ["Свой вес", "Свой вес"],
] as const;

function equipmentMatches(label: string, expected: string) {
  return label === expected ||
    (label === "Штанга / тренажёр" && (expected === "Штанга" || expected === "Тренажёр"));
}
/** Число из заголовка списка «(N)» и число показанных строк. */
async function shown(dialog: ReturnType<Page["getByRole"]>) {
  const headline = (await dialog.locator(".swap-section-headline").innerText()).replace(/\s+/g, " ");
  const n = Number(/\((\d+)\)/.exec(headline)![1]);
  return { n, rows: await dialog.locator(".swap-card-btn").count(), labels: await dialog.locator(".swap-card-btn .swap-equip-badge").allInnerTexts(), names: await dialog.locator(".swap-card-btn .swap-card-title").allInnerTexts() };
}

for (const size of SIZES) {
  test(`R09-REQ02: чипы снаряда в «Заменить» (жим лёжа) — в чипе ровно строки с этим снарядом, «(N)» = числу строк, сумма не меньше «Все» ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await round01Fixture(page);
    await startWith(page, BENCH);
    const dialog = await openExerciseSwap(page, BENCH);
    const all = await shown(dialog);
    expect(all.n).toBeGreaterThan(0);
    expect(all.rows).toBe(all.n);
    const per: Record<string, Awaited<ReturnType<typeof shown>>> = {};
    for (const [word, label] of EQUIPMENT_CHIPS) {
      const chip = dialog.getByRole("button", { name: word, exact: true });
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      const s = await shown(dialog);
      per[word] = s;
      expect(s.rows, `«${word}»: число в заголовке = числу строк`).toBe(s.n);
      if (s.n === 0) await expect(dialog).toContainText("Нет подходящих вариантов для выбранного снаряда");
      for (const badge of s.labels) expect(equipmentMatches(badge, label), `«${word}»: у строки метка «${badge}»`).toBe(true);
    }
    expect(per["Гантели"].n).toBeGreaterThanOrEqual(2);
    expect(per["Гантели"].names).toEqual(expect.arrayContaining(["Жим гантелей на наклонной 30°", "Жим гантелей лёжа на горизонтальной скамье"]));
    expect(per["Штанга"].names).toContain("Жим штанги на наклонной скамье 30°");
    expect(per["Свой вес"].names).toContain("Отжимания от пола");
    const cable = all.names.filter((_, i) => all.labels[i] === "Блок / Кроссовер");
    expect(per["Блок"].names).toEqual(expect.arrayContaining(cable));
    const union = new Set(Object.values(per).flatMap(({ names }) => names));
    expect([...union]).toEqual(expect.arrayContaining(all.names));
    const allEquipment = dialog.getByRole("button", { name: "Все", exact: true });
    await allEquipment.click();
    expect(await shown(dialog)).toEqual(all);
    // поиск «жим» + чипы
    await dialog.getByRole("searchbox").fill("жим");
    await expect(dialog.locator(".swap-section-headline")).toContainText("Результаты поиска");
    const search = await shown(dialog);
    expect(search.n).toBeGreaterThan(0);
    expect(search.rows).toBe(search.n);
    for (const word of ["Гантели", "Штанга"]) {
      await dialog.getByRole("button", { name: word, exact: true }).click();
      const s = await shown(dialog);
      expect(s.n, `«жим» + «${word}»`).toBeGreaterThan(0);
      expect(s.rows).toBe(s.n);
      for (const label of s.labels) expect(equipmentMatches(label, word)).toBe(true);
    }
    await allEquipment.click();
    expect(await shown(dialog)).toEqual(search);
    await dialog.getByRole("button", { name: "Очистить", exact: true }).click();
    expect(await shown(dialog)).toEqual(all);
    // цели касания и текст внутри плашек
    expect(await smallInDialog(page), "окно без поиска").toEqual([]);
    await dialog.getByRole("searchbox").fill("жим");
    expect(await smallInDialog(page), "окно с поиском").toEqual([]);
    expect((await clipped(page, "dialog[open]")).wide).toEqual([]);
  });
}

test("R09-REQ02: выбор строки при включённом чипе заменяет упражнение так же, как без чипа", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page);
  await startWith(page, BENCH);
  const dialog = await openExerciseSwap(page, BENCH);
  await dialog.getByRole("button", { name: "Гантели", exact: true }).click();
  await dialog.getByRole("button", { name: /^Жим гантелей лёжа на горизонтальной скамье/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Заменено: вес и отметки не перенесены — другое упражнение")).toBeVisible();
  await expect(page.getByLabel("Жим гантелей лёжа на горизонтальной скамье, подход 1, вес", { exact: true })).toBeVisible();
});

test("R09-REQ02: «текст шире плашки» в окне «Заменить» — 0 на 320", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page);
  await startWith(page, BENCH);
  const dialog = await openExerciseSwap(page, BENCH);
  expect((await clipped(page, "dialog[open]")).wide).toEqual([]);
  await dialog.getByRole("searchbox").fill("жим");
  expect((await clipped(page, "dialog[open]")).wide).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

// ───────────── REQ03: «Эта тренировка уже сохранена в другом окне» ─────────────
const CONFLICT = "Эта тренировка уже сохранена в другом окне";
/**
 * Две вкладки одного человека: в «другом окне» подходы 1 и 2 по 70 × 8 уже сохранены, здесь — подходы 1 и 3 по 60 × 8.
 * Первая отправка получает 409 с тем, что сохранено «там»; сохранённая запись попадает в список сервера.
 */
async function twoTabs(page: Page) {
  const f = await round01Fixture(page);
  let first = true;
  await page.route("**/api/workouts", (route) => {
    if (route.request().method() !== "PUT" || !first) return route.fallback();
    first = false;
    const current: Workout = structuredClone(route.request().postDataJSON());
    current.exercises[0].sets.forEach((s, i) => Object.assign(s, { weight: 70, reps: 8, done: i < 2 }));
    f.workouts.unshift({ ...current, revision: 2 });
    return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Тренировка изменена на другом устройстве", current: { ...current, revision: 2 } }) });
  });
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  await lift(page, 3, "60", "8");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: CONFLICT, exact: true });
  await expect(dialog).toBeVisible();
  return { f, dialog };
}

for (const size of SIZES3) {
  test(`R09-REQ03: две вкладки — окно человеческим языком, по два числа для каждой записи, всё внутри окна ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const { dialog } = await twoTabs(page);
    const text = (await dialog.innerText()).replace(/\s+/g, " ");
    expect(text, "слова из прежнего окна").not.toMatch(/версия|версии|версию|черновик|сервер|поверх/i);
    expect(text).toMatch(/Сохранено 2 подх\. · 1\s120 кг/);
    expect(text).toMatch(/Здесь 2 подх\. · 960 кг/);
    for (const label of ["Оставить сохранённую, мою не сохранять", "Сохранить мою отдельной тренировкой", "Скачать мою в файл"]) await expect(dialog.getByRole("button", { name: label })).toBeVisible();
    // «моя» — то же, что на экране первой вкладки
    await expect(page.locator(".workout-live-hud")).toContainText("2");
    await expect(page.locator(".hud-tonnage-inline b")).toContainText("960");
    // всё внутри окна: right ≤ ширина окна − 8, текст переносится
    const box = (await dialog.boundingBox())!;
    const items = await dialog.locator("button, a").evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { text: ((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").trim().slice(0, 40), left: r.left, right: r.right, height: r.height, wide: el.scrollWidth > el.clientWidth + 1 };
    }));
    for (const it of items) {
      expect(it.right, `«${it.text}» выходит за правый край окна`).toBeLessThanOrEqual(box.x + box.width - 8);
      expect(it.left, `«${it.text}» выходит за левый край окна`).toBeGreaterThanOrEqual(box.x + 8);
      expect(it.wide, `«${it.text}»: текст шире плашки`).toBe(false);
    }
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await smallInDialog(page), "цели меньше 44 px").toEqual([]);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  });
}

test("R09-REQ03: «Сохранить мою отдельной тренировкой» — копия с моими подходами, сообщение прежнее, в истории две записи, не больше", async ({ page }) => {
  test.setTimeout(120_000);
  const { f, dialog } = await twoTabs(page);
  await dialog.getByRole("button", { name: "Сохранить мою отдельной тренировкой", exact: true }).click();
  await expect(page.getByText("Отдельный черновик готов. Сохрани его, когда проверишь.")).toBeVisible();
  await expect(page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toHaveValue("60");
  await expect(page.getByLabel(`${BENCH}, подход 3, вес`, { exact: true })).toHaveValue("60");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  expect(f.workouts.length).toBe(2);
  await page.reload();
  await nav(page, "История").click();
  await expect(page.locator(".session-item")).toHaveCount(2);
});

test("R09-REQ03: «Оставить сохранённую, мою не сохранять» открывает сохранённую запись; «Скачать мою в файл» отдаёт файл", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await twoTabs(page);
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Скачать мою в файл", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("tyaga-draft.json");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Оставить сохранённую, мою не сохранять", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toHaveValue("70");
  await expect(page.getByLabel(`${BENCH}, подход 3, вес`, { exact: true })).toHaveValue("70");
});

// ───────────── REQ04: таймер отдыха на 320 ─────────────
const REST_SIZES = [{ width: 320, height: 640 }, { width: 360, height: 800 }, { width: 390, height: 844 }];
for (const size of REST_SIZES) {
  test(`R09-REQ04: таймер отдыха — цифры целиком, кнопки не меньше 44 px, текст не шире плашки ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await round01Fixture(page);
    await startWith(page, BENCH);
    await lift(page, 1, "60", "8");
    const bar = page.locator(".rest-bar");
    await expect(bar).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe("loaded");
    const digits = bar.locator(".rest-digits");
    const measure = (checkWidest = false) => bar.evaluate((el, withWidest) => {
      const digits = el.querySelector(".rest-digits")!;
      const minus = el.querySelector('[aria-label="Минус 15 секунд"]')!;
      const range = document.createRange();
      range.selectNodeContents(digits);
      const text = digits.textContent ?? "";
      const result = {
        scroll: digits.scrollWidth, client: digits.clientWidth,
        textRight: range.getBoundingClientRect().right, minusLeft: minus.getBoundingClientRect().left,
        text, widest: null as { scroll: number; client: number } | null,
      };
      if (withWidest) {
        // «08:88» — широкая комбинация цифр с табличным начертанием.
        digits.textContent = "08:88";
        result.widest = { scroll: digits.scrollWidth, client: digits.clientWidth };
        digits.textContent = text;
      }
      return result;
    }, checkWidest, { timeout: 5000 });
    const first = await measure();
    expect(first.text).toMatch(/^\d{2}:\d{2}$/);
    expect(first.scroll, `«${first.text}»: содержимое ${first.scroll} px в блоке ${first.client} px`).toBeLessThanOrEqual(first.client);
    expect(first.textRight, "последняя цифра правее левого края «−15»").toBeLessThanOrEqual(first.minusLeft);
    if (size.width === 360) expect(first.client).toBeGreaterThanOrEqual(102);
    if (size.width === 390) expect(first.client).toBeGreaterThanOrEqual(132);
    // три «+15»: цифры по-прежнему целиком
    for (let i = 0; i < 3; i++) await bar.getByRole("button", { name: "Плюс 15 секунд" }).click();
    // Время в фикстуре фиксировано: ждём обновлённый таймер до измерения.
    const [minutes, seconds] = first.text.split(":").map(Number);
    const extended = minutes * 60 + seconds + 45;
    await expect(digits).toHaveText(`${String(Math.floor(extended / 60)).padStart(2, "0")}:${String(extended % 60).padStart(2, "0")}`);
    const grown = await measure(true);
    expect(grown.text).not.toBe(first.text);
    expect(grown.scroll).toBeLessThanOrEqual(grown.client);
    expect(grown.widest!.scroll, "«08:88»").toBeLessThanOrEqual(grown.widest!.client);
    for (const name of ["Минус 15 секунд", "Плюс 15 секунд", /^(Приостановить|Продолжить) таймер$/, "Пропустить отдых"]) {
      const b = (await bar.getByRole("button", { name }).boundingBox())!;
      expect(b.width, `${name}`).toBeGreaterThanOrEqual(43.99);
      expect(b.height, `${name}`).toBeGreaterThanOrEqual(43.99);
    }
    expect((await clipped(page, ".rest-bar")).wide).toEqual([]);
    expect((await clipped(page, "main")).wide).toEqual([]);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  });
}

// ───────────── Доработка 1 ─────────────
// QA-R09-01: две тренировки за один день
test("R09-QA-01: правка более ранней тренировки того же дня комнату не трогает; правка завершённой в комнате шлёт ровно один итог; правка другого дня — ничего", async ({ page }) => {
  test.setTimeout(150_000);
  await round01Fixture(page, { workouts: [doneWorkout("Утро", "2026-11-10", [["bench", 50, 10, 1]]), doneWorkout("Прошлая", "2026-11-03", [["bench", 60, 8, 3]])] });
  const live = await liveWithMyState(page);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "100", "10");
  await lift(page, 2, "100", "10");
  await lift(page, 3, "100", "10");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await expect.poll(() => live.pushed.at(-1)?.phase).toBe("done");
  expect(live.pushed.at(-1)!.tonnageKg).toBe(3000);
  const edit = async (card: string, kg: string) => {
    await nav(page, "История").click();
    await page.locator(".session-item").filter({ hasText: card }).first().click();
    await page.getByRole("button", { name: "Редактировать", exact: true }).click();
    await page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true }).fill(kg);
    await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
    await expect(page.getByText("Изменения сохранены")).toBeVisible();
  };
  const before = live.pushed.length;
  await edit("Утро", "95"); // более ранняя запись того же дня
  await edit("Прошлая", "65"); // другой день
  await page.waitForTimeout(2500);
  expect(live.pushed.length, "правка чужих записей не шлёт в комнату").toBe(before);
  expect(live.room!.members.find((m) => m.isMe)!.state).toMatchObject({ phase: "done", tonnageKg: 3000 });
  await edit("Новая тренировка", "110"); // завершённая в комнате
  await expect.poll(() => live.pushed.length).toBe(before + 1);
  expect(live.pushed.at(-1)).toMatchObject({ phase: "done", tonnageKg: 3100 });
  await page.waitForTimeout(2500);
  expect(live.pushed.length).toBe(before + 1);
});

// QA-R09-02: вторая вкладка со старым черновиком
test("R09-QA-02: вкладка со старым черновиком после «Завершить» в другой вкладке молчит — «Закончил» у напарника остаётся", async ({ page, context }) => {
  test.setTimeout(150_000);
  await round01Fixture(page);
  const live = await liveWithMyState(page);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "80", "5");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  // вторая вкладка того же браузера продолжает тот же черновик
  const tab2 = await context.newPage();
  await tab2.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(tab2);
  await liveWithMyState(tab2, { left: 0 }, live);
  await tab2.reload();
  await tab2.getByRole("button", { name: /Продолжить тренировку/ }).first().click();
  await expect(tab2.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toBeVisible();
  // вкладка 1 заканчивает тренировку
  await page.bringToFront();
  await lift(page, 2, "80", "5");
  await lift(page, 3, "80", "5");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await expect.poll(() => live.pushed.at(-1)?.phase).toBe("done");
  const done = live.pushed.length;
  // вкладка 2 устарела: с R11-REQ02 она сама убирает закончившийся черновик (подходов в ней больше нет) и комнате ничего не шлёт
  await tab2.bringToFront();
  await expect(tab2.getByLabel(`${BENCH}, подход 2, вес`, { exact: true })).toHaveCount(0);
  await expect(tab2.getByRole("button", { name: /Продолжить тренировку/ })).toHaveCount(0);
  await tab2.waitForTimeout(3000);
  expect(live.pushed.length, "устаревшая вкладка отправила состояние").toBe(done);
  expect(live.room!.members.find((m) => m.isMe)!.state?.phase).toBe("done");
});

// QA-R09-03: чип «Блок»
test("R09-QA-03: «Блок» для кроссовера — строки с блоками и кроссоверами, число в скобках = числу строк, чип нажат (aria-pressed)", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page);
  await startWith(page, "Сведение рук в кроссовере");
  const dialog = await openExerciseSwap(page, "Сведение рук в кроссовере");
  const chip = dialog.getByRole("button", { name: "Блок", exact: true });
  await expect(chip).toHaveAttribute("aria-pressed", "false");
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const s = await shown(dialog);
  expect(s.n).toBeGreaterThan(0);
  expect(s.rows).toBe(s.n);
  for (const label of s.labels) expect(label).toBe("Блок / Кроссовер");
  await dialog.getByRole("searchbox").fill("блок");
  const found = await shown(dialog);
  expect(found.n).toBeGreaterThan(0);
  expect(found.rows).toBe(found.n);
  for (const label of found.labels) expect(label).toBe("Блок / Кроссовер");
});

// QA-R09-08 / 09: вкладки одного браузера делят ключ черновика
async function staleTab(page: Page, context: BrowserContext, live: LiveMock) {
  const tab2 = await context.newPage();
  await tab2.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(tab2);
  await liveWithMyState(tab2, { left: 0 }, live);
  await tab2.reload();
  await tab2.getByRole("button", { name: /Продолжить тренировку/ }).first().click();
  await expect(tab2.getByLabel(`${BENCH}, подход 1, вес`, { exact: true })).toBeVisible();
  await page.bringToFront();
  return tab2;
}

test("R09-QA-08: «Отмена» устаревшего черновика во вкладке 2 не глушит новую тренировку во вкладке 1", async ({ page, context }) => {
  test.setTimeout(150_000);
  await round01Fixture(page);
  const live = await liveWithMyState(page);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "80", "5");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  const tab2 = await staleTab(page, context, live);
  // вкладка 1 заканчивает X и сразу начинает новую тренировку Y
  await lift(page, 2, "80", "5");
  await lift(page, 3, "80", "5");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await expect.poll(() => live.pushed.at(-1)?.phase).toBe("done");
  await nav(page, "Сегодня").click();
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  // вкладка 2 (устаревший X): с R11-REQ02 она убрала X сама и видит новую тренировку Y как идущую — отменять в ней нечего чужое
  await tab2.bringToFront();
  await expect(tab2.getByRole("heading", { name: "Сегодня", exact: true })).toBeVisible();
  await expect(tab2.getByRole("button", { name: /Продолжить тренировку/ }).first()).toBeVisible();
  await tab2.waitForTimeout(1500);
  // вкладка 1 продолжает: ✓ 2 и ✓ 3 доходят до комнаты
  await page.bringToFront();
  await lift(page, 2, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone, { timeout: 10_000 }).toBe(2);
  await lift(page, 3, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone, { timeout: 10_000 }).toBe(3);
  expect(live.room!.members.find((m) => m.isMe)!.state).toMatchObject({ setsDone: 3 });
  // черновик Y на месте: перезагрузка предлагает продолжить именно его
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("tyaga-draft-account:")).map(([, v]) => JSON.parse(v).workout.exercises[0].sets.filter((s: { done: boolean }) => s.done).length));
  expect(stored).toEqual([3]);
});

test("R09-QA-09: ✓ в устаревшей вкладке не возвращает закончившийся черновик — после перезагрузки вкладки 1 «Закончил» остаётся", async ({ page, context }) => {
  test.setTimeout(150_000);
  await round01Fixture(page);
  const live = await liveWithMyState(page);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "80", "5");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  const tab2 = await staleTab(page, context, live);
  await lift(page, 2, "80", "5");
  await lift(page, 3, "80", "5");
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await expect.poll(() => live.pushed.at(-1)?.phase).toBe("done");
  const done = live.pushed.length;
  await tab2.bringToFront();
  // с R11-REQ02 устаревшая вкладка убирает закончившийся черновик сама: отмечать в ней нечего, ключ не возвращается
  await expect(tab2.getByLabel(`${BENCH}, подход 2, вес`, { exact: true })).toHaveCount(0);
  await tab2.waitForTimeout(2500);
  const keys = await tab2.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("tyaga-draft-account:")));
  expect(keys, "устаревшая вкладка записала закончившийся черновик обратно").toEqual([]);
  // перезагрузка вкладки 1: «Продолжить тренировку» не предлагается, комната по-прежнему «Закончил»
  await page.bringToFront();
  await page.reload();
  await expect(page.getByRole("button", { name: /Продолжить тренировку/ })).toHaveCount(0);
  await page.waitForTimeout(3000);
  expect(live.pushed.length, "после перезагрузки в комнату ушло состояние").toBe(done);
  expect(live.room!.members.find((m) => m.isMe)!.state?.phase).toBe("done");
});

// QA-R09-05 / 06: окно расхождения при правке сохранённой записи
async function editConflict(page: Page, kind: "saved" | "deleted") {
  const f = await round01Fixture(page, { workouts: [doneWorkout("Конфликт", "2026-11-03", [["bench", 60, 8, 3]])] });
  const id = f.workouts[0].id;
  let first = true;
  await page.route("**/api/workouts", (route) => {
    if (route.request().method() !== "PUT" || !first) return route.fallback();
    first = false;
    f.workouts.splice(0, f.workouts.length, ...(kind === "saved" ? [{ ...f.workouts[0], exercises: f.workouts[0].exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, weight: 70 })) })), revision: 2 }] : []));
    return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Тренировка изменена на другом устройстве", current: kind === "saved" ? f.workouts[0] : null }) });
  });
  await nav(page, "История").click();
  await page.locator(".session-item").first().click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true }).fill("65");
  await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: kind === "saved" ? CONFLICT : "Эта тренировка удалена в другом окне", exact: true });
  await expect(dialog).toBeVisible();
  return { f, id, dialog };
}

test("R09-QA-06: «удалена в другом окне» — подпись без «двух записей», после копии в «Истории» одна запись без призрака", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await editConflict(page, "deleted");
  const text = await dialog.innerText();
  expect(text).not.toMatch(/две записи/);
  expect(text).toMatch(/в истории останется только она/);
  await dialog.getByRole("button", { name: "Сохранить мою отдельной тренировкой", exact: true }).click();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await nav(page, "История").click();
  await expect(page.locator(".session-item")).toHaveCount(1);
  await expect(page.locator(".session-item").first()).toContainText("копия");
});

test("R09-QA-06: «сохранена в другом окне» — после копии в «Истории» сохранённая запись и копия сразу, без перезагрузки", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await editConflict(page, "saved");
  expect(await dialog.innerText()).toMatch(/две записи/);
  await dialog.getByRole("button", { name: "Сохранить мою отдельной тренировкой", exact: true }).click();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("button", { name: "Завершить тренировку", exact: true })).toHaveCount(0);
  await nav(page, "История").click();
  const cards = page.getByTestId("session-item");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Конфликт (копия)" })).toBeVisible();
  // Проверяем тоннаж именно у серверной записи: 3 × 70 × 8 = 1 680 кг ≈ 1,7 т.
  const original = cards.filter({ has: page.getByRole("heading", { name: "Конфликт", exact: true }) });
  await expect(original).toContainText("1,7 т");
});
