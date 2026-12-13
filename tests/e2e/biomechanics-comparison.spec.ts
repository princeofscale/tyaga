import { expect, test, type Page } from "@playwright/test";
import { nav, round01Fixture } from "./fixtures/round01";

async function openAnalysis(page: Page) {
  const app = await round01Fixture(page);
  await page.route("**/api/v4/biomechanics/resolve", (route) => route.fulfill({ status: 503 }));
  await nav(page, "Упражнения").click();
  await page.getByRole("button", { name: "Биомеханика", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Биомеханика упражнения" });
  const input = dialog.getByRole("textbox", { name: "Описание упражнения или тренажёра" });
  await expect(input).toBeFocused();
  return { dialog, input, app };
}

test("наклон: сравнение ролей и возврат к исходному без повторных запросов", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { dialog, input, app } = await openAnalysis(page);
  let queries = 0;
  page.on("request", (req) => { if (req.url().endsWith("/biomechanics/resolve")) queries++; });
  await input.fill("Жим штанги лёжа");
  await input.press("Enter");
  const primary = dialog.getByRole("group", { name: "Основные", exact: true });
  const controls = dialog.getByRole("group", { name: "Сравнить технику" });
  await expect(primary).toContainText("Средняя часть груди");
  const start = await primary.innerText();
  const initialQueries = queries;
  const steep = controls.getByRole("button", { name: "60°", exact: true });
  await steep.focus();
  await steep.press("Space");
  await expect(steep).toHaveAttribute("aria-pressed", "true");
  await expect(primary).toContainText("Передняя дельтовидная");
  await controls.getByText("Что изменилось").click();
  const change = controls.locator("dl > div").filter({ hasText: "Передняя дельтовидная" });
  await expect(change).toContainText("вспомогательная → основная");
  await controls.getByRole("button", { name: "30°", exact: true }).click();
  await expect(primary).toContainText("Верхняя часть груди");
  await dialog.getByText("Как читать оценку").click();
  await expect(dialog.getByText(/Стимул и утомление/)).toBeVisible();
  for (const button of await controls.getByRole("button").all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await controls.getByRole("button", { name: "Исходный · 0°" }).click();
  await expect(primary).toHaveText(start, { useInnerText: true });
  await expect(controls.getByText("Что изменилось")).toHaveCount(0);
  expect(queries).toBe(initialQueries);
  await dialog.getByLabel("Бренд или модель тренажёра").fill("Другая модель");
  await expect(controls).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("два уточнения тяги обязательны, в личном упражнении сохраняется именно выбранный вариант", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const app = await round01Fixture(page);
  await page.route("**/api/v4/biomechanics/resolve", (route) => route.fulfill({ status: 503 }));
  await nav(page, "Упражнения").click();
  await page.getByRole("group", { name: "Каталог упражнений" }).getByRole("button", { name: /Мои/ }).click();
  await page.getByRole("button", { name: "Создать упражнение", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Своё упражнение", exact: true });
  const name = "Тяга в тренажёре Хаммер";
  await dialog.getByLabel("Название упражнения", { exact: true }).fill(name);
  await expect(dialog.getByLabel("Описание упражнения или тренажёра")).toHaveValue(name);
  await dialog.getByLabel("Что означает введённый вес").click();
  await page.getByRole("option", { name: "Помощь тренажёра в кг", exact: true }).click();
  await dialog.getByRole("checkbox", { name: /Одностороннее/ }).check();
  await dialog.getByRole("button", { name: "Разобрать", exact: true }).click();
  const apply = dialog.getByRole("button", { name: /разметк.*к упражнению/i });
  const primary = dialog.getByRole("group", { name: "Основные", exact: true });
  await expect(apply).toBeDisabled();
  await dialog.getByRole("button", { name: "Горизонтально к корпусу" }).click();
  await expect(apply).toBeDisabled();
  await expect(primary).toHaveCount(0);
  await dialog.getByRole("button", { name: /^Прижаты/ }).click();
  await expect(primary).toContainText("Широчайшая спины");
  await apply.click();
  const notes = dialog.getByLabel("Техника и заметки");
  await expect(notes).toHaveValue(/Широчайшая спины/);
  const flared = dialog.getByRole("button", { name: "75° · сверху" });
  await flared.click();
  await expect(primary).toContainText("Задняя дельтовидная");
  await apply.click();
  await expect(notes).toHaveValue(/Задняя дельтовидная/);
  await notes.fill("Моя заметка");
  await dialog.getByRole("button", { name: /^Исходный · 20°/ }).click();
  await expect(primary).toContainText("Широчайшая спины");
  await flared.click();
  await apply.click();
  await dialog.getByRole("button", { name: "Сохранить упражнение", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(app.customs[0]?.tip).toBe("Моя заметка");
  expect(app.customs[0]?.recording).toMatchObject({ loadMode: "assisted_bodyweight", laterality: "unilateral" });
  expect(app.customs[0]?.muscles).toContainEqual(expect.objectContaining({ muscleId: "deltoid-posterior", role: "primary" }));
  expect(app.errors).toEqual([]);
});

test("ответ старого запроса не заменяет новый; нераспознанное движение без чисел и ролей", async ({ page }) => {
  const { dialog, input, app } = await openAnalysis(page);
  let done!: () => void;
  const wait = new Promise<void>((resolve) => { done = resolve; });
  await page.route("**/api/v4/biomechanics/resolve", async (route) => {
    if (route.request().postDataJSON().queryText === "bench") await wait;
    await route.fulfill({ status: 503 });
  });
  await dialog.getByLabel("Бренд или модель тренажёра").fill("Тестовая марка");
  const started = page.waitForRequest("**/api/v4/biomechanics/resolve");
  await input.fill("bench");
  await input.press("Enter");
  await started;
  try {
    await input.fill("ABC-001");
    await input.press("Enter");
    await expect(dialog.getByText(/Недостаточно данных/)).toBeVisible();
  } finally {
    done();
  }
  await page.waitForLoadState("networkidle");
  await expect(dialog.getByRole("heading", { name: "ABC-001" })).toBeVisible();
  await expect(dialog.getByText("Как читать оценку")).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "Основные", exact: true })).toHaveCount(0);
  await input.fill("Bayesian Cable Curl");
  await input.press("Enter");
  await dialog.getByRole("button", { name: "Нейтральный", exact: true }).click();
  await expect(dialog.getByRole("group", { name: "Основные", exact: true })).toContainText("Плечелучевая");
  expect(app.errors).toEqual([]);
});

test("фото можно убрать до отправки, текстовый резервный разбор явно указывает ограничение", async ({ page }) => {
  const { dialog, input } = await openAnalysis(page);
  const photo = {
    name: "sample.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  };
  const attached: boolean[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/biomechanics/resolve")) attached.push(Boolean(req.postDataJSON().imageBase64));
  });
  await input.fill("Жим штанги лёжа");
  await dialog.getByLabel("Бренд или модель тренажёра").fill("Тестовая марка");
  const file = dialog.locator('input[type="file"]');
  await file.setInputFiles(photo);
  await dialog.getByRole("button", { name: "Убрать фото" }).click();
  expect(attached).toEqual([]);
  await file.setInputFiles(photo);
  await expect(dialog.getByRole("button", { name: "Убрать фото" })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Примеры для разбора" })).toHaveCount(0);
  await input.press("Enter");
  await expect(dialog.getByText(/Фото не учтено/)).toBeVisible();
  await dialog.getByRole("button", { name: "Убрать фото" }).click();
  await input.press("Enter");
  await expect(dialog.getByRole("group", { name: "Основные", exact: true })).toBeVisible();
  await expect(dialog.getByText(/Фото не учтено/)).toHaveCount(0);
  expect(attached).toEqual([true, false]);
});
