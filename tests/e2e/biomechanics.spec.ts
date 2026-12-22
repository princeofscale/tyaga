import { newDraft } from "../../src/lib/draft";
import { VolumeLandmarksCalculator } from "../../src/domain/VolumeLandmarks";
import { MachineRegistry } from "../../src/domain/MachineRegistry";
import { test, expect, type Page } from "@playwright/test";
import {
  DEFAULT_SETTINGS,
  addCalendarDays,
  localDate,
  makeWorkout,
} from "../../src/lib/model";
import { mockWeights } from "./fixtures/bodyweight";
import { mockImportRuns } from "./fixtures/importRuns";
import type { Workout } from "../../src/lib/types";

const today = localDate(new Date(), "UTC");

function fixture(id: string, date = today, count = 4) {
  const w = makeWorkout([id], [], "UTC");
  w.date = date;
  w.exercises[0].sets = Array.from({ length: count }, (_, i) => ({
    id: `s-${i}`,
    weight: 60,
    reps: 10,
    rir: 2,
    warmup: false,
    done: true,
  }));
  return w;
}

async function preview(page: Page, workouts: Workout[]) {
  const errors: string[] = [];
  let history = workouts;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/workouts" && route.request().method() === "PUT") {
      const workout = { ...route.request().postDataJSON(), revision: 1 };
      history = [workout, ...history.filter((w) => w.id !== workout.id)];
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ workout }),
      });
    }
    const data =
      path === "/api/auth/session"
        ? {
            registered: true,
            profile: {
              id: "biomechanics",
              email: "biomechanics@example.test",
              displayName: "Атлет",
              timeZone: "UTC",
              revision: 1,
              createdAt: new Date().toISOString(),
            },
          }
        : path === "/api/data"
          ? {
              workouts: history,
              settings: { ...DEFAULT_SETTINGS, timeZone: "UTC", revision: 1 },
            }
          : path === "/api/product"
            ? { routines: [], customExercises: [], favorites: [], machines: [] }
            : { error: `Unexpected fixture request: ${path}` };
    return route.fulfill({
      status: "error" in data ? 503 : 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });
  await mockWeights(page, "biomechanics");
  await mockImportRuns(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Сегодня", exact: true }),
  ).toBeVisible();
  return () => expect(errors).toEqual([]);
}

async function tool(page: Page, name: string) {
  await page
    .getByRole("button", { name: "Ещё", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
}

test("muscle volume distinguishes assistance, weeks and unknown RIR", async ({
  page,
}) => {
  const pull = fixture("lat-pulldown");
  pull.exercises[0].sets.forEach((s, i) => (s.rir = [0, 3, 4, null][i]));
  const workouts = [
    pull,
    fixture("bench", addCalendarDays(today, -7), 30),
    fixture("bench", addCalendarDays(today, 1), 30),
  ];
  const clean = await preview(page, workouts);
  await page
    .getByRole("navigation", { name: "Основная навигация" })
    .getByRole("button", { name: "Прогресс", exact: true })
    .click();
  await page.getByRole("tab", { name: "Мышцы", exact: true }).click();

  // Календарная неделя: личная цель считает прямые, а оценка объёма включает косвенные.
  const row = (name: string) => page.locator(".mv-row-card").filter({
    has: page.getByText(name, { exact: true }),
  });
  const biceps = row("Сгибатели рук");
  const bicepsDirect = biceps.locator(".mv-row-nums b");
  const bicepsVolume = biceps.locator(".mv-effect-line b");
  const chestDirect = row("Грудь").locator(".mv-row-nums b");
  await expect(bicepsDirect).toHaveText("0");
  await expect(bicepsVolume).toHaveText("2 экв. подх.");
  await expect(chestDirect).toHaveText("0");
  await biceps.getByRole("button", { name: /Сгибатели рук/ }).click();
  const details = biceps.locator(".mv-detail-chips");
  await expect(details).toContainText("Прямых: 0");
  await expect(details).toContainText("Косвенных (×0,5): 4");
  await page.getByLabel("Только RIR ≤ 3").check();
  await expect(bicepsDirect).toHaveText("0");
  await expect(bicepsVolume).toHaveText("1 экв. подх.");
  await expect(details).toContainText("Косвенных (×0,5): 2");
  await expect(page.getByText(/Без RIR исключено: 1/)).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await biceps.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.screenshot({ path: "artifacts/biomechanics-volume.png", fullPage: true });
  await page.getByRole("button", { name: "Предыдущая неделя", exact: true }).click();
  await expect(bicepsVolume).toHaveText("0 экв. подх.");
  await expect(chestDirect).toHaveText("30");

  // Скользящее окно не наследует выбранную неделю и фильтр RIR.
  await page.getByRole("button", { name: "Сравнить последние 7 дней с предыдущими 21" }).click();
  const dialog = page.getByRole("dialog", { name: "Ориентиры недельного объёма", exact: true });
  await expect(dialog.getByText(/Скользящее окно: последние 7 дней.*предыдущие 21 день/)).toBeVisible();
  const rollingBiceps = dialog.locator(".rp-muscle-item").filter({ hasText: "Сгибатели рук" });
  await expect(rollingBiceps.locator(".rp-sets-counter b")).toHaveText("2");
  await expect(rollingBiceps).toContainText("из них при RIR ≤ 3: 1 экв. подх.");
  await expect(dialog).toContainText("Без RIR: 1 из 4 рабочих подходов");
  await expect(dialog.locator(".rp-muscle-item").filter({ hasText: "Грудь" }).locator(".rp-sets-counter b")).toHaveText("0");
  const report = VolumeLandmarksCalculator.assessWeek(workouts, today, { timeZone: "UTC" });
  expect(report.startDate).toBe(addCalendarDays(today, -6));
  expect(report.baselineWindow.through).toBe(addCalendarDays(today, -7));
  expect(report.workingSets).toBe(4);
  expect(report.unknownRirSets).toBe(1);
  expect(report.assessments.find((m) => m.muscle === "biceps")).toMatchObject({
    actualSets: 2, knownHardSets: 1,
  });
  expect(report.assessments.find((m) => m.muscle === "chest")?.actualSets).toBe(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Эта неделя", exact: true }).click();
  await expect(bicepsVolume).toHaveText("1 экв. подх.");
  await page.getByLabel("Только RIR ≤ 3").uncheck();
  await expect(bicepsVolume).toHaveText("2 экв. подх.");
  clean();
});

test("library, atlas and regional counters agree on rear deltoid fly", async ({
  page,
}) => {
  const clean = await preview(page, [fixture("rear-delt-fly", today, 3)]);
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  await nav.getByRole("button", { name: "Упражнения", exact: true }).click();
  await page
    .getByLabel("Поиск упражнений", { exact: true })
    .fill("Обратные разведения");
  // Каталог, карточка и атлас проверяют роли, а не слово fly в имени.
  const exercise = "Обратные разведения на заднюю дельту";
  const card = page.locator('[data-exercise-id="rear-delt-fly"]');
  await expect(card.locator(".exlib-tag.is-accent")).toContainText(["Плечи"]);
  await card.getByRole("button", { name: `Техника и мышцы: ${exercise}`, exact: true }).click();
  const tags = page.getByRole("dialog").locator(".exercise-head-tag");
  await expect(tags.filter({ hasText: "Задняя дельта" })).toContainText("Движитель");
  await expect(tags.filter({ hasText: "Середина груди" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const group = page.getByRole("group", { name: "Мышечная группа" });
  const heads = page.getByRole("group", { name: "Фильтр по пучкам мышц" });
  await group.getByRole("button", { name: "Плечи", exact: true }).click();
  await heads.getByRole("button", { name: "Задняя дельта", exact: true }).click();
  await expect(card).toBeVisible();
  await group.getByRole("button", { name: "Грудь", exact: true }).click();
  await heads.getByRole("button", { name: "Середина груди", exact: true }).click();
  await expect(card).toHaveCount(0);
  await nav.getByRole("button", { name: "Прогресс", exact: true }).click();
  await page.getByRole("tab", { name: "Мышцы", exact: true }).click();
  await page.getByRole("tab", { name: "Карта мышц", exact: true }).click();
  const atlas = page.getByRole("region", { name: "Карта мышц" });
  await atlas.getByRole("group", { name: "Область тела" }).getByRole("button", { name: "Плечи", exact: true }).click();
  const head = atlas.locator(".anat-head-btn").filter({ hasText: "Задняя дельта" });
  await expect(head.locator(".anat-head-count")).toHaveText("Основная роль: 3");
  await head.click();
  await expect(atlas.getByRole("heading", { name: "Задняя дельта", exact: true })).toBeVisible();
  await expect(atlas.getByRole("button", { name: new RegExp(exercise) })).toBeVisible();
  clean();
});

test("deload never treats a planned or future workout as completed work", async ({
  page,
}) => {
  const planned = fixture("bench", today, 20);
  planned.exercises[0].sets.forEach((s) => {
    s.done = false;
    s.rir = 0;
  });
  const clean = await preview(page, [
    planned,
    fixture("bench", addCalendarDays(today, 1), 20),
  ]);
  await tool(page, "Разгрузочная неделя");
  const dialog = page.getByRole("dialog", {
    name: "Настройка разгрузочной недели",
    exact: true,
  });
  await expect(dialog).toContainText("Нет записанной работы за 30 дней");
  await expect(dialog.locator(".fatigue-score-val")).toHaveText("0");
  await expect(dialog).toContainText(
    "не измерение усталости или восстановления",
  );
  clean();
});

test("saved machine identity and per-set execution survive draft reload without an active picker", async ({
  page,
}) => {
  const workout = makeWorkout(["row", "db-row"], [], "UTC");
  const priorMachine = MachineRegistry.create();
  priorMachine.nickname = "Блок у окна";
  priorMachine.model.model = "Row 100";
  priorMachine.aliases = ["Старый блок", "Блок A"];
  workout.exercises[0].machineInstanceId = priorMachine.id;
  workout.exercises[0].machineSnapshot = priorMachine;
  workout.exercises[0].sets.forEach((s) => (s.weight = 50));
  workout.exercises[1].sets.forEach((s) => (s.weight = 20));
  // В старом черновике есть контекст подхода, хотя отдельного редактора больше нет.
  workout.exercises[1].sets[0].performedSides = "left";
  workout.exercises[1].sets[0].execution = { rom: "lengthened_partial" };
  const draft = newDraft(workout);
  await page.addInitScript((value) => {
    if (!localStorage.getItem("biomechanics-seeded")) {
      localStorage.setItem(
        "tyaga-draft-account:biomechanics",
        JSON.stringify(value),
      );
      localStorage.setItem("biomechanics-seeded", "1");
    }
  }, draft);
  const clean = await preview(page, []);
  await page
    .getByRole("button", { name: "Продолжить тренировку", exact: true })
    .click();
  await expect(page.getByLabel("Сохранённый тренажёр", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Тренажёр / блок", { exact: true })).toHaveCount(0);
  // Изменяем реальное поле, чтобы проверить перезапись, а не только чтение фикстуры.
  const weight = page.getByLabel("Тяга гантели одной рукой с опорой, подход 1, вес", { exact: true });
  await weight.fill("22");
  await weight.blur();
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem("tyaga-draft-account:biomechanics")!).workout.exercises[1].sets[0].weight,
  )).toBe(22);
  await page.reload();
  await page
    .getByRole("button", { name: "Продолжить тренировку", exact: true })
    .click();
  const persisted = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("tyaga-draft-account:biomechanics")!)
        .workout,
  );
  await expect(weight).toHaveValue("22");
  expect(persisted.exercises[0].machineInstanceId).toBe(priorMachine.id);
  expect(persisted.exercises[0].machineSnapshot).toEqual(priorMachine);
  expect(persisted.exercises[1].sets[0].performedSides).toBe("left");
  expect(persisted.exercises[1].sets[0].execution.rom).toBe(
    "lengthened_partial",
  );
  await page
    .getByRole("button", {
      name: "Отметить выполненным: Тяга горизонтального блока, подход 1",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Отметить выполненным: Тяга гантели одной рукой с опорой, подход 1",
      exact: true,
    })
    .click();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
  }
  await page
    .getByRole("button", { name: "Завершить тренировку", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "История тренировок", exact: true }),
  ).toBeVisible();
  const impact = page.getByRole("region", { name: "Нагрузка по журналу на дату тренировки" });
  await expect(impact).toBeHidden();
  await page.locator(".insights-more > summary").click();
  await expect(impact).toContainText("EWMA) за 35 календарных дат");
  await expect(impact).toBeVisible();
  await expect(page.locator(".session-machine-volume")).toBeVisible();
  await expect(page.locator(".session-machine-volume")).toContainText(
    "Блок у окна: 500",
  );
  await page.getByTestId("session-item").first().click();
  const details = page.getByRole("dialog");
  await expect(details.locator(".detail-exercise").first()).toContainText("Блок у окна");
  await expect(details.locator(".detail-set").last()).toContainText("левая · частичная в растянутой позиции");
  await expect(details.locator(".detail-set").last()).not.toContainText("lengthened_partial");
  clean();
});

test("bulk previous-work autofill keeps warmups outside the working-set order", async ({ page }) => {
  const previous = fixture("bench", addCalendarDays(today, -1), 2);
  previous.exercises[0].sets[1].weight = 70;
  previous.exercises[0].sets[1].reps = 8;
  const workout = makeWorkout(["bench"], [], "UTC");
  const base = workout.exercises[0].sets[0];
  workout.exercises[0].sets = [
    { ...base, id: "warm", weight: 20, reps: 5, warmup: true },
    { ...base, id: "work-1", weight: 50, reps: 6, warmup: false },
    { ...base, id: "work-2", weight: 50, reps: 6, warmup: false },
  ];
  await page.addInitScript((value) => {
    localStorage.setItem("tyaga-draft-account:biomechanics", JSON.stringify(value));
  }, newDraft(workout));
  const clean = await preview(page, [previous]);
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  const first = page.locator(".exercise-card").first();
  const weights = first.locator("input[aria-label$=', вес']");
  const reps = first.locator("input[aria-label$=', повторы']");
  await first.locator(".autofill-pill-btn.repeat").click();
  await expect(weights.nth(0)).toHaveValue("20");
  await expect(weights.nth(1)).toHaveValue("60");
  await expect(weights.nth(2)).toHaveValue("70");
  await expect(reps.nth(0)).toHaveValue("5");
  await expect(reps.nth(1)).toHaveValue("10");
  await expect(reps.nth(2)).toHaveValue("8");
  await first.locator(".autofill-pill-btn.progress").click();
  await expect(weights.nth(0)).toHaveValue("20");
  await expect(weights.nth(1)).toHaveValue("62.5");
  await expect(weights.nth(2)).toHaveValue("72.5");
  clean();
});
