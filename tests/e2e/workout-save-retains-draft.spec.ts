import { expect, test, type Locator, type Page } from "@playwright/test";
import { PersonalExerciseFactory } from "../../server/PersonalExerciseFactory";
import { validWorkout } from "../../server/validation";
import { mark, nav, NOW, round01Fixture, startWith } from "./fixtures/round01";

const BENCH = "Жим штанги лёжа";
const SQUAT = "Приседания со штангой";
const VALIDATION_ERROR = "Проверьте текстовые поля";

test("Ответ 400 не удаляет незавершённые подходы из черновика после перезагрузки", async ({ page }) => {
  const fixture = await round01Fixture(page);
  await page.route("**/api/workouts", (route) => {
    const request = route.request();
    if (request.method() !== "PUT" || request.postDataJSON().name.trim()) return route.fallback();
    return route.fulfill({ status: 400, json: { error: VALIDATION_ERROR } });
  });
  await startWith(page, BENCH, SQUAT);
  await mark(page, 1, BENCH);
  const benchWeight = page.getByLabel(`${BENCH}, подход 2, вес`, { exact: true });
  const squatWeight = page.getByLabel(`${SQUAT}, подход 1, вес`, { exact: true });
  const squatReps = page.getByLabel(`${SQUAT}, подход 1, повторы`, { exact: true });
  await benchWeight.fill("65");
  for (const n of [2, 3]) {
    await page.getByLabel(`${BENCH}, подход ${n}, повторы`, { exact: true }).fill("");
  }
  await squatWeight.fill("72");
  await squatReps.fill("7");

  const title = page.getByRole("textbox", { name: "Название тренировки", exact: true });
  const finish = page.getByRole("button", { name: "Завершить тренировку", exact: true });
  await title.fill("");
  await finish.click();
  const review = page.getByRole("dialog", { name: "Есть неотмеченные подходы" });
  const confirm = review.getByRole("button", { name: "Завершить без отметки" });
  await expect(review).toContainText(`${SQUAT} · подход 1: 72 × 7`);
  await expect(review).not.toContainText(`${SQUAT} · подход 2`); // Проставлен автоматически.
  await expect(review).not.toContainText(`${BENCH} · подход 1`); // Уже выполнен.
  await review.getByRole("button", { name: "Вернуться к подходам" }).click();
  expect(fixture.savedBodies).toHaveLength(0);
  await expect(benchWeight).toHaveValue("65");
  await finish.click();
  await confirm.click();
  await expect(page.getByRole("alert").filter({ hasText: VALIDATION_ERROR })).toBeVisible();

  const expectDraftRows = async () => {
    await expect(benchWeight).toHaveValue("65");
    await expect(squatWeight).toHaveValue("72");
    await expect(squatReps).toHaveValue("7");
    await expect(page.getByRole("button", { name: `Снять отметку: ${BENCH}, подход 1`, exact: true })).toBeVisible();
  };
  await expectDraftRows();
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  await expectDraftRows();

  await title.fill("Проверка сохранения");
  await finish.click();
  await expect(review).toContainText(`${SQUAT} · подход 1: 72 × 7`);
  await confirm.click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(1);
  expect(fixture.savedBodies[0].exercises).toMatchObject([
    { exerciseId: "bench", sets: [{ weight: 60, reps: 8, done: true }] },
  ]);
});

async function eraseNumber(field: Locator, value: string) {
  await field.fill(value);
  await expect(field).toHaveValue(value);
  for (let i = 0; i < value.length; i++) await field.press("Backspace");
  await expect(field).toHaveValue("");
}

test("новый подход: вес, повторы и RIR можно стереть и ввести заново", async ({ page }) => {
  await round01Fixture(page);
  await startWith(page, BENCH);
  await page.getByRole("button", { name: "Подход", exact: true }).click();
  const field = (name: string) => page.getByLabel(`${BENCH}, подход 4, ${name}`, { exact: true });
  await expect(field("вес")).not.toHaveAttribute("placeholder", "0");
  await eraseNumber(field("вес"), "65.5");
  await eraseNumber(field("повторы"), "12");
  await eraseNumber(field("RIR"), "0"); // Явно введённый ноль — допустимый RIR, но его можно удалить.
  await page.getByLabel("Название тренировки", { exact: true }).focus();

  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  for (const name of ["вес", "повторы", "RIR"]) await expect(field(name)).toHaveValue("");
  await field("повторы").pressSequentially("9");
  await expect(field("повторы")).toHaveValue("9");
});

test.describe("мобильный режим «В зале»", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("помощь, секунды и дистанция очищаются в новых подходах", async ({ page }) => {
    const assisted = "Подтягивания с помощью тренажёра";
    const timed = await new PersonalExerciseFactory().create({
      familyId: "timed-clear-test",
      name: "Ходьба на время",
      equipment: "bodyweight",
      aliases: [],
      notes: "",
      recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "bilateral" },
    });
    await round01Fixture(page, { customExercises: [timed] });
    await startWith(page, assisted);
    await page.getByRole("button", { name: "Добавить упражнение", exact: true }).tap();
    await page.getByRole("button", { name: /^Мои / }).tap();
    await page.getByRole("button", { name: `Добавить ${timed.name}`, exact: true }).tap();
    await page.getByRole("button", { name: "Готово", exact: true }).tap();
    await page.getByRole("button", { name: "Режим «В зале»", exact: true }).tap();

    const add = page.getByRole("button", { name: "Добавить рабочий подход", exact: true });
    const latest = () => page.getByRole("group", { name: "Рабочие подходы", exact: true }).getByRole("button").last();
    await add.tap();
    await latest().tap();
    const current = page.getByRole("region", { name: "Текущий подход", exact: true });
    const assistance = current.getByLabel(/, помощь$/);
    await expect(assistance).not.toHaveAttribute("placeholder", "0");
    await eraseNumber(assistance, "0");

    const list = page.getByRole("navigation", { name: "Упражнения тренировки", exact: true });
    await list.getByRole("button", { name: "Упражнения", exact: true }).tap();
    await list.getByRole("button", { name: timed.name, exact: true }).tap();
    await add.tap();
    await latest().tap();
    await eraseNumber(current.getByLabel(/, секунды$/), "45");
    await eraseNumber(current.getByLabel(/, дистанция, км$/), "0.5");
  });
});

test("Т-гриф находится в Основных и во Всей базе, даже если API не вернул совпадений", async ({ page }) => {
  await round01Fixture(page);
  await page.route((url) => url.pathname === "/api/exercises", (route) => route.fulfill({ json: {
    exercises: [], total: 0, page: 1, pageSize: 24, catalogTotal: 918, russianCount: 918, release: "test", fetchedAt: "",
  } }));
  await page.getByRole("button", { name: "Начать тренировку", exact: true }).first().click();
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  const search = page.getByLabel("Поиск упражнений", { exact: true });
  const tBar = page.getByRole("button", { name: "Добавить Тяга Т-грифа в тренажёре", exact: true });
  await search.fill("Тяга T‑грифа");
  await expect(tBar).toBeVisible();
  await search.fill("лендмайн");
  await expect(page.getByRole("button", { name: /Добавить Тяга Т-грифа с закреплённой штангой/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Добавить Тяга Мидоуза/ })).toBeVisible();

  await page.getByRole("button", { name: /^Вся база/ }).click();
  const query = "Т‑гриф";
  const emptyResults = page.waitForResponse((response) => new URL(response.url()).searchParams.get("q") === query);
  await search.fill(query);
  await emptyResults;
  await tBar.click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(page.getByLabel("Тяга Т-грифа в тренажёре, подход 1, повторы", { exact: true })).toBeVisible();
});

test("в редакторе программы можно очистить число подходов, повторы и вес", async ({ page }) => {
  await round01Fixture(page);
  await nav(page, "Программы").click();
  await page.getByRole("button", { name: "Создать программу", exact: true }).click();
  await page.getByRole("button", { name: "Добавить упражнение в программу", exact: true }).click();
  await page.getByRole("button", { name: `Добавить ${BENCH}`, exact: true }).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  const sets = page.getByLabel("Подходы", { exact: true });
  await eraseNumber(sets, "3");
  await eraseNumber(page.getByLabel("Повторы", { exact: true }), "12");
  await eraseNumber(page.getByLabel("Начальный вес, кг", { exact: true }), "45.5");
  await expect(sets).toHaveValue("");
  await sets.pressSequentially("3");
  await expect(sets).toHaveValue("3");
});

const TIMED = "Ходьба на время";

async function startTimedWorkout(page: Page) {
  const definition = await new PersonalExerciseFactory().create({
    familyId: "timed-save-test",
    name: TIMED,
    equipment: "bodyweight",
    aliases: [],
    notes: "",
    recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "bilateral" },
  });
  const fixture = await round01Fixture(page, { customExercises: [definition] });
  let saveRequests = 0;
  await page.route("**/api/workouts", (route) => {
    const request = route.request();
    if (request.method() !== "PUT") return route.fallback();
    saveRequests++;
    try {
      validWorkout(request.postDataJSON(), { now: NOW, importedExercises: new Map([[definition.id, definition]]) });
    } catch (error) {
      return route.fulfill({ status: 400, json: { error: (error as Error).message } });
    }
    return route.fallback();
  });
  await page.getByRole("button", { name: "Начать тренировку", exact: true }).first().click();
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  await page.getByRole("button", { name: /^Мои / }).click();
  await page.getByRole("button", { name: `Добавить ${TIMED}`, exact: true }).click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  return { ...fixture, saveRequests: () => saveRequests };
}

const timedSeconds = (page: Page, row: number) => page.getByLabel(`${TIMED}, подход ${row}, секунды`, { exact: true });
const finishTimed = (page: Page) => page.getByRole("button", { name: "Завершить тренировку", exact: true });

test("без секунд подход на время не отмечается, а пустая соседняя строка не мешает сохранению", async ({ page }) => {
  const fixture = await startTimedWorkout(page);
  const markTimed = page.getByRole("button", { name: `Отметить выполненным: ${TIMED}, подход 1`, exact: true });
  const seconds = timedSeconds(page, 1);
  await seconds.fill("");
  await markTimed.click();
  await expect(seconds).toBeFocused();
  await expect(seconds).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert").filter({ hasText: /Введи длительность/ })).toBeVisible();
  await expect(markTimed).toHaveAttribute("aria-pressed", "false");
  await expect(finishTimed(page)).toBeDisabled();

  await seconds.fill("40");
  await markTimed.click();
  await timedSeconds(page, 2).fill("");
  await timedSeconds(page, 3).fill("65");
  await finishTimed(page).click();
  await page.getByRole("dialog", { name: "Есть неотмеченные подходы" }).getByRole("button", { name: "Завершить без отметки" }).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.saveRequests()).toBe(1);
  expect(fixture.savedBodies).toHaveLength(1);
  const sets = fixture.savedBodies[0].exercises[0].sets;
  expect(sets.map((s) => [s.durationSeconds, s.distanceKm, s.done])).toEqual([[40, undefined, true], [65, undefined, false]]);
});

test("черновик со старой отметкой без секунд можно починить, не теряя другой выполненный подход", async ({ page }) => {
  const fixture = await startTimedWorkout(page);
  // A draft created before duration checks could mark an empty timed row as done.
  await page.evaluate(() => {
    const key = "tyaga-draft-account:round01-user";
    const draft = JSON.parse(localStorage.getItem(key)!);
    const [invalid, valid] = draft.workout.exercises[0].sets;
    invalid.done = true;
    delete invalid.durationSeconds;
    valid.done = true;
    valid.durationSeconds = 40;
    localStorage.setItem(key, JSON.stringify(draft));
  });
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  await finishTimed(page).click();
  await expect(timedSeconds(page, 1)).toHaveAttribute("aria-invalid", "true");
  await expect(timedSeconds(page, 1)).toHaveAccessibleDescription(/Введи длительность/);
  expect(fixture.saveRequests()).toBe(0);
  await expect(page.getByRole("button", { name: `Снять отметку: ${TIMED}, подход 1`, exact: true })).toBeVisible();
  await expect(timedSeconds(page, 2)).toHaveValue("40");

  await timedSeconds(page, 1).fill("30");
  await finishTimed(page).click();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.saveRequests()).toBe(1);
  expect(fixture.savedBodies).toHaveLength(1);
  const checked = fixture.savedBodies[0].exercises[0].sets.filter((s) => s.done);
  expect(checked.map((s) => s.durationSeconds)).toEqual([30, 40]);
});
