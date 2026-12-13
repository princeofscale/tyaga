import { test, expect, type Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nav, round01Fixture, startWith, doneWorkout } from "./fixtures/round01";
import { clipped } from "./fixtures/touch";
import { BENCH, SIZES, overflow, round11Mobile } from "./fixtures/round11";
import { LaidDupPlan } from "../../src/domain/LaidDupPlan";
import type { LaidMaxes, Routine, Workout } from "../../src/lib/types";

/** Раунд 11: программы Лейда, расписание и восстановление циклов из копии. */
test.use(round11Mobile);

// ───────────── REQ01: Лейд — «Повторить прошлые» и «+2,5 кг» ─────────────
const MAXES: LaidMaxes = { squat: 100, bench: 80, deadlift: 140, ohp: 60 };
const sixRoutines = (startMonday = "2026-11-09") => LaidDupPlan.routines({ maxes: MAXES, extras: true, light: false, startMonday }).map((r) => ({ ...r, revision: 1 }));
/** Приложение + программы в памяти: GET /api/product отдаёт их, PUT сохраняет. */
async function appWith(page: Page, routines: Routine[], workouts: Workout[] = []) {
  await round01Fixture(page, { workouts });
  const store = [...routines];
  await page.route("**/api/product", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ routines: store, favorites: [], customExercises: [] }) }),
  );
  await page.reload();
  return store;
}
const card = (page: Page, exercise: string) => page.locator("article.exercise-card").filter({ has: page.getByRole("heading", { name: exercise, exact: true }) });
const weightOf = (page: Page, exercise: string, n: number) => page.getByLabel(`${exercise}, подход ${n}, вес`, { exact: true });
/** Раскрыть спойлер «Отдельные дни цикла Лейда» на экране «Программы». */
async function openLaidDays(page: Page) {
  const disclosure = page.locator("details.laid-routines-disclosure").first();
  await disclosure.waitFor({ state: "attached", timeout: 15_000 }).catch(() => {});
  if (await disclosure.count()) await disclosure.evaluate((el) => ((el as HTMLDetailsElement).open = true));
}
async function startProgram(page: Page, name: string) {
  await nav(page, "Программы").click();
  await openLaidDays(page);
  await page.locator("article.routine-card").filter({ has: page.getByRole("heading", { name, exact: true }) }).getByRole("button", { name: "Начать", exact: true }).click();
}
const HISTORY = () => [
  doneWorkout("Жим раньше", "2026-11-03", [["bench", 90, 3, 2], ["fly-db-flat", 12.5, 11, 2]]),
  doneWorkout("Верх раньше", "2026-11-04", [["bench", 70, 8, 2]]),
];
/** Плашка плана недели на самом подходе (её помечает класс laid-plan-banner). */
const PLAN_NOTE = ".progression-banner.laid-plan-banner";
const PLUS = "+2.5 кг";

for (const size of SIZES) {
  test(`R11-REQ01: «Лейд · Жим 1» — у жима лёжа нет «Повторить прошлые» и «+2,5 кг», есть строка про вес по плану; план цел; вспомогательные с кнопками ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await appWith(page, sixRoutines(), HISTORY());
    await startProgram(page, "Лейд · Жим 1");
    const bench = card(page, BENCH);
    await expect(weightOf(page, BENCH, 1)).toHaveValue("75");
    await expect(weightOf(page, BENCH, 2)).toHaveValue("67.5");
    await expect(bench.locator(PLAN_NOTE)).toBeVisible();
    await expect(bench.getByRole("button", { name: /Повторить прошлые/ })).toHaveCount(0);
    await expect(bench.getByRole("button", { name: PLUS, exact: true })).toHaveCount(0);
    // вспомогательное с весом из истории: кнопки есть и работают
    const fly = card(page, "Разведения гантелей лёжа");
    await expect(fly.locator(PLAN_NOTE)).toHaveCount(0);
    await expect(fly.getByRole("button", { name: PLUS, exact: true })).toBeVisible();
    await fly.getByRole("button", { name: /Повторить прошлые: 12,5 × 11/ }).click();
    await expect(weightOf(page, "Разведения гантелей лёжа", 1)).toHaveValue("12.5");
    await expect(page.getByLabel("Разведения гантелей лёжа, подход 1, повторы", { exact: true })).toHaveValue("11");
    // жим лёжа после любых нажатий остался по плану
    await expect(weightOf(page, BENCH, 1)).toHaveValue("75");
    await expect(weightOf(page, BENCH, 4)).toHaveValue("67.5");
    // ручная правка тяжёлого подхода сохраняется, план и остальные подходы не меняются
    await weightOf(page, BENCH, 1).fill("77.5");
    await expect(weightOf(page, BENCH, 1)).toHaveValue("77.5");
    await expect(bench.getByText(/Тяжёлый подход: 1 × 1 повторение · 95 % от 1ПМ \(80 кг\) = 75 кг/)).toBeVisible();
    await expect(weightOf(page, BENCH, 2)).toHaveValue("67.5");
    await page.waitForTimeout(500);
    await expect(weightOf(page, BENCH, 1)).toHaveValue("77.5");
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    expect((await clipped(page, "main")).wide).toEqual([]);
  });
}

test("R11-REQ01: базовое упражнение остальных дней Лейда (Ноги 1/2, Тяга 1/2, Жим 2) тоже без «Повторить прошлые» и «+2,5 кг»", async ({ page }) => {
  test.setTimeout(150_000);
  const hist = [
    doneWorkout("Ноги раньше", "2026-11-03", [["squat", 90, 5, 2]]),
    doneWorkout("Тяга раньше", "2026-11-04", [["deadlift-bar", 120, 3, 2]]),
    doneWorkout("Жим 2 раньше", "2026-11-05", [["ohp-bar", 50, 5, 2]]),
  ];
  await appWith(page, sixRoutines(), hist);
  for (const [name, exercise] of [["Лейд · Ноги 1", "Приседания со штангой"], ["Лейд · Ноги 2", "Приседания со штангой"], ["Лейд · Тяга 1", "Становая тяга со штангой"], ["Лейд · Тяга 2", "Становая тяга со штангой"], ["Лейд · Жим 2", "Жим штанги стоя"]] as const) {
    await startProgram(page, name);
    const lift = card(page, exercise);
    await expect(lift.locator(PLAN_NOTE), name).toBeVisible();
    await expect(lift.getByRole("button", { name: /Повторить прошлые/ }), name).toHaveCount(0);
    await expect(lift.getByRole("button", { name: PLUS, exact: true }), name).toHaveCount(0);
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    const yes = page.getByRole("button", { name: "Да, отменить тренировку", exact: true });
    if (await yes.isVisible().catch(() => false)) await yes.click();
  }
});

test("R11-REQ01: обычная программа — «Повторить прошлые» и «+2,5 кг» как раньше", async ({ page }) => {
  test.setTimeout(120_000);
  const plain = { ...sixRoutines()[1], id: "plain-upper", name: "Верх / низ", periodization: undefined, days: [1] } as Routine;
  await appWith(page, [plain], HISTORY());
  await startProgram(page, "Верх / низ");
  const bench = card(page, BENCH);
  await expect(bench.getByText(PLAN_NOTE)).toHaveCount(0);
  await expect(bench.getByRole("button", { name: /Повторить прошлые/ })).toBeVisible();
  await bench.getByRole("button", { name: /Повторить прошлые/ }).click();
  await expect(weightOf(page, BENCH, 1)).toHaveValue("70");
  await bench.getByRole("button", { name: PLUS, exact: true }).click();
  await expect(weightOf(page, BENCH, 1)).toHaveValue("72.5");
});

test("R11-REQ01: пустая тренировка — кнопки как раньше", async ({ page }) => {
  test.setTimeout(90_000);
  await round01Fixture(page, { workouts: HISTORY() });
  await startWith(page, BENCH);
  const bench = card(page, BENCH);
  await expect(bench.getByText(PLAN_NOTE)).toHaveCount(0);
  await expect(bench.getByRole("button", { name: /Повторить прошлые/ })).toBeVisible();
  await expect(bench.getByRole("button", { name: PLUS, exact: true })).toBeVisible();
});

// ───────────── REQ03: «Восстановление из копии» и второй цикл Лейда ─────────────
const backupDir = mkdtempSync(join(tmpdir(), "tyaga-r11-e2e-"));
const cycleAt = (startMonday: string) => LaidDupPlan.routines({ maxes: MAXES, extras: true, light: false, startMonday }).map((r) => ({ ...r, revision: 1 }));
const NOTICE = "В копии есть цикл Лейда (старт 19 янв.), а у тебя уже есть свой (старт 16 нояб.). После импорта будут два цикла.";
function backupWith(name: string, routines: Routine[]) {
  const path = join(backupDir, name);
  writeFileSync(path, JSON.stringify({ format: "tyaga-backup", version: 5, workouts: [], routines, customExercises: [], favorites: [] }));
  return path;
}
async function restoreDialog(page: Page, file: string) {
  await nav(page, "Сегодня").click();
  await page.getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("button", { name: /Резервная копия/ }).click();
  await page.getByRole("button", { name: "Восстановить из файла", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Восстановление из копии", exact: true });
  await dialog.getByLabel("Файл истории тренировок").setInputFiles(file);
  await dialog.getByRole("button", { name: "Показать предпросмотр", exact: true }).click();
  await expect(dialog.getByRole("region", { name: "Что в копии" })).toBeVisible();
  return dialog;
}
async function routineRestores(page: Page) {
  const sent: string[] = [];
  await page.route("**/api/import/metadata", async (route) => {
    const body = route.request().postDataJSON();
    if (body.kind === "routines") sent.push(...body.items.map((r: Routine) => r.id));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idMap: {}, exercises: [] }) });
  });
  return sent;
}

for (const size of SIZES) {
  test(`R11-REQ03: у аккаунта уже есть цикл Лейда, в копии другой — строка над «Импортировать»; со снятым чекбоксом строки нет и программы не добавляются ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const copy = cycleAt("2026-01-19");
    await round01Fixture(page, { routines: cycleAt("2026-11-16") });
    const sent = await routineRestores(page);
    const dialog = await restoreDialog(page, backupWith("two-cycles.json", copy));
    const notice = dialog.getByText(NOTICE, { exact: true });
    await expect(notice).toBeVisible();
    const go = dialog.getByRole("button", { name: "Импортировать", exact: true });
    const [n, g] = [await notice.boundingBox(), await go.boundingBox()];
    expect(n!.y + n!.height, "строка стоит над «Импортировать»").toBeLessThanOrEqual(g!.y);
    expect((await clipped(page, "[role=dialog]")).wide).toEqual([]);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    // со снятым «Перенести программы» циклов не прибавится: строки нет, программы не уходят
    const programs = dialog.getByLabel(/^Перенести программы/);
    await programs.uncheck();
    await expect(notice).toHaveCount(0);
    await go.click();
    await expect(dialog.getByRole("status", { name: "Итог восстановления" })).toBeVisible();
    expect(sent).toEqual([]);
  });
}

test("R11-REQ03: с галочкой — все шесть программ уходят на восстановление; итог «Восстановление завершено»; повторное восстановление циклов не плодит", async ({ page }) => {
  test.setTimeout(120_000);
  const copy = cycleAt("2026-01-19");
  const store: Routine[] = cycleAt("2026-11-16");
  await round01Fixture(page, { routines: store });
  // сервер восстанавливает программу под новым id, но с тем же cycleId и днём; повтор пропускает уже перенесённое
  const sent: string[] = [];
  await page.route("**/api/import/metadata", async (route) => {
    const body = route.request().postDataJSON();
    if (body.kind === "routines")
      for (const r of body.items as Routine[]) {
        sent.push(r.id);
        if (!store.some((e) => e.id === `restore:${r.id}` || e.id === r.id)) store.push({ ...r, id: `restore:${r.id}` });
      }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ idMap: {}, exercises: [] }) });
  });
  await page.route("**/api/product", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ routines: store, favorites: [], customExercises: [] }) }));
  await page.reload();
  const file = backupWith("again.json", copy);
  const dialog = await restoreDialog(page, file);
  await expect(dialog.getByText(NOTICE, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Импортировать", exact: true }).click();
  const result = dialog.getByRole("status", { name: "Итог восстановления" });
  await expect(result).toContainText("Восстановление завершено.");
  expect(sent).toHaveLength(6);
  await result.getByRole("button", { name: "Закрыть", exact: true }).click();
  expect(new Set(store.map((r) => r.periodization!.cycleId)).size, "ровно два цикла: свой и подтверждённый").toBe(2);
  // повторное восстановление: цикл уже на месте — строки нет, «Новых 0», новых циклов нет
  await page.reload();
  const again = await restoreDialog(page, file);
  await expect(again.getByText(/После импорта будут/)).toHaveCount(0);
  await expect(again.getByRole("region", { name: "Что в копии" })).toContainText("Программы: 6");
  await expect(again.getByRole("region", { name: "Что в копии" })).toContainText("Новых 0 · Уже есть 6 · Отличаются 0");
  await again.getByRole("button", { name: "Импортировать", exact: true }).click();
  await expect(again.getByRole("status", { name: "Итог восстановления" })).toBeVisible();
  expect(new Set(store.map((r) => r.periodization!.cycleId)).size).toBe(2);
  expect(store).toHaveLength(12);
});

test("R11-REQ03: цикла у аккаунта нет или в копии нет периодизации — строки нет", async ({ page }) => {
  test.setTimeout(120_000);
  const plainProgram = { ...cycleAt("2026-01-19")[0], id: "plain-copy", periodization: undefined } as Routine;
  await round01Fixture(page, { routines: [{ ...plainProgram, id: "plain-mine" }] });
  let dialog = await restoreDialog(page, backupWith("no-mine.json", cycleAt("2026-01-19")));
  await expect(dialog.getByText(/После импорта будут/)).toHaveCount(0);
  await page.route("**/api/product", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ routines: cycleAt("2026-11-16"), favorites: [], customExercises: [] }) }));
  await page.reload();
  dialog = await restoreDialog(page, backupWith("no-laid.json", [plainProgram]));
  await expect(dialog.getByText(/После импорта будут/)).toHaveCount(0);
});

// ───────────── REQ04: Лейд — неделя 10 и подписи ─────────────
const setToday = async (page: Page, iso: string) => {
  await page.clock.setFixedTime(new Date(`${iso}T12:00:00Z`));
  await page.reload();
};
const dlg = (page: Page) => page.getByRole("dialog");
const programs = (page: Page) => nav(page, "Программы").click();

for (const size of SIZES) {
  test(`R11-REQ04 / 1: неделя 10 — у дней без тренировки серая «Цикл закончен», красной «Пропущена» нет; недели 1–8 и сделанные дни как были ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const routines = sixRoutines();
    const done = { ...doneWorkout("Лейд · Жим 1", "2027-01-05", [["bench", 75, 1, 1]]), routineId: routines[1].id };
    await appWith(page, routines, [done]);
    await setToday(page, "2027-01-12");
    await programs(page);
    const lead = page.getByLabel("Программа Дэвида Лейда");
    await expect(lead.locator(".laid-overview-block")).toContainText("Цикл завершён");
    await expect(lead.locator(".laid-overview-block")).toContainText("В карточках дней — схема последней недели.");
    await expect(lead.locator(".laid-status.missed")).toHaveCount(0);
    await expect(lead.locator(".laid-status.ended")).toHaveCount(5);
    await expect(lead.locator(".laid-status.ended").first()).toHaveText("Цикл закончен");
    await expect(lead.locator(".laid-status.done")).toHaveText(["Сделана 5 янв."]);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    await lead.getByRole("button", { name: "Расписание (9 нед.)", exact: true }).click();
    const d = dlg(page);
    const weeks = d.locator(".laid-week-card");
    await expect(weeks).toHaveCount(9);
    for (let w = 0; w < 8; w++) await expect(weeks.nth(w).locator(".laid-status.missed"), `неделя ${w + 1}`).toHaveCount(6);
    await expect(weeks.nth(8).locator(".laid-status.missed")).toHaveCount(0);
    await expect(weeks.nth(8).locator(".laid-status.ended")).toHaveCount(5);
    await expect(weeks.nth(8).locator(".laid-status.done")).toHaveText(["Сделана 5 янв."]);
    const chips = await d.locator(".laid-status").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().height > 26).map((el) => (el as HTMLElement).innerText));
    expect(chips).toEqual([]);
    expect((await clipped(page, "dialog[open]")).wide).toEqual([]);
  });
}

test("R11-REQ04 / 1: на неделе 9 пропущенный день — по-прежнему красная «Пропущена»", async ({ page }) => {
  test.setTimeout(90_000);
  await appWith(page, sixRoutines(), []);
  await setToday(page, "2027-01-08");
  await programs(page);
  const lead = page.getByLabel("Программа Дэвида Лейда");
  await expect(lead).toContainText("Неделя 9");
  await expect(lead.locator(".laid-status.missed").first()).toHaveText("Пропущена");
  await expect(lead.locator(".laid-status.ended")).toHaveCount(0);
});

test("R11-REQ04 / 2 + QA-05: копия программы Лейда — у жима подпись «из истории» есть, когда вес истории не совпадает с полем; пропадает, когда совпадает", async ({ page }) => {
  test.setTimeout(120_000);
  await appWith(page, sixRoutines(), HISTORY());
  await programs(page);
  await openLaidDays(page);
  await page.getByRole("button", { name: "Копировать программу Лейд · Жим 1", exact: true }).click();
  const d = dlg(page);
  await expect(d.getByRole("heading", { name: "Программа" }).first()).toBeVisible();
  const row = (name: string) => d.locator("li, article, .routine-exercise").filter({ has: page.getByText(name, { exact: true }) }).last();
  // История жима — 70 × 8, в поле веса плана 75: старт будет с 70, и подпись это говорит (QA-R11-05); 12,5 — у упражнения без веса
  await expect(d.getByText(/Начнёшь с веса из истории: 12,5 кг/)).toHaveCount(1);
  await expect(d.getByText(/Начнёшь с веса из истории: 70 кг/)).toHaveCount(1);
  await expect(row("Разведения гантелей лёжа")).toContainText("Начнёшь с веса из истории: 12,5 кг");
});

for (const size of SIZES) {
  test(`R11-REQ04 / 3–4: «Добавить к оригиналу» — число подходов из плана; «по истории ≈ N кг» называет окно; подписи не обрезаны ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await appWith(page, [], [doneWorkout("Жим", "2026-11-02", [["bench", 100, 8, 3]])]);
    await programs(page);
    await page.getByRole("button", { name: /Дэвид Лейд · DUP/ }).click();
    const d = dlg(page);
    const extras = d.getByRole("switch", { name: /Добавить к оригиналу/ });
    await expect(extras).toContainText("+24 подхода в неделю");
    await extras.click();
    await expect(extras).toContainText("Без добавок: 117 подходов в неделю");
    await expect(extras).not.toContainText("+24");
    await extras.click();
    await expect(extras).toContainText("+24 подхода в неделю");
    // По умолчанию показан тренировочный максимум, а не полный 1ПМ.
    await expect(d.getByRole("button", { name: "ТМ 92,5 % ≈ 117,5 кг (1ПМ 126,7)" })).toBeVisible();
    await d.getByRole("button", { name: "ТМ 92,5 % · вкл", pressed: true }).click();
    await expect(d.getByRole("button", { name: "по истории ≈ 126,7 кг (Эпли)" })).toBeVisible();
    await expect(d.locator(".laid-estimate-row").filter({ hasText: "126,7 кг" }).getByText("за 26 недель", { exact: true })).toBeVisible();
    expect((await clipped(page, "dialog[open]")).wide).toEqual([]);
    expect(await d.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  });
}

test("R11-REQ04 / 4: «Можно обновить максимум» называет окно в 28 дней, а «по истории» в расписании — окно в 26 недель", async ({ page }) => {
  test.setTimeout(120_000);
  const strong = doneWorkout("Жим", "2026-11-09", [["bench", 90, 1, 1]]);
  await appWith(page, sixRoutines(), [strong]);
  await programs(page);
  const lead = page.getByLabel("Программа Дэвида Лейда");
  await expect(lead.getByText("Можно обновить максимум:")).toBeVisible();
  await expect(lead.getByText("Оценка — по подходам за 28 дней.")).toBeVisible();
  await lead.getByRole("button", { name: "Расписание (9 нед.)", exact: true }).click();
  await expect(dlg(page).getByText("«История» — лучшая оценка 1ПМ (Эпли) за 26 недель.")).toBeVisible();
  await expect(dlg(page).getByText("Оценка — по подходам за 28 дней.")).toBeVisible();
});

// ───────────── Доработка 1: QA-R11-03 (строки в списке программ на неделе 10) ─────────────
for (const size of [SIZES[0], SIZES[2]]) {
  test(`R11-QA-03: неделя 10 — в списке программ нет красной «Пропущена», у пяти программ «Цикл закончен», сделанная — «Сделана» ${size.width}×${size.height}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    const routines = sixRoutines();
    const done = { ...doneWorkout("Лейд · Жим 1", "2027-01-05", [["bench", 75, 1, 1]]), routineId: routines[1].id };
    await appWith(page, routines, [done]);
    await setToday(page, "2027-01-12");
    await programs(page);
    const rows = page.locator("article.routine-card .laid-routine-line");
    await expect(rows).toHaveCount(6);
    await expect(rows.locator(".laid-status.missed")).toHaveCount(0);
    await expect(rows.locator(".laid-status.ended")).toHaveCount(5);
    await expect(rows.locator(".laid-status.ended").first()).toHaveText("Цикл закончен");
    await expect(rows.locator(".laid-status.done")).toHaveText(["Сделана 5 янв."]);
    await expect(page.locator(".laid-status.missed")).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    expect((await clipped(page, "main")).wide).toEqual([]);
  });
}

test("R11-QA-05: копия Лейда — если вес из истории совпадает с весом в поле, подписи нет", async ({ page }) => {
  test.setTimeout(120_000);
  // жим 75 × 1 в истории: тот же вес, что у плана недели 1 (75)
  await appWith(page, sixRoutines(), [doneWorkout("Жим раньше", "2026-11-03", [["bench", 75, 1, 1]])]);
  await programs(page);
  await openLaidDays(page);
  await page.getByRole("button", { name: "Копировать программу Лейд · Жим 1", exact: true }).click();
  const d = dlg(page);
  await expect(d.getByText(/Начнёшь с веса из истории: 75 кг/)).toHaveCount(0);
});
