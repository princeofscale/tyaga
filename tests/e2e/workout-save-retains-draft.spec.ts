import { expect, test } from "@playwright/test";
import { mark, round01Fixture, startWith } from "./fixtures/round01";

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
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies).toHaveLength(1);
  expect(fixture.savedBodies[0].exercises).toMatchObject([
    { exerciseId: "bench", sets: [{ weight: 60, reps: 8, done: true }] },
  ]);
});

test("Стирание значений в клетках подхода и в редакторе программы не подставляет нестираемый ноль", async ({ page }) => {
  await round01Fixture(page);
  await startWith(page, BENCH);

  const weight = page.getByLabel(`${BENCH}, подход 1, вес`, { exact: true });
  const reps = page.getByLabel(`${BENCH}, подход 1, повторы`, { exact: true });
  const rir = page.getByLabel(`${BENCH}, подход 1, RIR`, { exact: true });

  await weight.fill("65");
  await reps.fill("10");
  await rir.fill("2");

  // Полное стирание по символу не возвращает "0"
  await reps.click();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(reps).toHaveValue("");

  await weight.click();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(weight).toHaveValue("");

  await rir.click();
  await page.keyboard.press("Backspace");
  await expect(rir).toHaveValue("");

  // Добавление нового подхода и стирание клеток в нём
  await page.getByRole("button", { name: `Добавить подход: ${BENCH}`, exact: true }).click();
  const reps4 = page.getByLabel(`${BENCH}, подход 4, повторы`, { exact: true });
  await reps4.fill("12");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(reps4).toHaveValue("");

  // Поиск нового упражнения "Тяга Т-грифа в тренажёре" и работа в гравитроне без нестираемого 0
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  const search = page.getByRole("searchbox", { name: /Поиск/i });
  await search.fill("Т-гриф");
  await expect(page.getByRole("button", { name: "Добавить Тяга Т-грифа в тренажёре", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();

  // В редакторе программы клетки "Подходы", "Повторы", "Вес, кг" также очищаются полностью
  await page.getByRole("button", { name: "Свернуть тренировку", exact: true }).click();
  await page.getByRole("button", { name: "Программы", exact: true }).click();
  await page.getByRole("button", { name: "Новая программа", exact: true }).click();
  await page.getByRole("button", { name: "Добавить упражнение", exact: true }).click();
  await page.getByRole("button", { name: "Добавить Тяга Т-грифа в тренажёре", exact: true }).click();

  const progSets = page.getByLabel("Подходы", { exact: true });
  const progReps = page.getByLabel("Повторы", { exact: true });
  const progWeight = page.getByLabel("Начальный вес, кг", { exact: true });

  await progSets.click();
  await page.keyboard.press("Backspace");
  await expect(progSets).toHaveValue("");

  await progReps.click();
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(progReps).toHaveValue("");

  await progWeight.fill("45");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(progWeight).toHaveValue("");
});
