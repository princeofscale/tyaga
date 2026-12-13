import { expect, test, type Locator, type Page } from "@playwright/test";
import { LaidDupPlan } from "../../src/domain/LaidDupPlan";
import type { Routine, Workout } from "../../src/lib/types";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";

const MAXES = { squat: 100, bench: 80, deadlift: 140, ohp: 60 };

async function openActiveCycle(page: Page, routines: Routine[], options: { today?: string; workouts?: Workout[] } = {}) {
  await round01Fixture(page, { routines, workouts: options.workouts });
  if (options.today) {
    await page.clock.setFixedTime(new Date(`${options.today}T12:00:00Z`));
    await page.reload();
  }
  await nav(page, "Программы").click();
  const card = page.getByRole("region", { name: "Программа Дэвида Лейда" });
  await expect(card).toBeVisible();
  return card;
}

async function expectTimeline(card: Locator, weeks: number, activeWeek: number) {
  const track = card.locator(".laid-progress-segments");
  const segments = track.locator(".laid-seg");
  await expect(segments).toHaveCount(weeks);
  await expect(segments.nth(activeWeek - 1)).toHaveClass(/\bactive\b/);
  const alignment = await track.evaluate((el) => {
    const rects = [...el.children].map((item) => item.getBoundingClientRect());
    const bounds = el.getBoundingClientRect();
    return {
      verticalOffset: Math.max(...rects.map(({ y, height }) => y + height / 2)) - Math.min(...rects.map(({ y, height }) => y + height / 2)),
      freeSpace: bounds.right - rects[rects.length - 1].right,
    };
  });
  expect(alignment.verticalOffset).toBeLessThan(1);
  expect(alignment.freeSpace).toBeLessThan(1);
}

test.describe("Обзор активного цикла Лейда на телефоне", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });

  test("Неделя разгрузки отделена от посещаемости; видны пропуск, просроченный перенос и занятие на сегодня", async ({ page }) => {
    const routines = LaidDupPlan.routines({
      version: "v2", maxes: MAXES, startMonday: "2026-09-28", extras: true, light: true,
    });
    const legDay = routines.find((r) => r.periodization?.day === "legs1")!;
    const press = routines.find((r) => r.periodization?.day === "push1")!;
    const pull = routines.find((r) => r.periodization?.day === "pull1")!;
    press.occurrenceOverrides = [{ from: "2026-11-10", to: null }];
    pull.occurrenceOverrides = [{ from: "2026-11-11", to: "2026-11-12" }];
    const workout = {
      ...doneWorkout("Первый день разгрузки", "2026-11-09", [["squat", 75, 5, 1]]),
      routineId: legDay.id,
    };
    const card = await openActiveCycle(page, routines, { today: "2026-11-14", workouts: [workout] });
    const overview = card.locator(".laid-overview-block");
    await expect(overview).toContainText("Неделя 7 из 10");
    await expect(overview).toContainText("Меньше подходов и ниже нагрузка, чтобы восстановиться.");
    const tally = card.getByRole("group", { name: "Тренировки текущей недели" });
    await expect(tally).toContainText("Выполнено: 1 из 6");
    await expect(tally).toContainText("Пропущено: 3");
    await expectTimeline(card, 10, 7);
    const tile = (name: string) => card.locator(".laid-day-tile").filter({ has: page.getByText(name, { exact: true }) });
    await expect(tile("Ноги 1")).toContainText("Сделана 9 нояб.");
    await expect(tile("Жим 1")).toContainText("Пропуск отмечен в календаре.");
    await expect(tile("Тяга 1")).toContainText("После переноса на 12 нояб. записи нет.");
    await expect(tile("Ноги 2")).toContainText("В плане на 13 нояб., записи нет.");
    const today = tile("Жим 2");
    await expect(today.locator(".laid-status")).toHaveText("Сегодня");

    const summary = overview.locator("summary");
    await summary.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(summary).toBeFocused();
    const focusStyle = await summary.evaluate((el) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(el);
      return { style: outlineStyle, width: parseFloat(outlineWidth) };
    });
    expect(focusStyle.style).not.toBe("none");
    expect(focusStyle.width).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Enter");
    await expect(overview.getByText("База: RIR 4–5 (без отказа)")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(overview.getByText("База: RIR 4–5 (без отказа)")).toBeHidden();
    const motionSeconds = await overview.locator(".laid-disclosure-chevron")
      .evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
    expect(motionSeconds).toBeLessThanOrEqual(0.001);
    const toolbar = card.getByRole("group", { name: "Управление циклом" });
    const touch = await toolbar.getByRole("button").evaluateAll((buttons) =>
      buttons.map((el) => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })));
    expect(touch).toHaveLength(4);
    expect(touch.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

    for (const [button, dialog] of [
      ["Расписание (10 нед.)", "Расписание на 10 нед."],
      ["Дни недели", "Дни недели · Дэвид Лейд"],
      ["Замены", "Замены упражнений · Дэвид Лейд"],
    ]) {
      await toolbar.getByRole("button", { name: button, exact: true }).click();
      await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await toolbar.getByRole("button", { name: "Обновить максимумы", exact: true }).click();
    await expect(page.getByRole("dialog").getByLabel("1ПМ: жим лёжа")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await today.getByRole("button", { name: "Начать", exact: true }).click();
    await expect(page.locator(".workout-screen")).toBeVisible();
    await expect(page.locator(".workout-screen")).toContainText(/разгрузк/i);
  });
});

test("DUP v3: у второй недели место на полной шкале, выходные следуют шаблону; снятие разгрузки отражает схему пятой недели", async ({ page }) => {
  const routines = LaidDupPlan.routines({
    version: "v3", maxes: MAXES, startMonday: "2026-11-02", extras: true, light: false,
  });
  const friday = routines.find((r) => r.days.includes(4))!;
  friday.days = [3];
  const card = await openActiveCycle(page, routines);
  const overview = card.locator(".laid-overview-block");
  await expect(overview).toContainText("Неделя 2 из 6");
  await expect(overview).toContainText("Выходные в шаблоне: Пт, Вс");
  await expectTimeline(card, 6, 2);
  await expect(overview).toContainText("Разгрузка · 6-я нед.");
  // A v3 cycle without the deload remains six weeks and uses the week-five prescription on week six.
  const noDeload = LaidDupPlan.withDeloadWeek(routines, 5, false);
  await page.unrouteAll({ behavior: "wait" });
  const weekSix = await openActiveCycle(page, noDeload, { today: "2026-12-08" });
  const weekSixOverview = weekSix.locator(".laid-overview-block");
  await expect(weekSixOverview).toContainText("Неделя 6 из 6");
  await expect(weekSixOverview).toContainText("Разгрузка убрана: действует схема пятой недели.");
  await expect(weekSixOverview).toContainText("Реализация");
  await expect(weekSixOverview.locator(".laid-seg.is-deload")).toHaveCount(0);
  await expect(weekSix.locator(".laid-day-tile.is-deload")).toHaveCount(0);

  await page.clock.setFixedTime(new Date("2026-12-15T12:00:00Z"));
  await page.reload();
  await nav(page, "Программы").click();
  await expect(weekSixOverview).toContainText("Цикл завершён");
  await expect(weekSix.getByRole("button", { name: /(?:Вставить|Убрать) разгрузку|Разгрузка \(нед\./ })).toHaveCount(0);
  await expect(weekSix.getByRole("button", { name: "Начать новый цикл", exact: true })).toBeVisible();
});

test("Плавающие недели не показывают выдуманные пропуски и календарную дату завершения", async ({ page }) => {
  const routines = LaidDupPlan.routines({
    maxes: MAXES, weekMode: "rolling", startMonday: "2026-09-28", extras: true, light: false,
  });
  const card = await openActiveCycle(page, routines);
  const overview = card.locator(".laid-overview-block");
  await expect(overview).toContainText("Плавающие недели");
  await expect(overview).toContainText("Неделя 1 из 9");
  await expect(overview).toContainText("Выполнено: 0 из 6");
  await expect(card.locator(".laid-status.missed, .laid-day-calendar-note")).toHaveCount(0);
  await expectTimeline(card, 9, 1);
});
