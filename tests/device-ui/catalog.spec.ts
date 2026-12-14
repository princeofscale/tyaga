import type { Locator } from "@playwright/test";
import type { Draft } from "../../src/lib/draft";
import { beginSession, expect, test } from "./device";

async function reachable(button: Locator) {
  await expect(button).toBeVisible();
  await expect.poll(() => button.evaluate((el) => {
    const { left, top, width, height, bottom, right } = el.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return width >= 44 && height >= 44 && left >= 0 && top >= 0 && bottom <= innerHeight && right <= innerWidth && el.contains(hit);
  }), { timeout: 2000 }).toBe(true);
}

for (const [width, height, font] of [[320, 360, 100], [390, 430, 150]]) {
  test(`При открытой клавиатуре видны поиск и добавление без прокрутки: ${width}px, ${font}%`, async ({ page }) => {
    await page.setViewportSize({ width, height: height + 290 });
    await page.goto("/");
    await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; }, font);
    await page.getByRole("button", { name: "Начать тренировку", exact: true }).first().tap();
    const dialog = page.getByRole("dialog", { name: "Добавить упражнения" });
    const search = dialog.getByRole("searchbox");
    await search.waitFor();
    const list = dialog.locator(".exlib-screen");
    await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
    await reachable(search);
    await search.tap();
    await page.setViewportSize({ width, height });
    await search.fill("гипер");
    const add = dialog.getByRole("button", { name: "Добавить Гиперэкстензия", exact: true });
    await reachable(dialog.getByRole("button", { name: "Очистить поиск" }));
    await reachable(add);
    await search.press("Enter");
    await expect(search).not.toBeFocused();
    await expect(add).toBeEnabled();
    await page.setViewportSize({ width, height: height + 290 });
    await add.tap();
    const undo = dialog.getByRole("button", { name: "Отменить добавление: Гиперэкстензия", exact: true });
    await reachable(undo);
    await expect(undo).toHaveText("Отменить");
    await expect(undo).toBeEnabled();
    await expect(dialog.getByText("В тренировке: 1 из 30")).toBeVisible();
    await reachable(dialog.getByRole("button", { name: "Готово", exact: true }));
    const toggle = dialog.getByRole("button", { name: /^Каталог и фильтры:/ });
    await toggle.tap();
    await expect(dialog.getByRole("group", { name: "Каталог упражнений" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Фильтры/ })).toBeVisible();
    await toggle.tap();
    await expect(search).toHaveValue("гипер");
    await reachable(undo);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await undo.tap();
    await expect(dialog.getByText("В тренировке: 0 из 30")).toBeVisible();
    await expect(search).toHaveValue("гипер");
    await expect(undo).toHaveCount(0);
    await expect(add).toBeEnabled();
  });
}

test("Отмена в каталоге сохраняет остальные добавления, старые подходы и текущий отдых", async ({ page }) => {
  await beginSession(page);
  const picker = page.getByRole("dialog", { name: "Добавить упражнения" });
  const search = picker.getByRole("searchbox");
  const button = (name: string) => picker.getByRole("button", { name, exact: true });
  const open = page.getByRole("button", { name: "Добавить упражнение", exact: true });
  const readDraft = () => page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("tyaga-draft-account:"))!;
    return JSON.parse(localStorage.getItem(key)!) as Draft;
  });
  await open.tap();
  await expect(picker).toBeVisible();
  const initial = await readDraft();
  expect(initial.workout.exercises[0].sets[0].done).toBe(true);
  expect(initial.restUntil).not.toBeNull();
  const back = "Гиперэкстензия с весом";
  const press = "Французский жим в блоке";
  for (const name of [back, press]) {
    await search.fill(name);
    await button(`Добавить ${name}`).tap();
    await expect(button(`Отменить добавление: ${name}`)).toBeEnabled();
  }
  await expect(picker.getByText("В тренировке: 3 из 30")).toBeVisible();
  await search.fill(back);
  await button(`Отменить добавление: ${back}`).tap();
  await expect(picker.getByText("В тренировке: 2 из 30")).toBeVisible();
  await expect(button(`Добавить ${back}`)).toBeEnabled();
  await search.fill(press);
  await expect(button(`Отменить добавление: ${press}`)).toBeEnabled();
  await button("Готово").tap();

  await open.tap();
  for (const name of ["Жим штанги лёжа", press]) {
    await search.fill(name);
    await expect(button(`Уже добавлено: ${name}`)).toBeDisabled();
    await expect(button(`Отменить добавление: ${name}`)).toHaveCount(0);
  }
  await button("Готово").tap();
  const current = await readDraft();
  expect(current.workout.id).toBe(initial.workout.id);
  expect(current.startedAt).toBe(initial.startedAt);
  expect(current.restUntil).toBe(initial.restUntil);
  expect(current.restSourceSetId).toBe(initial.restSourceSetId);
  expect(current.restFocus).toEqual(initial.restFocus);
  expect(current.workout.exercises).toEqual([initial.workout.exercises[0], expect.objectContaining({ exerciseId: "french-press-cable" })]);
});

test("От поиска до журнала: дополнительный груз и стек не смешиваются с весом тела и 1ПМ", async ({ page }) => {
  const back = "Гиперэкстензия с весом";
  const press = "Французский жим в блоке";
  const tap = (name: string) => page.getByRole("button", { name, exact: true }).first().tap();
  const picker = page.getByRole("dialog", { name: "Добавить упражнения" });
  const search = picker.getByRole("searchbox");
  await page.goto("/");
  await tap("Начать тренировку");
  for (const [q, name, label] of [["гипер с блином", back, "Доп. вес"], ["французский жим на блоке", press, "Стек"]]) {
    await search.fill(q);
    const card = picker.getByRole("article").first();
    await expect(card).toContainText(label);
    const add = card.getByRole("button", { name: `Добавить ${name}`, exact: true });
    await reachable(add);
    await add.tap();
    const undo = card.getByRole("button", { name: `Отменить добавление: ${name}`, exact: true });
    await reachable(undo);
    await expect(undo).toBeEnabled();
  }
  await expect(picker.getByText("В тренировке: 2 из 30")).toBeVisible();
  await tap("Готово");
  const record = async (name: string, weight: string, reps: string) => {
    const field = (kind: string) => page.getByLabel(`${name}, подход 1, ${kind}`, { exact: true });
    await field("вес").fill(weight);
    await field("повторы").fill(reps);
    await field("повторы").blur();
    await tap(`Отметить выполненным: ${name}, подход 1`);
  };
  await record(back, "15", "10");
  await tap("Пропустить отдых");
  const exercises = page.getByRole("navigation", { name: "Упражнения тренировки" });
  await exercises.getByRole("button", { name: "Упражнения", exact: true }).tap();
  await exercises.getByRole("button", { name: press, exact: true }).tap();
  await record(press, "25", "8");
  await tap("Завершить тренировку");
  await expect(page.getByText("Тренировка сохранена", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Сегодня", exact: true })).toBeVisible();
  const rows = await page.evaluate(async () => {
    const journal = await (await fetch("/api/data")).json() as { workouts: { exercises: unknown[] }[] };
    return journal.workouts[0].exercises;
  });
  expect(rows).toMatchObject([
    { exerciseId: "back-extension-weighted", sets: expect.arrayContaining([expect.objectContaining({ done: true, weight: 15, reps: 10 })]) },
    { exerciseId: "french-press-cable", sets: expect.arrayContaining([expect.objectContaining({ done: true, weight: 25, reps: 8 })]) },
  ]);
  await tap("Начать тренировку");
  for (const [name, load] of [[back, "+15 кг × 10"], [press, "25 кг × 8"]]) {
    await search.fill(name);
    const first = picker.getByRole("article").first();
    await expect(first).toContainText(load);
    await expect(first).not.toContainText("1ПМ");
  }
});
