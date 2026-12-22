import { expect, test, type Page } from "@playwright/test";
import { doneWorkout, nav, round01Fixture } from "./fixtures/round01";
import { clipped } from "./fixtures/touch";

test.use({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: "reduce", locale: "ru-RU" });

async function openCalendar(page: Page) {
  await nav(page, "Прогресс").tap();
  const calendar = page.getByRole("region", { name: "Активность по датам" });
  const summary = page.locator("summary").filter({ hasText: "Календарь прогресса" });
  await expect(summary).toBeVisible();
  await expect(calendar).toHaveCount(0);
  await summary.press("Enter");
  await expect(calendar).toBeVisible();
  return calendar;
}

test("Календарь: одинаковые дни прошлой недели, две тренировки за день, выбор с клавиатуры и полная исходная запись", async ({ page }) => {
  const morning = doneWorkout("Утренний жим", "2026-11-09", [["bench", 80, 8, 2], ["squat", 90, 5, 1]]);
  morning.createdAt = "2026-11-09T05:00:00Z";
  const sets = morning.exercises[0].sets;
  sets.unshift({ ...sets[0], id: "warm", warmup: true, weight: 40 });
  const fixture = await round01Fixture(page, { workouts: [
    doneWorkout("До начала", "2026-10-04", [["bench", 50, 5, 2]]),
    doneWorkout("Конец октября", "2026-10-31", [["bench", 50, 5, 3]]),
    doneWorkout("Понедельник", "2026-11-02", [["bench", 55, 5, 1]]),
    doneWorkout("Прошлый четверг", "2026-11-05", [["bench", 55, 5, 2]]),
    doneWorkout("Вечер", "2026-11-09", [["body-squat", 0, 10, 1]]), morning,
    doneWorkout("Вторник", "2026-11-10", [["bench", 70, 5, 1]]),
  ] });
  const calendar = await openCalendar(page);
  const button = (name: string | RegExp) => calendar.getByRole("button", { name, exact: typeof name === "string" });
  const days = calendar.getByRole("toolbar");
  await expect(days.getByRole("button")).toHaveCount(7);
  await expect(button("Следующая неделя")).toBeDisabled();
  await expect(button(/^Ср, 11 нояб./)).toBeDisabled();
  await expect(calendar).toContainText("3 тренировки · 5 рабочих подходов");
  await expect(calendar).toContainText("дней с тренировкой 2 из 2");
  await expect(calendar).toContainText("2–3 нояб. 2026 → 9–10 нояб. 2026");
  await expect(calendar).toContainText("1 → 5 (+4)");
  const monday = button(/^Пн, 9 нояб. 2026: 2 тренировки, 4 рабочих подхода/);
  const tuesday = button(/^Вт, 10 нояб./);
  await tuesday.press("ArrowLeft");
  await expect(monday).toBeFocused();
  await expect(monday).toHaveAttribute("aria-pressed", "true");
  await expect(button(/^Открыть тренировку:/)).toHaveCount(2);
  const source = button(/^Открыть тренировку: 1\. Утренний жим/);
  await source.press("Enter");
  const modal = page.getByRole("dialog", { name: morning.name, exact: true });
  const highlighted = modal.getByRole("group", { name: "Исходный подход: Жим штанги лёжа" });
  await expect(highlighted).toBeFocused();
  await expect(highlighted).toContainText("80 кг × 8");
  await expect(modal).toContainText("40 кг");
  await expect(modal).toContainText("Приседания со штангой");
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  await monday.press("End");
  await expect(tuesday).toBeFocused();
  await button(/^Лучший день · 9 нояб./).tap();
  await expect(monday).toHaveAttribute("aria-pressed", "true");
  await button("Месяц").tap();
  await expect(days.getByRole("button")).toHaveCount(30);
  await expect(calendar).toContainText("1–10 окт. 2026 → 1–10 нояб. 2026");
  await expect(calendar).toContainText("2 → 8 (+6)");
  await expect(calendar).toContainText("недель 2 из 3");
  await monday.press("ArrowUp");
  await expect(button(/^Пн, 2 нояб./)).toBeFocused();
  await button("Предыдущий месяц").tap();
  await expect(calendar).toContainText("Октябрь 2026");
  await expect(calendar).toContainText("Полные периоды");
  await expect(days.getByRole("button")).toHaveCount(31);
  await button("Следующий месяц").tap();
  await expect(button("Следующий месяц")).toBeDisabled();
  await button("Сегодня").tap();
  await expect(tuesday).toHaveAttribute("aria-pressed", "true");
  await monday.tap();
  for (const width of [320, 420]) {
    await page.setViewportSize({ width, height: 720 });
    for (const size of [100, 200]) {
      await page.evaluate(n => { document.documentElement.style.fontSize = `${n}%`; }, size);
      expect(await clipped(page, ".progress-calendar")).toEqual({ wide: [], overlaps: [] });
      expect(await calendar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(await calendar.getByRole("button").evaluateAll(buttons => buttons.filter(button => {
        const box = button.getBoundingClientRect();
        return box.width < 43.5 || box.height < 43.5;
      }).map(button => button.getAttribute("aria-label") ?? button.textContent))).toEqual([]);
    }
  }
  expect(fixture.savedBodies).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Календарь: переход на пустую неделю не оставляет прошлый лучший день или ссылку", async ({ page }) => {
  const fixture = await round01Fixture(page, { workouts: [doneWorkout("Сегодняшняя", "2026-11-10", [["bench", 60, 6, 1]])] });
  const calendar = await openCalendar(page);
  const source = calendar.getByRole("button", { name: /Открыть тренировку/ });
  await expect(source).toHaveCount(1);
  await calendar.getByRole("button", { name: "Предыдущая неделя" }).tap();
  await expect(calendar).toContainText("дней с тренировкой 0 из 7");
  await expect(calendar).toContainText("Нет рабочих подходов");
  await expect(calendar).not.toContainText("Лучший день");
  await expect(source).toHaveCount(0);
  await calendar.getByRole("button", { name: "Следующая неделя" }).tap();
  await expect(source).toHaveCount(1);
  expect(fixture.errors).toEqual([]);
});
