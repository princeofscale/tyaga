import { expect, test, type Locator, type Page } from "@playwright/test";
import { PersonalExerciseFactory } from "../../server/PersonalExerciseFactory";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import type { Draft } from "../../src/lib/draft";
import { makeExerciseEntry, makeSets } from "../../src/lib/model";
import type { Exercise, WorkoutExercise } from "../../src/lib/types";
import { doneWorkout, NOW, round01Fixture } from "./fixtures/round01";

const BENCH = "Жим штанги лёжа";
const HOLD = "Боковая планка";
const FINISH = "Завершить тренировку";
const phone = (page: Page) => page.locator(".workout-screen.is-phone-gym");
const current = (page: Page) => page.getByRole("region", { name: "Текущий подход", exact: true });
const dock = (page: Page) => phone(page).locator(".workout-dock");
const receipt = (page: Page) => dock(page).getByRole("region", { name: "После подхода", exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page, name: string, n: number, label: string) => page.getByLabel(`${name}, подход ${n}, ${label}`, { exact: true });
const markName = (name: string, n: number) => `Отметить выполненным: ${name}, подход ${n}`;
const dockAction = (page: Page, name: string) => dock(page).getByRole("button", { name, exact: true })
  .and(dock(page).locator(".gym-phone-action, .gym-phone-action button"));
const mark = (page: Page, name: string, n: number) => dockAction(page, markName(name, n));
const restTimer = (page: Page) => dock(page).getByRole("region", { name: "Таймер отдыха", exact: true });
const selectedWorking = (page: Page, n: number, total: number) => button(page, `Рабочий ${n} из ${total}`);

async function start(page: Page, ...plan: Array<[kind: "bench" | "hold", setCount: number]>) {
  const personal = await new PersonalExerciseFactory().create({
    familyId: "phone-gym-hold", name: HOLD, equipment: "bodyweight", aliases: [], notes: "",
    recording: { type: "duration", loadMode: "bodyweight", implementCount: 1, laterality: "unilateral" },
  });
  // The upstream catalog does not have this hold. Keep the recording rule on its fixture snapshot.
  const hold: Exercise = { ...personal, recording: { ...personal.recording, allowDistance: false } };
  const routine = {
    ...TrainingProgram.empty(),
    name: "Мобильная тренировка",
    days: [1], // The fixed fixture date is Tuesday (Monday = 0).
    exercises: plan.map(([kind, count]): WorkoutExercise => {
      if (kind === "bench") {
        const entry = makeExerciseEntry(kind);
        return { ...entry, sets: entry.sets.slice(0, count) };
      }
      return {
        exerciseId: hold.id, catalogRevision: hold.catalogRevision,
        displayNameSnapshot: hold.name, externalDefinition: hold, performedSides: "both",
        sets: makeSets(count, 0, 1, null).map((set) => ({ ...set, durationSeconds: 30 })),
      };
    }),
  };
  const fixture = await round01Fixture(page, {
    workoutMode: "auto",
    routines: [routine],
    customExercises: plan.some(([kind]) => kind === "hold") ? [hold] : [],
    workouts: [doneWorkout("Прошлый жим", "2026-11-07", [["bench", 70, 8, 3]])],
  });
  await button(page, "Начать тренировку").first().tap();
  await expect(phone(page)).toBeVisible(); // No explicit choice: a phone opens Gym.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return fixture;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box, `visible box for ${locator}`).not.toBeNull();
  return box!;
}

async function touchTarget(locator: Locator, width: number, firstScreen = false) {
  const box = await boxOf(locator);
  expect(box.width, `tap width of ${locator}`).toBeGreaterThanOrEqual(44);
  expect(box.height, `tap height of ${locator}`).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
  if (firstScreen) {
    await expect(locator).toBeInViewport({ ratio: 0.99 });
    expect(await locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return hit === element || element.contains(hit);
    }), `tap point for ${locator} is not behind the dock/header`).toBe(true);
  }
}

const center = (box: Awaited<ReturnType<typeof boxOf>>) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const noHorizontalScroll = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
const snapshot = (page: Page, accountId: string): Promise<Draft | null> => page.evaluate((id) => JSON.parse(localStorage.getItem(`tyaga-draft-account:${id}`) ?? "null"), accountId);

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
  test.describe(`phone layout ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, isMobile: true, hasTouch: true });

    test("starts in Gym with the editor on screen, keeps 44px targets at 200% and remembers the full-list choice", async ({ page }) => {
      const fixture = await start(page, ["bench", 2], ["hold", 1]);
      const title = current(page).getByRole("heading", { name: BENCH, exact: true });
      const weight = field(page, BENCH, 1, "вес");
      const reps = field(page, BENCH, 1, "повторы");
      const rir = field(page, BENCH, 1, "RIR");
      const primary = mark(page, BENCH, 1);
      const actions = button(page, `Действия упражнения: ${BENCH}`);
      const full = button(page, "Весь список");
      const steps = current(page).getByRole("button").and(current(page).locator(".gym-phone-step, .gym-phone-step button"));

      await expect(title).toBeInViewport({ ratio: 0.99 });
      await expect(button(page, markName(BENCH, 1))).toHaveCount(1);
      await expect(selectedWorking(page, 1, 2)).toHaveAttribute("aria-pressed", "true");
      for (const [input, nativeMode] of [[weight, "decimal"], [reps, "numeric"], [rir, "decimal"]] as const) {
        await expect(input).toHaveAttribute("type", "number");
        await expect(input).toHaveAttribute("inputmode", nativeMode);
      }
      await expect.poll(() => steps.count()).toBeGreaterThanOrEqual(4);
      const criticalTargets = [weight, reps, rir, primary];
      const secondaryTargets = [actions, full, ...await steps.all()];
      for (const target of criticalTargets) await touchTarget(target, viewport.width, true);
      for (const target of secondaryTargets) await touchTarget(target, viewport.width);
      await noHorizontalScroll(page);

      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
      await noHorizontalScroll(page);
      // Larger text may scroll vertically but must not shrink or push controls off the sides.
      for (const target of [...criticalTargets, ...secondaryTargets]) await touchTarget(target, viewport.width);
      await page.evaluate(() => { document.documentElement.style.fontSize = ""; });

      await expect(reps).toHaveValue("8");
      await current(page).getByRole("button", { name: "Увеличить повторы на 1", exact: true }).tap();
      await expect(reps).toHaveValue("9");
      await current(page).getByRole("button", { name: "Уменьшить повторы на 1", exact: true }).tap();
      await expect(reps).toHaveValue("8");
      await weight.fill("72.5");
      await actions.tap();
      const menu = page.getByRole("dialog", { name: `Действия · ${BENCH}`, exact: true });
      for (const name of ["История", "Заметка", "Добавить рабочий подход", `Убрать упражнение: ${BENCH}`]) {
        await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
      }
      await expect(menu.getByRole("button", { name: /^Сменить тип подхода/ })).toBeVisible();
      if (viewport.width === 390) {
        await menu.getByRole("button", { name: "Заметка", exact: true }).tap();
        const note = page.getByRole("dialog", { name: `Заметка · ${BENCH}`, exact: true });
        await note.getByRole("textbox").fill("Стойки на делении 4");
        await note.getByRole("button", { name: "Сохранить", exact: true }).tap();
        await expect(note).toHaveCount(0);
        await expect(current(page)).not.toContainText("Стойки на делении 4");
        await actions.tap();
        await expect(menu.getByText("Стойки на делении 4", { exact: true })).toBeVisible();
      }
      await menu.getByRole("button", { name: "Закрыть окно", exact: true }).tap();
      await expect(menu).toHaveCount(0);
      await full.tap();
      await expect(phone(page)).toHaveCount(0);
      await expect(field(page, BENCH, 1, "вес")).toHaveValue("72.5");
      await expect(field(page, BENCH, 2, "вес")).toBeVisible();
      await expect(field(page, HOLD, 1, "секунды на сторону")).toBeVisible();
      await page.reload();
      await button(page, "Продолжить тренировку").first().tap();
      await expect(button(page, "Режим «В зале»")).toBeVisible();
      await expect(field(page, BENCH, 1, "вес")).toHaveValue("72.5");
      await expect(phone(page)).toHaveCount(0);
      expect(fixture.errors).toEqual([]);
    });
  });
}

test.describe("thumb workflow", () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test("real double taps do not log two sets or trigger Finish at the same dock coordinates", async ({ page }) => {
    await page.clock.install({ time: NOW });
    const fixture = await start(page, ["bench", 2], ["hold", 1]);
    const point = center(await boxOf(mark(page, BENCH, 1)));
    const tap = () => page.touchscreen.tap(point.x, point.y);
    const stable = async (target: Locator) => {
      await expect(target).toBeInViewport({ ratio: 0.99 });
      const next = center(await boxOf(target));
      expect(Math.abs(next.x - point.x)).toBeLessThanOrEqual(2);
      expect(Math.abs(next.y - point.y)).toBeLessThanOrEqual(2);
    };
    const done = async () => (await snapshot(page, fixture.profile.id))?.workout.exercises.map(({ sets }) => sets.map(({ done }) => done));
    await tap();
    await tap(); // Same physical pixel, not the first button's now-stale label.
    await expect.poll(done).toEqual([[true, false], [false]]);
    await expect(field(page, BENCH, 2, "повторы")).toHaveValue("8"); // Second set was markable too.
    await expect(selectedWorking(page, 2, 2)).toHaveAttribute("aria-pressed", "true");
    await expect(restTimer(page)).toBeVisible();
    await expect(receipt(page).getByText("Дальше:", { exact: true })).toBeVisible();
    await expect(phone(page).locator(".gym-next-set")).toBeHidden();
    await stable(mark(page, BENCH, 2));

    await field(page, BENCH, 2, "RIR").fill("2");
    await page.clock.runFor(600);
    await expect(mark(page, BENCH, 2)).toBeEnabled();
    await tap();
    await expect(current(page).getByRole("heading", { name: HOLD, exact: true })).toBeVisible();
    await expect.poll(done).toEqual([[true, true], [false]]);
    await expect(selectedWorking(page, 1, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(restTimer(page)).toBeVisible();
    await stable(mark(page, HOLD, 1));
    await field(page, HOLD, 1, "секунды на сторону").fill("41");
    await page.clock.runFor(600);
    await expect(mark(page, HOLD, 1)).toBeEnabled();
    await tap();
    await tap(); // The button at the same point would now be Finish.
    const finish = dockAction(page, FINISH);
    await expect(button(page, FINISH)).toHaveCount(1);
    await stable(finish);
    await expect(finish).toBeEnabled();
    await expect(restTimer(page)).toHaveCount(0);
    expect(fixture.savedBodies).toHaveLength(0);
    await expect.poll(done).toEqual([[true, true], [true]]);
    await page.clock.runFor(600);
    await finish.tap();
    await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
    expect(fixture.savedBodies).toHaveLength(1);
    expect(fixture.savedBodies[0].exercises[1].sets[0]).toMatchObject({ durationSeconds: 41, done: true });
    expect(fixture.errors).toEqual([]);
  });

  test("moves the action above a resized visual viewport without resetting a live rest", async ({ page }) => {
    const fixture = await start(page, ["bench", 2]);
    await mark(page, BENCH, 1).tap();
    const nextMark = mark(page, BENCH, 2);
    const idle = await boxOf(nextMark);
    const before = (await snapshot(page, fixture.profile.id))!;
    await field(page, BENCH, 2, "вес").focus();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, "height", { configurable: true, value: viewport.height - 230 });
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(phone(page)).toHaveAttribute("data-gym-keyboard", "open");
    expect(Math.abs((await boxOf(nextMark)).y - idle.y + 230)).toBeLessThanOrEqual(2);
    await expect(restTimer(page)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(field(page, BENCH, 2, "повторы")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field(page, BENCH, 2, "RIR")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(nextMark).toBeFocused();
    await expect(phone(page)).toHaveAttribute("data-gym-keyboard", "open");
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Reflect.deleteProperty(viewport, "height");
      viewport.dispatchEvent(new Event("resize"));
    });
    await expect(restTimer(page)).toBeVisible();
    expect(Math.abs((await boxOf(nextMark)).y - idle.y)).toBeLessThanOrEqual(2);
    expect(await snapshot(page, fixture.profile.id)).toMatchObject({ restUntil: before.restUntil, restFocus: before.restFocus });
    expect(fixture.savedBodies).toHaveLength(0);
  });

  test("editing a logged one-sided hold leaves the next set and paused rest intact", async ({ page }) => {
    const fixture = await start(page, ["hold", 2]);
    const initialHold = field(page, HOLD, 1, "секунды на сторону");
    await expect(initialHold).toHaveAttribute("type", "number");
    await expect(initialHold).toHaveAttribute("inputmode", "numeric");
    for (const omitted of ["вес", "повторы", "RIR", "дистанция, км"]) await expect(field(page, HOLD, 1, omitted)).toHaveCount(0);
    await initialHold.fill("41");
    await mark(page, HOLD, 1).tap();
    await expect(selectedWorking(page, 2, 2)).toHaveAttribute("aria-pressed", "true");
    await expect(receipt(page)).toContainText(/Записано:.*Боковая планка.*41\s*с/);
    const next = field(page, HOLD, 2, "секунды на сторону");
    await next.fill("35");
    await restTimer(page).getByRole("button", { name: "Приостановить таймер", exact: true }).tap();
    await expect(restTimer(page).getByRole("button", { name: "Продолжить таймер", exact: true })).toBeVisible();
    await expect.poll(async () => (await snapshot(page, fixture.profile.id))?.pausedRest).toBeGreaterThan(0);
    const before = (await snapshot(page, fixture.profile.id))!;

    await receipt(page).getByRole("button", { name: "Исправить записанный подход", exact: true }).tap();
    const dialog = page.getByRole("dialog", { name: "Исправить подход", exact: true });
    await dialog.getByLabel("Секунды на сторону", { exact: true }).fill("39");
    await dialog.getByRole("button", { name: "Сохранить подход", exact: true }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(receipt(page)).toContainText(/Записано:.*Боковая планка.*39\s*с/);
    await expect(next).toHaveValue("35");
    await expect(selectedWorking(page, 2, 2)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await snapshot(page, fixture.profile.id))?.workout.exercises[0].sets[0].durationSeconds).toBe(39);
    const after = (await snapshot(page, fixture.profile.id))!;
    expect(after.workout.exercises[0].sets[0].done).toBe(true);
    expect(after.workout.exercises[0].sets[1]).toEqual(before.workout.exercises[0].sets[1]);
    for (const key of ["restUntil", "pausedRest", "restFocus", "lastCompletedSet"] as const) expect(after[key]).toEqual(before[key]);
    expect(fixture.savedBodies).toHaveLength(0);
    expect(fixture.errors).toEqual([]);
  });
});
