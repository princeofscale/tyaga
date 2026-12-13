import { expect, test, type Page } from "@playwright/test";
import { PersonalExerciseFactory } from "../../server/PersonalExerciseFactory";
import { mark, NOW, round01Fixture, startWith } from "./fixtures/round01";
import { editor, handoff, openSecondTab, resume, storedDraft } from "./fixtures/multi-tab-draft";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
const bench = "Жим штанги лёжа";
const squat = "Приседания со штангой";
const field = (page: Page, exercise: string, n: number, label: string) =>
  page.getByLabel(`${exercise}, подход ${n}, ${label}`, { exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const note = (page: Page) => page.getByLabel(`Закреплённая заметка: ${squat}`, { exact: true });

test("после сворачивания и перезагрузки виден последний незавершённый подход, заметка и текущий остаток отдыха", async ({ page }) => {
  const fixture = await round01Fixture(page);
  await startWith(page, bench, squat);
  await mark(page, 1);
  const draft = (await storedDraft(page))!;
  await button(page, "Дата, длительность и заметки").click();
  await page.getByLabel("Заметки", { exact: true }).fill("Пауза на груди");
  await button(page, "Дата, длительность и заметки").click();
  const weight = field(page, squat, 3, "вес");
  await weight.fill("82.5");
  await field(page, squat, 3, "повторы").fill("5");
  await field(page, squat, 3, "RIR").fill("0");
  const row = page.getByTestId("set-row").filter({ has: weight });
  await button(page, "Свернуть тренировку").click();
  await page.clock.setFixedTime(new Date(NOW.getTime() + 35_000));
  await resume(page);
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".rest-digits")).toHaveText("01:25");
  await page.reload();
  await resume(page);
  await expect(editor(page)).not.toHaveAttribute("inert");
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(weight).toHaveValue("82.5");
  await expect(field(page, squat, 3, "повторы")).toHaveValue("5");
  await expect(field(page, squat, 3, "RIR")).toHaveValue("0");
  await expect(page.locator(".workout-screen input:focus")).toHaveCount(0);
  await expect(row.getByRole("button", { name: /Отметить выполненным/ })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".rest-digits")).toHaveText("01:25");
  expect((await storedDraft(page))?.restUntil).toBe(draft.restUntil);
  expect((await storedDraft(page))?.workout.id).toBe(draft.workout.id);
  await button(page, "Дата, длительность и заметки").click();
  await expect(page.getByLabel("Заметки", { exact: true })).toHaveValue("Пауза на груди");
  expect(fixture.savedBodies).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("черновик заметки упражнения восстанавливается без публикации; отмена и явная передача сохраняют границы", async ({ page, context }) => {
  await round01Fixture(page);
  await startWith(page, bench, squat);
  await button(page, `Заметка к упражнению: ${squat}`).click();
  await note(page).fill("Стойки на седьмом уровне");
  await page.reload();
  await resume(page);
  await expect(note(page)).toHaveValue("Стойки на седьмом уровне");
  await expect(note(page)).toBeInViewport({ ratio: 1 });
  const pinned = () => page.evaluate(() => localStorage.getItem("tyaga-exercise-notes-v1:round01-user"));
  expect(await pinned()).toBeNull();
  const second = await openSecondTab(context);
  await resume(second);
  await expect(editor(second)).toHaveAttribute("inert");
  await handoff(second);
  await expect(note(second)).toHaveValue("Стойки на седьмом уровне");
  await expect(editor(page)).toHaveAttribute("inert");
  await note(second).press("Escape");
  await second.reload();
  await resume(second);
  await expect(editor(second)).not.toHaveAttribute("inert");
  await expect(note(second)).toHaveCount(0);
  expect(await pinned()).toBeNull();
  await button(second, `Заметка к упражнению: ${squat}`).click();
  await note(second).fill("Зафиксировано");
  await note(second).press("Enter");
  await expect.poll(pinned).toContain("Зафиксировано");
  await expect(note(second)).toHaveCount(0);
});

test("повторный вход без данных вкладки: упражнение на время, пауза отдыха и ноль отмеченных новых строк", async ({ page, context }) => {
  const timed = await new PersonalExerciseFactory().create({
    familyId: "resume-timed-fixture", name: "Планка на время", equipment: "bodyweight",
    aliases: [], notes: "", recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "bilateral" },
  });
  const options = { customExercises: [timed] };
  await round01Fixture(page, options);
  await startWith(page, bench);
  await mark(page, 1);
  await button(page, "Приостановить таймер").click();
  await button(page, "Добавить упражнение").click();
  await page.getByRole("button", { name: /^Мои / }).click();
  await button(page, `Добавить ${timed.name}`).click();
  await button(page, "Готово").click();
  await field(page, timed.name, 1, "секунды").fill("45");
  await field(page, timed.name, 1, "дистанция, км").fill("0.15");
  const next = await context.newPage();
  await page.close();
  await round01Fixture(next, options);
  await resume(next);
  await expect(editor(next)).not.toHaveAttribute("inert");
  await expect(next.getByTestId("set-row").filter({ has: field(next, timed.name, 1, "секунды") })).toHaveAttribute("aria-expanded", "true");
  await expect(field(next, timed.name, 1, "секунды")).toHaveValue("45");
  await expect(field(next, timed.name, 1, "дистанция, км")).toHaveValue("0.15");
  await expect(button(next, "Продолжить таймер")).toBeVisible();
  expect((await storedDraft(next))?.workout.exercises.flatMap((e) => e.sets).filter((s) => s.done)).toHaveLength(1);
});
