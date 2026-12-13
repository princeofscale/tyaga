import { expect, test } from "@playwright/test";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import { makeExerciseEntry } from "../../src/lib/model";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true });

test("Сводка и календарь сходятся до килограмма, выбор недели сохраняется при смене метрики", async ({ page }) => {
  const date = "2026-11-09";
  const first = doneWorkout("Утро", date, [["bench", 62.5, 5, 3]]);
  first.exercises[0].sets[0].warmup = true;
  first.exercises[0].sets[1].done = false;
  const second = doneWorkout("Вечер", date, [["squat", 80, 4, 1]]);
  const { errors } = await round01Fixture(page, { workouts: [first, second] });
  await nav(page, "Прогресс").tap();
  const day = page.getByRole("region", { name: "Календарь журнала" });
  await day.getByRole("button", { name: /9 нояб\. 2026: 2 рабочих подхода/ }).tap();
  await expect(day.getByRole("status")).toContainText("632,5 кг");
  await expect(page.getByRole("region", { name: "Сводка прогресса" })).toContainText("632,5 кг");
  const week = page.getByLabel("Неделя на графике");
  await week.selectOption({ index: 1 });
  const selected = await week.inputValue();
  await page.getByRole("button", { name: "Тоннаж", exact: true }).tap();
  await expect(week).toHaveValue(selected);
  await expect(page.locator(".weekly-trend output")).toHaveText("Нет тренировок");
  expect(errors).toEqual([]);
});

test("На узком экране открывается вся программа, фильтры сбрасываются без смены источника", async ({ page }) => {
  const routine = {
    ...TrainingProgram.empty(),
    name: "День спины и ног",
    days: [1, 4],
    exercises: ["bench", "squat", "row", "ohp", "lat-pulldown"].map((id) => makeExerciseEntry(id)),
  };
  const { errors } = await round01Fixture(page, { routines: [routine] });
  await nav(page, "Программы").tap();
  const card = page.getByRole("article").filter({ hasText: routine.name });
  await card.getByRole("button", { name: "Ещё 1 упражнение" }).tap();
  await expect(card).toContainText("Тяга верхнего блока");
  await card.getByRole("button", { name: "Свернуть" }).tap();
  await expect(card).not.toContainText("Тяга верхнего блока");
  await nav(page, "Упражнения").tap();
  const groups = page.getByRole("group", { name: "Мышечная группа" });
  await groups.getByRole("button", { name: "Спина", exact: true }).tap();
  const search = page.getByLabel("Поиск упражнений", { exact: true });
  await search.fill("нет совпадений");
  await expect(page.getByText("Ничего не нашлось")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить", exact: true }).tap();
  await expect(search).toHaveValue("");
  await expect(groups.getByRole("button", { name: "Все", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Основные/ })).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("С телефона можно перейти к приглашению сразу из шапки друзей", async ({ page }) => {
  const { errors } = await round01Fixture(page);
  await nav(page, "Друзья").tap();
  await page.getByRole("button", { name: "Добавить друга", exact: true }).tap();
  const input = page.getByRole("textbox", { name: "Код или ссылка друга" });
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport();
  expect(errors).toEqual([]);
});
