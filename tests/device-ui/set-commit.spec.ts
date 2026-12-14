import type { Page } from "@playwright/test";
import type { Draft } from "../../src/lib/draft";
import { expect, test } from "./device";

const bench = "Жим штанги лёжа";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, n: number, kind: string) => page.getByLabel(`${bench}, подход ${n}, ${kind}`, { exact: true });
const mark = (page: Page) => button(page, `Отметить выполненным: ${bench}, подход 1`);
const timer = (page: Page) => page.getByRole("region", { name: "Таймер отдыха" });
const stored = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((key) => key.startsWith("tyaga-draft-account:"))!;
  return JSON.parse(localStorage.getItem(key)!) as Draft;
});

async function prepare(page: Page) {
  await page.goto("/");
  await button(page, "Начать тренировку").first().tap();
  await button(page, `Добавить ${bench}`).tap();
  await button(page, "Готово").tap();
  await field(page, 1, "вес").fill("72.5");
  await field(page, 1, "повторы").fill("8");
  await field(page, 1, "RIR").fill("2");
  await field(page, 1, "RIR").blur();
  await expect.poll(async () => (await stored(page)).workout.exercises[0].sets[0].rir).toBe(2);
}

for (const mode of ["зал", "список", "клавиатура"]) {
  test(`✓ (${mode}): сначала запись, при отказе та же строка без отдыха, затем один успешный повтор`, async ({ page }) => {
    await prepare(page);
    if (mode === "список") await button(page, "Весь список").tap();
    const before = await stored(page);
    const [first, second] = before.workout.exercises[0].sets;
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && key.startsWith("tyaga-draft-account:")) {
          const incoming = JSON.parse(value) as Draft;
          const old = JSON.parse(this.getItem(key)!) as Draft;
          if (incoming.workout.exercises[0]?.sets[0].done && !old.workout.exercises[0].sets[0].done) {
            // Inspect the actual DOM *inside* the storage call, not after React effects have run.
            const probes = JSON.parse(sessionStorage.getItem("mark-probes") ?? "[]");
            probes.push({
              check: document.querySelector('[aria-label="Отметить выполненным: Жим штанги лёжа, подход 1"]')?.getAttribute("aria-pressed"),
              timer: !!document.querySelector('[aria-label="Таймер отдыха"]'),
              source: incoming.restSourceSetId,
              until: incoming.restUntil,
            });
            write.call(sessionStorage, "mark-probes", JSON.stringify(probes));
            if (probes.length === 1) throw new DOMException("No space", "QuotaExceededError");
          }
        }
        write.call(this, key, value);
      };
    });
    if (mode === "клавиатура") {
      await field(page, 1, "RIR").tap();
      const strip = page.getByRole("group", { name: "Ввод подхода" });
      await strip.getByRole("button", { name: "Записать подход" }).tap();
      await expect(strip).toBeVisible();
    } else await mark(page).tap();
    const retry = button(page, "Повторить запись подхода");
    await expect(retry).toBeVisible();
    await expect(button(page, "Скачать черновик")).toBeVisible();
    await expect(mark(page)).toHaveAttribute("aria-pressed", "false");
    await expect(field(page, 1, "вес")).toHaveValue("72.5");
    await expect(field(page, 1, "повторы")).toHaveValue("8");
    await expect(field(page, 1, "RIR")).toHaveValue("2");
    if (mode !== "список") await expect(field(page, 2, "вес")).toHaveCount(0);
    await expect(timer(page)).toHaveCount(0);
    const failed = await stored(page);
    expect(failed.workout).toEqual(before.workout);
    expect(failed.restUntil).toBeNull();
    await retry.tap();
    await expect(retry).toHaveCount(0);
    await expect(timer(page)).toBeVisible();
    await expect(field(page, 2, "вес")).toBeVisible();
    const after = await stored(page);
    expect(after.workout.exercises[0].sets.filter(s => s.done)).toEqual([{ ...first, done: true }]);
    expect(after.restSourceSetId).toBe(first.id);
    expect(after.restFocus?.setId).toBe(second.id);
    expect(after.restUntil).not.toBeNull();
    const probes = await page.evaluate(() => JSON.parse(sessionStorage.getItem("mark-probes")!));
    expect(probes).toEqual([
      { check: "false", timer: false, source: first.id, until: expect.any(Number) },
      { check: "false", timer: false, source: first.id, until: after.restUntil },
    ]);
    await page.reload();
    await button(page, "Продолжить тренировку").first().tap();
    await expect(timer(page)).toBeVisible();
    const restored = await stored(page);
    expect(restored.restUntil).toBe(after.restUntil);
    expect(restored.workout.exercises[0].sets).toEqual(after.workout.exercises[0].sets);
  });
}

test("✓: запоздалый клик после смены владельца не меняет чужую строку или таймер", async ({ page }) => {
  await prepare(page);
  // No storage event: this window still believes it owns the rendered row.
  const other = await mark(page).evaluate((el) => {
    const key = Object.keys(localStorage).find((key) => key.startsWith("tyaga-draft-account:"))!;
    const next = JSON.parse(localStorage.getItem(key)!) as Draft;
    next.owner = "other-window";
    next.claim = next.claim! + 1;
    next.workout.exercises[0].sets[0].weight = 90;
    localStorage.setItem(key, JSON.stringify(next));
    (el as HTMLButtonElement).click();
    return next;
  });
  await expect(button(page, "Продолжить здесь")).toBeVisible();
  await expect(timer(page)).toHaveCount(0);
  await expect(button(page, "Повторить запись подхода")).toHaveCount(0);
  expect(await stored(page)).toEqual(other);
});
