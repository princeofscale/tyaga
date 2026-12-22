import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped, smallTargets } from "./fixtures/touch";

const dates = ["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"];
const bench = "Жим штанги лёжа";
test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, reducedMotion: "reduce", locale: "ru-RU", timezoneId: "Europe/Saratov" });

async function open(page: Page) {
  await nav(page, "Прогресс").tap();
  const region = page.getByRole("region", { name: "Личная динамика", exact: true });
  await expect(region).toHaveCount(0);
  await page.locator(".progress-disclosure > summary").filter({ hasText: "Где замедлился прогресс" }).tap();
  await expect(region).toBeVisible();
  return region;
}

test("Личная динамика: два жима, фильтр основных мышц, даты и переходы на конкретный подход и график варианта", async ({ page }) => {
  const workouts = dates.map((date, i) => {
    const w = doneWorkout(`Занятие ${i + 1}`, date, [["bench", 80, 8, 3], ["incline-bar", 60, 6, 2], ["squat", 90 + 5 * i, 8, 2]]);
    const e = w.exercises[0];
    e.execution = { grip: "Узкий хват" };
    e.sets[2].reps = [8, 8, 6, 5][i];
    e.sets.unshift({ ...e.sets[0], id: `warm-${i}`, weight: 40, warmup: true });
    return w;
  });
  const fixture = await round01Fixture(page, { workouts });
  const report = await open(page);
  await expect(report).toContainText("Спад повторов или плато: 2 из 2");
  await expect(report).toContainText("Нагрузка менялась");
  const muscles = report.getByRole("region", { name: "Основные мышцы" });
  await expect(muscles).toContainText("не сила мышц");
  const chest = muscles.getByRole("button", { name: /Грудь/ });
  await expect(chest).toContainText("Сравнили: 2 из 2");
  await chest.tap();
  await expect(chest).toHaveAttribute("aria-pressed", "true");
  const rows = report.getByRole("region", { name: "Динамика упражнений" });
  await expect(rows.getByRole("article")).toHaveCount(2);
  await expect(rows).not.toContainText("Приседания со штангой");
  await expect(rows).toContainText("Возможное плато");
  const toggle = rows.getByRole("button", { name: new RegExp(bench) });
  await expect(toggle).toContainText("Узкий хват");
  await expect(toggle).toContainText("24 → 24 → 22 → 21 повт.");
  await toggle.press("Enter");
  await expect(rows.locator("time")).toHaveText(["19 окт. 2026", "26 окт. 2026", "2 нояб. 2026", "9 нояб. 2026"]);
  await expect(rows).toContainText("В обеих последних сериях меньше повторов");
  const source = rows.getByRole("button", { name: /^Открыть подход: 9 нояб. 2026, №3/ });
  await source.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Занятие 4", exact: true });
  const highlighted = dialog.getByRole("group", { name: `Исходный подход: ${bench}` });
  await expect(highlighted).toBeFocused();
  await expect(highlighted).toContainText("80 кг × 5");
  await expect(dialog).toContainText("40 кг");
  await expect(dialog).toContainText("Приседания со штангой");
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  await report.locator("summary").tap();
  for (const size of [100, 200]) {
    await page.evaluate(value => { document.documentElement.style.fontSize = `${value}%`; }, size);
    expect(await clipped(page, ".personal-trends")).toEqual({ wide: [], overlaps: [] });
    expect(await report.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    expect((await smallTargets(page)).filter(item => item.cls.includes("pt-") || item.parent.includes("pt-"))).toEqual([]);
  }
  await rows.getByRole("button", { name: `График: ${bench} · Узкий хват` }).press("Enter");
  const panel = page.getByRole("tabpanel", { name: "Сила" });
  await expect(panel).toBeFocused();
  await expect(panel.getByLabel(`Упражнение: ${bench}`, { exact: true })).toBeVisible();
  await expect(panel.getByRole("region", { name: "Сравнение подходов" })).toContainText("8 + 8 + 5 = 21 повт.");
  expect(fixture.savedBodies).toHaveLength(0);
  expect(fixture.errors).toEqual([]);
});

test("Личная динамика: пропуск запаса, смена веса и короткая история объясняют отсутствие вывода", async ({ page }) => {
  const workouts = dates.map(date => doneWorkout(date, date, [["bench", 80, 8, 3], ["squat", 90, 8, 3]]));
  workouts[2].exercises[0].sets[1].rir = null;
  workouts[3].exercises[1].sets.forEach(set => { set.weight = 95; set.reps = 5; });
  workouts.push(doneWorkout("Только один жим", "2026-11-10", [["incline-bar", 60, 6, 2]]));
  const fixture = await round01Fixture(page, { workouts });
  const report = await open(page);
  await expect(report).toContainText("Пока недостаточно сопоставимых серий");
  await expect(report).toContainText("Мало сопоставимых упражнений");
  await expect(report).toContainText("Дней с записями: 1 из 4");
  await expect(report).toContainText("Не хватает RIR");
  await expect(report).toContainText("Нагрузка менялась");
  await expect(report).not.toContainText("Возможное плато");
  await report.getByRole("button", { name: /Не хватает RIR/ }).tap();
  await expect(report).toContainText("Пропуск не означает подход до отказа");
  await expect(report.getByRole("button", { name: /2 нояб. 2026, №2 .*RIR не указан/ })).toBeVisible();
  expect(fixture.errors).toEqual([]);
});
