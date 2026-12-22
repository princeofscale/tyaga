import { expect, test } from "@playwright/test";
import { doneWorkout, mark, round01Fixture, startWith } from "./fixtures/round01";

const bench = "Жим штанги лёжа";
const push = "Разгибание рук на блоке";

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });

test("Мышцы: прямые и косвенные подходы, реальная цель недели и снятие отметки", async ({ page }) => {
  const history = Array.from({ length: 3 }, (_, i) => doneWorkout(`Жим ${i}`, "2026-11-09", [["bench", 60, 8, 3]]));
  const fixture = await round01Fixture(page, { workouts: history });
  await startWith(page, bench, push);
  const trigger = page.getByRole("button", { name: /Подходы и мышцы:/ });
  const modal = page.getByRole("dialog", { name: "Нагрузка по мышцам" });
  const chest = modal.locator(".session-load-row").filter({ has: page.getByText("Грудь", { exact: true }) });
  const tri = modal.locator(".session-load-row").filter({ has: page.getByText("Трицепс", { exact: true }) });
  await trigger.tap();
  await expect(modal).toContainText("Рабочие подходы: 0 из 6");
  await expect(chest).toContainText("Прямые: 0 из 3");
  await expect(modal.getByRole("combobox")).toHaveCount(0);
  await modal.getByRole("button", { name: "Закрыть окно" }).tap();
  for (const n of [1, 2, 3]) await mark(page, n, bench);
  for (const n of [1, 2]) await mark(page, n, push, "30", "10");
  await trigger.press("Enter");
  await expect(chest).toContainText("Всё по списку выполнено");
  await expect(chest).toContainText("Цель недели достигнута · 12 из 12 прямых");
  await expect(tri).toContainText("Пересечение: Трёхглавая плеча");
  await tri.locator("summary").press("Space");
  await expect(tri).toContainText("3,5 экв. подх.");
  await expect(tri).toContainText("Помощь: 3 × 0,5 = 1,5");
  await expect(tri).toContainText("С понедельника: 2 из 10 прямых");
  await expect(tri).not.toContainText("Всё по списку выполнено");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.getByRole("button", { name: `Снять отметку: ${push}, подход 2`, exact: true }).tap();
  await trigger.tap();
  await expect(tri).toContainText("Прямые: 1 из 3");
  await expect(tri).toContainText("2,5 экв. подх.");
  expect(fixture.errors).toEqual([]);
});

test("В зале: акцент из каталога, амплитуда одного подхода, сохранение таймера, черновика и истории", async ({ page }) => {
  const fixture = await round01Fixture(page, { workoutView: "gym", workouts: [doneWorkout("Жим", "2026-11-07", [["bench", 60, 8, 3]])] });
  await startWith(page, bench);
  await mark(page, 1);
  await mark(page, 2);
  await page.getByRole("button", { name: "Приостановить таймер" }).tap();
  const rest = page.locator(".rest-digits");
  const time = await rest.textContent();
  const trigger = page.getByRole("button", { name: /Подходы и мышцы:/ });
  const dialog = page.getByRole("dialog", { name: "Нагрузка по мышцам" });
  const chest = dialog.locator(".session-load-row").filter({ has: page.getByText("Грудь", { exact: true }) });
  await trigger.tap();
  await chest.locator("summary").tap();
  await expect(chest).toContainText("Акцент по каталогу · в растяжении: 2");
  const technique = dialog.getByText("Амплитуда по подходам", { exact: true });
  await technique.tap();
  const selects = dialog.getByRole("combobox");
  await expect(selects).toHaveCount(2);
  await selects.first().selectOption("shortened_partial");
  await expect(selects.last()).toHaveValue("");
  await expect(chest).toContainText("Частичная амплитуда по записи · в сокращении: 1");
  await expect(chest).toContainText("Акцент по каталогу · в растяжении: 1");
  for (const zoom of [100, 150, 200]) {
    await page.evaluate(percent => { document.documentElement.style.fontSize = `${percent}%`; }, zoom);
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await dialog.locator("summary, select").evaluateAll(els => els.every(el => el.getBoundingClientRect().height >= 44))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(rest).toHaveText(time!);
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().tap();
  await expect(rest).toHaveText(time!);
  await trigger.tap();
  await technique.tap();
  await expect(selects.first()).toHaveValue("shortened_partial");
  await expect(selects.last()).toHaveValue("");
  await dialog.getByRole("button", { name: "Закрыть окно" }).tap();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
  expect(fixture.savedBodies[0].exercises[0].sets[0].execution?.rom).toBe("shortened_partial");
  expect(fixture.savedBodies[0].exercises[0].sets[1].execution?.rom).toBeUndefined();
  await page.locator(".insights-more > summary").first().tap();
  const impact = page.getByRole("region", { name: "Нагрузка по журналу на дату тренировки" }).first();
  await impact.locator("summary").tap();
  await expect(impact).toContainText(/в растяжении .+в сокращении .+по записи и каталогу/);
  expect(fixture.errors).toEqual([]);
});
