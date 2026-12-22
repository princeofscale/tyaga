import type { Locator } from "@playwright/test";
import { beginSession, expect, test } from "./device";

test("Офлайн: прибавка повторов после сохранения, в истории и на графике из SQLite", async ({ page }) => {
  const finish = async () => {
    await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
    await page.getByText("Тренировка сохранена", { exact: true }).waitFor();
  };
  const checkComparison = async (container: Locator) => {
    await container.locator(".session-compare > summary").tap();
    const bench = container.locator(".session-compare .session-compare-row").filter({ hasText: "Жим штанги лёжа" });
    await expect(bench).toBeVisible();
    await expect(bench).toContainText("+2 повт.");
  };
  // createdAt задаётся при старте: две разные тренировки одного дня, сначала 10, затем 12 повторов.
  await page.clock.setFixedTime(new Date("2026-11-10T08:00:00Z"));
  await beginSession(page);
  await finish();
  await page.clock.setFixedTime(new Date("2026-11-10T10:00:00Z"));
  await page.goto("/");
  await page.getByRole("button", { name: /^Повторить прошлую тренировку/ }).tap();
  const reps = page.getByLabel("Жим штанги лёжа, подход 1, повторы", { exact: true });
  await reps.fill("12");
  await reps.blur();
  await page.getByRole("button", { name: "Отметить выполненным: Жим штанги лёжа, подход 1" }).tap();
  await finish();
  await checkComparison(page.locator(".session-insights"));

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  await nav.getByRole("button", { name: "История" }).tap();
  const sessions = page.getByTestId("session-item");
  await expect(sessions).toHaveCount(2);
  await sessions.first().tap();
  const dialog = page.getByRole("dialog");
  await checkComparison(dialog);
  await expect(dialog.locator(".detail-insights .session-compare")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Закрыть окно" }).tap();

  await nav.getByRole("button", { name: "Прогресс" }).tap();
  const row = page.getByRole("region", { name: "Что изменилось в упражнениях" }).getByRole("button", { name: /Жим штанги лёжа/ });
  await expect(row).toContainText("60 кг × 10 → 60 кг × 12");
  await row.tap();
  await expect(page.getByRole("region", { name: "Прогноз цели" })).toContainText("Нужны 4 разных дня");
  await expect(page.getByRole("region", { name: "Следующая тренировка" })).toContainText("Для проверки плато нужны 4 разных дня");
  await page.getByRole("button", { name: "Повторы", exact: true }).tap();
  await expect(page.getByRole("region", { name: "Показатели силы" })).toContainText("+2 повт.");
  await page.getByRole("button", { name: /^Было ·/ }).tap();
  const source = page.getByRole("group", { name: "Исходный подход: Жим штанги лёжа" });
  await expect(source).toBeFocused();
  await expect(source).toContainText("60 кг × 10");
});
