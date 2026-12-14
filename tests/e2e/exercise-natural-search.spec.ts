import { expect, test, type Page } from "@playwright/test";
import { exerciseCatalog } from "../../src/lib/model";
import { nav, round01Fixture } from "./fixtures/round01";

const searchBox = (page: Page) => page.getByRole("searchbox", { name: "Поиск упражнений" });
const resultIds = (page: Page) => page.locator(".exlib-card").evaluateAll((cards) =>
  cards.map((card) => card.getAttribute("data-exercise-id"))
);

test("естественные запросы находят основные варианты, а точный запрос не расширяется", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await round01Fixture(page);
  await nav(page, "Упражнения").click();
  const search = searchBox(page);
  const cases: Array<[string, string[]]> = [
    ["жим гантелей", ["flat-db-press", "incline-db", "ohp"]],
    ["РДЛ", ["rdl", "db-rdl"]],
    ["RDL", ["rdl", "db-rdl"]],
    ["тяга блока", ["lat-pulldown", "row"]],
    ["тяга нижнего блока", ["row", "row-single-cable"]],
  ];
  for (const [query, expected] of cases) {
    await search.fill(query);
    await expect.poll(async () => (await resultIds(page)).slice(0, expected.length), query).toEqual(expected);
  }
  await search.fill("жим гантелей сидя");
  await expect.poll(() => resultIds(page)).toEqual(["ohp"]);
  await search.fill("тяга блока одной рукой");
  await expect.poll(() => resultIds(page)).toEqual(["row-single-cable"]);
});

test("во всей базе есть подходящие варианты даже при пустом ответе WGER", async ({ page }) => {
  await round01Fixture(page);
  const bench = exerciseCatalog.find("bench")!;
  const catalogRow = { ...bench, id: "ux-cable", name: "Тяга нижнего блока" };
  await page.route((url) => url.pathname === "/api/exercises", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    const rows = query === "тяга блока" ? [catalogRow] : [];
    return route.fulfill({ json: {
      exercises: rows, total: rows.length, page: 1, pageSize: 24,
      catalogTotal: 918, russianCount: 918, release: "test", fetchedAt: "",
    } });
  });
  await nav(page, "Упражнения").click();
  await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /^Вся база/ }).click();
  const search = searchBox(page);
  await search.fill("РДЛ");
  await expect.poll(() => resultIds(page)).toEqual(["rdl", "db-rdl"]);
  await search.fill("тяга блока");
  await expect.poll(() => resultIds(page)).toEqual(["lat-pulldown", "row", "ux-cable"]);
  await search.fill("жим гантелей");
  await expect.poll(() => resultIds(page)).toEqual(["flat-db-press", "incline-db", "ohp"]);
  await search.fill("гиперэкстензия с весом");
  await expect.poll(() => resultIds(page)).toEqual(["back-extension-weighted"]);
  await search.fill("французский жим на блоке");
  await expect.poll(() => resultIds(page)).toEqual(["french-press-cable"]);
});

test("из пустого поиска можно снять конкретный фильтр или уточнить тот же запрос", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await round01Fixture(page);
  await nav(page, "Упражнения").click();
  const search = searchBox(page);
  const filters = page.getByRole("button", { name: /^Фильтры/ });
  await page.getByRole("group", { name: "Мышечная группа", exact: true })
    .getByRole("button", { name: "Грудь", exact: true }).click();
  await filters.click();
  const equipment = page.getByRole("button", { name: "Оборудование упражнений" });
  await equipment.click();
  await page.getByRole("option", { name: "Вес тела", exact: true }).click();
  await search.fill("РДЛ");
  await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "Снять фильтр «Грудь»", exact: true }).click();
  await expect(search).toHaveValue("РДЛ");
  await expect(equipment).toContainText("Вес тела");
  await expect(page.getByRole("heading", { name: "Ничего не нашлось" })).toBeVisible();

  const removeEquipment = page.getByRole("button", { name: "Снять фильтр «Вес тела»", exact: true });
  await expect(removeEquipment).toHaveClass(/\bprimary\b/);
  await removeEquipment.click();
  await expect(search).toHaveValue("РДЛ");
  await expect.poll(() => resultIds(page)).toEqual(["rdl", "db-rdl"]);

  await search.fill("несуществующий запрос");
  await page.getByRole("button", { name: "Уточнить запрос", exact: true }).click();
  await expect(search).toBeFocused();
  expect(await search.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, "несуществующий запрос".length]);
});
