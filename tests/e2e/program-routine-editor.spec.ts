import { expect, test, type Page } from "@playwright/test";
import { exerciseCatalog, makeWorkout } from "../../src/lib/model";
import type { Routine } from "../../src/lib/types";
import { nav, round01Fixture } from "./fixtures/round01";

const names = { bench: "Жим штанги лёжа", squat: "Приседания со штангой", rdl: "Румынская тяга со штангой" };
const fixture: Routine = {
  id: "program-editor-test",
  name: "Верх тела",
  notes: "",
  days: [0, 2, 4],
  exercises: makeWorkout(["bench", "squat", "rdl", "ohp", "lateral", "curl"]).exercises,
  restSeconds: 90,
  progression: "repeat",
  repMin: 8,
  repMax: 12,
  incrementKg: 2.5,
  revision: 1,
};
const create = (page: Page) => page.getByRole("button", { name: "Создать программу", exact: true });
const edit = (page: Page) => page.getByRole("button", { name: /Редактировать программу Верх тела/ });
const add = (page: Page) => page.getByRole("button", { name: "Добавить упражнение в программу", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Сохранить программу", exact: true });
const prompt = (page: Page) => page.getByRole("dialog", { name: "Сохранить программу?", exact: true });

test("длинная программа на телефоне: действия под рукой, порядок с клавиатуры, возврат без дубликатов", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await round01Fixture(page, { routines: [fixture] });
  const writes: Routine[] = [];
  await page.route("**/api/routines", (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const routine = route.request().postDataJSON() as Routine;
    writes.push(routine);
    return route.fulfill({ json: { routine: { ...routine, revision: routine.revision + 1 } } });
  });
  await nav(page, "Программы").click();
  await edit(page).click();
  const dialog = page.getByRole("dialog", { name: "Редактировать программу", exact: true });
  const days = dialog.getByRole("group", { name: "Тренировочные дни", exact: true }).getByRole("button");
  const cards = dialog.locator(".routine-editor-exercise");
  await expect(cards).toHaveCount(6);
  await expect(dialog.getByText("Нет несохранённых правок", { exact: true })).toBeVisible();
  for (const button of await days.all()) {
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  expect(await add(page).evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(1);
  const initialSave = (await save(page).boundingBox())!;
  expect(initialSave.y).toBeGreaterThan(0);
  expect(initialSave.y + initialSave.height).toBeLessThanOrEqual(800);

  const up = dialog.getByRole("button", { name: `Выше: ${names.rdl}`, exact: true });
  await up.focus();
  await page.keyboard.press("Enter");
  await expect(cards.nth(1).locator("h3")).toHaveText(names.rdl);
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cards.first().locator("h3")).toHaveText(names.rdl);
  await expect(dialog.getByRole("button", { name: `Ниже: ${names.rdl}`, exact: true })).toBeFocused();
  await expect(dialog.getByText("Есть несохранённые правки", { exact: true })).toBeVisible();

  await cards.first().getByRole("button", { name: `Убрать из программы ${names.rdl}`, exact: true }).click();
  await expect(cards).toHaveCount(5);
  const undo = dialog.getByRole("button", { name: "Отменить", exact: true });
  await expect(undo).toBeFocused();
  const undoBox = (await undo.boundingBox())!;
  expect(undoBox.y + undoBox.height).toBeLessThanOrEqual(800);
  await undo.press("Enter");
  await expect(cards.first().locator("h3")).toHaveText(names.rdl);
  await expect(cards.first().locator("h3")).toBeFocused();

  await cards.first().getByRole("button", { name: `Убрать из программы ${names.rdl}`, exact: true }).click();
  await add(page).click();
  await page.getByRole("button", { name: `Добавить ${names.rdl}`, exact: true }).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(cards).toHaveCount(6);
  await expect(undo).toHaveCount(0);
  expect((await save(page).boundingBox())!.y).toBeLessThan(800);
  await save(page).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].exercises.map((entry) => entry.exerciseId)).toEqual(["bench", "squat", "ohp", "lateral", "curl", "rdl"]);
});

test("черновик защищён при выходе, а подтверждение возвращает фокус", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await round01Fixture(page);
  await nav(page, "Программы").click();
  await create(page).click();
  const editor = page.getByRole("dialog", { name: "Новая программа", exact: true });
  const name = editor.getByLabel("Название программы");
  await name.fill("Мой новый план");
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);

  await page.keyboard.press("Escape");
  await expect(prompt(page)).toBeVisible();
  await prompt(page).getByRole("button", { name: "Продолжить правку", exact: true }).click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(name).toHaveValue("Мой новый план");
  await expect(name).toBeFocused();

  await page.keyboard.press("Escape");
  await prompt(page).getByRole("button", { name: "Не сохранять", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(create(page)).toBeFocused();
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
});

test("сохранение при закрытии проверяет поля, а не отправляет неполный план", async ({ page }) => {
  await round01Fixture(page);
  const writes: Routine[] = [];
  await page.route("**/api/routines", (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const routine = route.request().postDataJSON() as Routine;
    writes.push(routine);
    return route.fulfill({ json: { routine: { ...routine, revision: 1 } } });
  });
  await nav(page, "Программы").click();
  await create(page).click();
  const editor = page.getByRole("dialog", { name: "Новая программа", exact: true });
  await add(page).click();
  await page.getByRole("button", { name: `Добавить ${names.bench}`, exact: true }).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();

  await editor.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await prompt(page).getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(prompt(page)).toHaveCount(0);
  await expect(editor.getByLabel("Название программы")).toBeFocused();
  expect(writes).toEqual([]);

  await editor.getByLabel("Название программы").fill("Валидный план");
  await editor.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await prompt(page).getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(editor).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0].name).toBe("Валидный план");
});

test("после конфликта загруженная версия становится новой точкой отсчёта", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await round01Fixture(page, { routines: [fixture] });
  const writes: Routine[] = [];
  await page.route("**/api/routines", (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: {
      error: "Программа изменилась в другом окне",
      currentRoutine: { ...fixture, name: "Новая версия с сервера", revision: 2 },
    } });
  });
  await nav(page, "Программы").click();
  await edit(page).click();
  const editor = page.getByRole("dialog", { name: "Редактировать программу", exact: true });
  const name = editor.getByLabel("Название программы");
  await name.fill("Мои локальные правки");
  await save(page).click();
  await expect(editor.getByRole("alert")).toBeFocused();
  await expect(name).toHaveValue("Мои локальные правки");

  await editor.getByRole("button", { name: "Загрузить актуальную версию", exact: true }).click();
  await expect(name).toHaveValue("Новая версия с сервера");
  await expect(editor.getByText("Нет несохранённых правок", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(prompt(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("возврат удалённого упражнения не выходит за лимит после добавления другого", async ({ page }) => {
  const ids = exerciseCatalog.curatedExercises().slice(0, 31).map((exercise) => exercise.id);
  const routine = { ...fixture, exercises: makeWorkout(ids.slice(0, 30)).exercises };
  await round01Fixture(page, { routines: [routine] });
  await nav(page, "Программы").click();
  await edit(page).click();
  const editor = page.getByRole("dialog", { name: "Редактировать программу", exact: true });
  const cards = editor.locator(".routine-editor-exercise");
  await expect(cards).toHaveCount(30);
  await expect(add(page)).toBeDisabled();
  await cards.last().getByRole("button", { name: /Убрать из программы/ }).click();
  await expect(cards).toHaveCount(29);
  await add(page).click();
  const picker = page.getByRole("dialog", { name: "Упражнения для программы", exact: true });
  await picker.locator(`[data-exercise-id="${ids[30]}"]`).getByRole("button", { name: /^Добавить/ }).click();
  await picker.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(cards).toHaveCount(30);
  await expect(add(page)).toBeDisabled();
  await expect(editor.getByRole("button", { name: "Отменить", exact: true })).toBeDisabled();
  await expect(editor.getByText(/Нет свободного места/)).toBeVisible();
});
