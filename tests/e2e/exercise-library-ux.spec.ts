import { expect, test } from "@playwright/test";
import { exerciseCatalog } from "../../src/lib/model";
import { nav, round01Fixture } from "./fixtures/round01";

const BENCH = "Жим штанги лёжа";

for (const width of [320, 360, 390]) {
  test(`библиотека упражнений: поиск, источники и фильтры на ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await round01Fixture(page);
    await nav(page, "Упражнения").click();

    const sourceButtons = page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button");
    await expect(sourceButtons).toHaveCount(4);
    for (const button of await sourceButtons.all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    const search = page.getByRole("searchbox", { name: "Поиск упражнений" });
    expect((await search.boundingBox())!.y).toBeLessThan((await sourceButtons.first().boundingBox())!.y);
    const filters = page.getByRole("button", { name: /^Фильтры/ });
    await expect(filters).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("button", { name: "Оборудование упражнений" })).toHaveCount(0);

    await search.fill("жим");
    const cards = page.locator(".exlib-card");
    await expect(cards.first()).toContainText(/жим/i);
    const clear = page.getByRole("button", { name: "Очистить поиск" });
    expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await clear.click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();

    await filters.click();
    const equipment = page.getByRole("button", { name: "Оборудование упражнений" });
    await expect(equipment).toContainText("Всё оборудование");
    expect(await equipment.locator("span").evaluate((label) => label.scrollWidth - label.clientWidth)).toBeLessThanOrEqual(1);
    await equipment.click();
    await page.getByRole("option", { name: "Гантели", exact: true }).click();
    await expect(equipment).toContainText("Гантели");
    await expect(filters).toContainText("1");
    await expect(cards.first()).toBeVisible();
    const availableEquipment = await cards.evaluateAll((items) => items.map((item) =>
      item.querySelector(".exlib-tag:not(.is-accent):not(.is-pr)")?.textContent
    ));
    // «Гантели» описывает доступное оборудование: упражнения со своим весом тоже подходят.
    expect(availableEquipment).toContain("Гантели");
    expect(availableEquipment.filter((item) => item !== "Гантели" && item !== "Вес тела")).toEqual([]);
    const backFriendly = page.getByRole("button", { name: "Щадящие поясницу", exact: true });
    await backFriendly.click();
    await expect(backFriendly).toHaveAttribute("aria-pressed", "true");
    await expect(filters).toContainText("2");
    await filters.click();
    await expect(equipment).toHaveCount(0);
    await page.getByRole("button", { name: "Сбросить фильтры", exact: true }).click();
    await expect(filters).toBeFocused();
    await expect(page.getByRole("button", { name: BENCH, exact: true })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const action = page.getByRole("button", { name: `Добавить ${BENCH}`, exact: true });
    const target = (await action.boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    const longestTransition = await filters.evaluate((button) => Math.max(
      ...getComputedStyle(button).transitionDuration.split(",").map((duration) => Number.parseFloat(duration))
    ));
    expect(longestTransition).toBeLessThanOrEqual(0.001);
  });
}

test("вся база не показывает результаты предыдущего запроса и использует размер страницы из ответа", async ({ page }) => {
  await round01Fixture(page);
  const known = exerciseCatalog.find("bench")!;
  const old = { ...known, id: "ux-old", name: "Предыдущая карточка" };
  const next = { ...known, id: "ux-next", name: "Новая карточка" };
  const subsequent = { ...known, id: "ux-moved", name: "Следующая страница" };
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  try {
    await page.route((url) => url.pathname === "/api/exercises", async (route) => {
      const { searchParams } = new URL(route.request().url());
      const isNext = searchParams.get("q") === "новинка";
      const i = Number(searchParams.get("page") ?? "1");
      if (isNext) await wait;
      await route.fulfill({ json: {
        exercises: i === 2 ? [subsequent] : isNext ? [next] : [old],
        total: isNext ? 3 : 1,
        page: i, pageSize: 2, catalogTotal: 918, russianCount: 918, release: "test", fetchedAt: "",
      } });
    });
    await nav(page, "Упражнения").click();
    await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /^Вся база/ }).click();
    await expect(page.getByRole("button", { name: old.name, exact: true })).toBeVisible();
    const requested = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return url.pathname === "/api/exercises" && url.searchParams.get("q") === "новинка";
    });
    await page.getByRole("searchbox", { name: "Поиск упражнений" }).fill("новинка");
    await requested;
    await expect(page.getByRole("status").filter({ hasText: "Ищем в базе" })).toBeVisible();
    await expect(page.getByRole("button", { name: old.name, exact: true })).toHaveCount(0);
    release();
    await expect(page.getByRole("button", { name: next.name, exact: true })).toBeVisible();
    const pages = page.getByRole("group", { name: "Страницы каталога" });
    await expect(pages).toContainText("1 / 2");
    await pages.getByRole("button", { name: "Далее" }).click();
    await expect(pages).toContainText("2 / 2");
    await expect(page.getByRole("button", { name: subsequent.name, exact: true })).toBeVisible();
  } finally {
    release();
  }
});

test("клавиатура и основные действия в библиотеке на широком экране", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const favoriteEvents: unknown[] = [];
  await round01Fixture(page);
  await page.route((url) => url.pathname === "/api/favorites", (route) => {
    favoriteEvents.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true } });
  });
  await nav(page, "Упражнения").click();
  const search = page.getByRole("searchbox", { name: "Поиск упражнений" });
  await search.focus();
  await search.pressSequentially("жим штанги");
  const detail = page.getByRole("button", { name: BENCH, exact: true });
  await detail.focus();
  await detail.press("Enter");
  await expect(page.getByRole("dialog", { name: BENCH, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: BENCH, exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Биомеханика", exact: true }).click();
  const agent = page.getByRole("dialog", { name: "Биомеханика упражнения", exact: true });
  await expect(agent).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(agent).toHaveCount(0);

  await page.getByRole("button", { name: `В избранное: ${BENCH}`, exact: true }).click();
  await expect.poll(() => favoriteEvents).toEqual([{ exerciseId: "bench", favorite: true }]);
  await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /^Избранное/ }).click();
  await expect(page.locator(".exlib-card")).toHaveCount(1);
  await expect(page.getByRole("button", { name: `Убрать из избранного: ${BENCH}` })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: `Добавить ${BENCH}`, exact: true }).click();
  await expect(page.locator(".workout-screen").getByRole("heading", { name: BENCH, exact: true })).toBeVisible();
});
