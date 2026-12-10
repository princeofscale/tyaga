import { expect, test } from "@playwright/test";
import { NOW, mark, round01Fixture, startWith } from "./fixtures/round01";

test("забытая тренировка переживает перезагрузку: часы не добавляются, правка минут попадает в историю", async ({ page }) => {
  const journal = await round01Fixture(page);
  await startWith(page, "Жим штанги лёжа");
  await page.clock.setFixedTime(new Date(+NOW + 18 * 60_000));
  await mark(page, 1);
  await page.clock.setFixedTime(new Date(+NOW + 4 * 3_600_000));
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).first().click();
  const review = page.getByRole("region", { name: "Автопауза тренировки" });
  const duration = review.getByRole("spinbutton", { name: "Длительность, мин" });
  await expect(duration).toHaveValue("18");
  expect(journal.savedBodies).toHaveLength(0);
  await duration.fill("53");
  await review.getByRole("button", { name: "Принять время" }).click();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
  await expect(page.getByRole("heading", { name: "История тренировок" })).toBeVisible();
  expect(journal.savedBodies).toHaveLength(1);
  expect(journal.savedBodies[0].duration).toBe(53);
  expect(journal.savedBodies[0].exercises[0].sets[0].done).toBe(true);
});
