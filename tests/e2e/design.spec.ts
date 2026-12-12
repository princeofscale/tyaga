import { mockWeights } from "./fixtures/bodyweight";
import { mockLive } from "./fixtures/live";
import { mockImportRuns } from "./fixtures/importRuns";
import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import {
  DEFAULT_SETTINGS,
  demoWorkouts,
  makeExerciseEntry,
} from "../../src/lib/model";
import { TrainingProgram } from "../../src/domain/TrainingProgram";
import type { AccountProfile } from "../../src/lib/account";

// Entirely browser-isolated fixtures: never forward a request to local D1.
// Run only this spec against the already running preview, not the mutating E2E suite.
const NOW = new Date();
const SHOTS = "artifacts/design";
const PROFILE: AccountProfile = {
  id: "night-session-preview",
  email: "preview@example.test",
  displayName: "Атлет",
  timeZone: "Europe/Saratov",
  bodyMassKg: 80,
  revision: 1,
  createdAt: NOW.toISOString(),
};
const ROUTINE = {
  ...TrainingProgram.empty(),
  id: "preview-upper",
  name: "Верх тела · A",
  days: [0, 1, 2, 3, 4, 5, 6],
  exercises: ["bench", "lat-pulldown", "ohp", "triceps-push"].map((id) =>
    makeExerciseEntry(id),
  ),
};
test.use({ timezoneId: "Europe/Saratov", reducedMotion: "reduce" });

async function preview(page: Page, authenticated = true, savedTheme?: string) {
  let signedIn = authenticated;
  let profile = { ...PROFILE };
  const errors: string[] = [];
  const unexpected: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Leave Date/RAF native: fake clock interferes with Motion's cold-load timeline.
  if (savedTheme)
    await page.addInitScript(
      (value) => localStorage.setItem("tyaga_theme_accent", value),
      savedTheme,
    );
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const json = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    if (path === "/api/friends/status" && method === "PUT") return json({ ok: true });
    if (path === "/api/auth/session" && method === "GET")
      return json({ registered: true, profile: signedIn ? profile : null });
    if (path === "/api/data" && method === "GET")
      return json({
        workouts: demoWorkouts(NOW, PROFILE.timeZone),
        settings: {
          ...DEFAULT_SETTINGS,
          timeZone: PROFILE.timeZone,
          revision: 1,
        },
      });
    if (path === "/api/product" && method === "GET")
      return json({
        routines: [ROUTINE],
        customExercises: [],
        favorites: ["bench"],
      });
    if (path === "/api/auth/profile" && method === "PUT") {
      profile = {
        ...profile,
        ...request.postDataJSON(),
        revision: profile.revision + 1,
      };
      return json({ profile });
    }
    if (path === "/api/auth/login" && method === "POST") {
      if (request.postDataJSON().email === "invalid@example.test")
        return json({ error: "Проверь почту и пароль" }, 400);
      signedIn = true;
      return json({ profile });
    }
    if (path === "/api/auth/logout" && method === "POST") {
      signedIn = false;
      return json({ ok: true });
    }
    if (path === "/api/preferences") {
      return method === "PUT"
        ? json({
            accountId: profile.id,
            preferences: request.postDataJSON()?.preferences ?? null,
            updatedAt: Date.now(),
          })
        : json({ accountId: profile.id, preferences: null, updatedAt: null });
    }
    if (path === "/api/nutrition") {
      return method === "PUT"
        ? json({
            accountId: profile.id,
            state: request.postDataJSON()?.state ?? null,
            updatedAt: Date.now(),
          })
        : json({ accountId: profile.id, state: null, updatedAt: null });
    }
    if (path === "/api/nutrition/checkins") {
      return method === "POST"
        ? json({
            accountId: profile.id,
            checkin: request.postDataJSON()?.checkin ?? null,
          })
        : json({ accountId: profile.id, checkins: [] });
    }
    unexpected.push(`${method} ${path}`);
    return json(
      { error: "No fixture for this request; nothing was forwarded to D1" },
      503,
    );
  });
  await mockWeights(page, profile.id);
  await mockLive(page);
  await mockImportRuns(page);
  return () => {
    expect(errors, "No browser runtime errors").toEqual([]);
    expect(unexpected, "All API calls explicitly mocked").toEqual([]);
  };
}
async function ready(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Сегодня", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#plan-title")).toHaveText(ROUTINE.name);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
}
async function shot(page: Page, filename: string, fullPage = true) {
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${filename}.png`, fullPage });
}

test("dashboard stays readable at phone, tablet and desktop widths", async ({
  page,
}) => {
  const clean = await preview(page);
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 960 ? 844 : 1080 });
    await page.goto("/");
    await ready(page);
    await noOverflow(page);
    const primary = page.getByRole("button", { name: "Начать тренировку", exact: true });
    await expect(primary).toBeInViewport();
    const current = page.getByRole("navigation", { name: "Основная навигация" }).locator('[aria-current="page"]');
    await expect(current).toHaveText("Сегодня");
    await expect(page.locator('.week-days-strip [aria-current="date"]')).toHaveCount(1);
    if (width < 700) {
      const preview = page.getByRole("heading", { name: "План тренировки" });
      expect((await primary.boundingBox())!.y).toBeLessThan((await preview.boundingBox())!.y);
    }
    await expect(
      page.getByRole("button", { name: "Мой профиль", exact: true }),
    ).toBeVisible();
    const fonts = await page
      .locator("#plan-title")
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fonts).toContain("Golos Text");
    // Не запасной системный шрифт: файлы гарнитур из fonts.css действительно загрузились (CSP пускает только свои).
    const loaded = await page.evaluate(() =>
      [...document.fonts]
        .filter((face) => face.status === "loaded")
        .map((face) => face.family.replaceAll('"', "")),
    );
    expect(
      loaded,
      "кириллические начертания заголовка и интерфейса",
    ).toEqual(expect.arrayContaining(["Sofia Sans Condensed", "Golos Text"]));
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-accent",
      "ember",
    );
    if (width === 390 || width === 1440) await shot(page, `dashboard-${width}`);
    if (width === 390) await shot(page, "dashboard-390-viewport", false);
  }
  clean();
});

test("profile contract, saved colors and all desktop navigation remain functional", async ({
  page,
}) => {
  const clean = await preview(page, true, "cyan");
  await page.goto("/");
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-accent",
    "cyan",
  );
  await page.getByRole("button", { name: "Мой профиль", exact: true }).click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Мой профиль", exact: true });
  await expect(dialog.getByLabel("Имя", { exact: true })).toBeVisible();
  await expect(
    dialog.getByLabel("Вес тела, кг", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Часовой пояс", { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("Имя", { exact: true }).fill("Атлет · тест");
  await dialog
    .getByRole("button", { name: "Сохранить профиль", exact: true })
    .click();
  await expect(
    dialog.getByText("Профиль сохранён", { exact: true }),
  ).toBeVisible();
  await dialog.getByTitle("Лайм", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-accent",
    "lime",
  );
  await expect(
    dialog.getByRole("button", { name: "Выйти из аккаунта", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  for (const [name, title] of [
    ["История", "История тренировок"],
    ["Прогресс", "Прогресс"],
    ["Упражнения", "Упражнения"],
    ["Программы", "Программы"],
  ]) {
    await nav.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: title, exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
    await noOverflow(page);
    if (name === "Прогресс") await shot(page, "progress-1440");
    if (name === "Упражнения") {
      await expect(page.locator(".exlib-card").first()).toBeVisible();
      await shot(page, "library-1440");
    }
  }
  await nav.getByRole("button", { name: "Сегодня", exact: true }).click();
  await ready(page);
  clean();
});

test.describe("Сенсорный телефон", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("Из плана открывается один подход с пустым фактическим RIR", async ({ page }) => {
    const clean = await preview(page);
    await page.goto("/");
    await ready(page);
    await page.getByRole("button", { name: "Начать тренировку", exact: true }).tap();
    const row = page.getByRole("region", { name: "Текущий подход" });
    const fields = row.locator(".gym-set-fields");
    const record = row.locator(".gym-set-check");
    await expect(fields).toHaveCount(1);
    await expect(fields.getByLabel(/, RIR$/)).toHaveValue("");
    await expect(fields.getByLabel(/, повторы$/)).toHaveValue(/^[1-9]/);
    await expect(record).toHaveText("Записать подход");
    await expect(record).toBeInViewport({ ratio: 1 });
    await noOverflow(page);
    await shot(page, "gym-390", false);
    await record.tap();
    await expect(page.getByRole("region", { name: "Таймер отдыха" })).toBeVisible();
    await expect(fields.getByLabel(/, подход 2, RIR$/)).toHaveValue("");
    await noOverflow(page);
    await shot(page, "gym-rest-390", false);
    clean();
  });
});

test("mobile tool dialogs and workout inputs retain their exact set targets", async ({
  page,
}) => {
  const clean = await preview(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await ready(page);
  for (const [button, title] of [
    ["Калькулятор блинов", "Калькулятор блинов"],
    ["Калькулятор 1ПМ", "Калькулятор 1ПМ"],
    ["Разминочная лесенка", "Разминочная лесенка (OpenGym)"],
  ]) {
    await page
      .getByRole("button", { name: "Ещё", exact: true })
      .last()
      .click();
    await page.getByRole("button", { name: new RegExp(button) }).click();
    await expect(
      page.getByRole("dialog", { name: title, exact: true }),
    ).toBeVisible();
    await noOverflow(page);
    await page.keyboard.press("Escape");
  }
  await page
    .getByRole("button", { name: "Начать тренировку", exact: true })
    .click();
  await expect(page.locator(".workout-athletic")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 844 });
  await noOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const first = page.locator(".exercise-card").first();
  const weights = first.locator("input[aria-label$=', вес']");
  await expect(weights.first()).toBeVisible();
  const dock = first.locator(".set-quick-controls-dock");
  // Касание строки не должно сдвигать саму строку: панель быстрой правки появляется под ней.
  const rowBox = () =>
    first.evaluate((el) => {
      const row = el.querySelector(".set-row")!.getBoundingClientRect();
      return [Math.round(row.top + window.scrollY), row.height];
    });
  await expect(dock).toHaveCount(0);
  const beforeFocus = await rowBox();
  await weights.first().fill("60");
  await expect(dock).toHaveCount(1);
  expect(await rowBox()).toEqual(beforeFocus);
  // Раунд 1 (R01-REQ04): нетронутые строки берут вес, но не усилие без явного выбора.
  await expect(weights.nth(1)).toHaveValue("60");
  await dock.getByRole("button", { name: "+2.5", exact: true }).click();
  await expect(weights.first()).toHaveValue("62.5");
  await expect(weights.nth(1)).toHaveValue("62.5");
  const rirs = first.locator("input[aria-label$=', RIR']");
  await dock
    .locator(".rir-quick-group")
    .getByRole("button", { name: "0", exact: true })
    .click();
  await expect(rirs.first()).toHaveValue("0");
  await expect(rirs.nth(1)).toHaveValue("");
  await first.locator(".set-check").first().focus();
  await page.keyboard.press("Tab");
  await expect(dock.locator(".stepper-btn").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(weights.first()).toHaveValue("57.5");
  await expect(weights.nth(1)).toHaveValue("57.5");
  await dock.getByRole("button", { name: "+5", exact: true }).click();
  await expect(weights.first()).toHaveValue("62.5");
  await first.locator(".set-check").first().click();
  await expect(first.locator(".set-row").first()).toHaveClass(/done/);
  await noOverflow(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  await shot(page, "workout-390");
  await shot(page, "workout-390-viewport", false);
  await page
    .getByRole("button", { name: "Свернуть тренировку", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Продолжить тренировку", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Продолжить тренировку", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Продолжить тренировку", exact: true })
    .click();
  await expect(
    page
      .locator(".exercise-card")
      .first()
      .locator("input[aria-label$=', вес']")
      .first(),
  ).toHaveValue("62.5");
  await page.setViewportSize({ width: 1440, height: 1080 });
  await noOverflow(page);
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  await shot(page, "workout-1440");
  clean();
});

test("actual authentication screen has safe controls and working error/success transitions", async ({
  page,
}) => {
  const clean = await preview(page, false);
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Снова в зале", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await noOverflow(page);
  await expect(page.locator(".auth-editorial, .auth-plate-art")).toHaveCount(0);
  await shot(page, "auth-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await shot(page, "auth-390");
  await page.getByLabel("Почта", { exact: true }).fill("invalid@example.test");
  await page.getByLabel("Пароль", { exact: true }).fill("preview passphrase");
  await page
    .getByRole("button", { name: "Показать пароль", exact: true })
    .click();
  await expect(page.locator("#auth-password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Войти в Тягу", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Проверь почту и пароль");
  await page.getByLabel("Почта", { exact: true }).fill(PROFILE.email);
  await page.getByRole("button", { name: "Войти в Тягу", exact: true }).click();
  await ready(page);
  clean();
});

test("local font fallbacks still show the day and the start action on a phone", async ({ page }) => {
  const clean = await preview(page);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.route("**/assets/*.woff2", (route) => route.abort());
  await page.goto("/");
  await ready(page);
  await noOverflow(page);
  await expect(page.getByRole("button", { name: "Начать тренировку", exact: true })).toBeInViewport();
  clean();
});

test("workout draws a check on completion and keeps it when motion is reduced", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const clean = await preview(page);
  await page.goto("/");
  await ready(page);
  await page.getByRole("button", { name: "Начать тренировку", exact: true }).click();
  const row = page.locator(".set-row").first();
  await row.locator('input[aria-label$=", вес"]').fill("60");
  await row.locator('input[aria-label$=", повторы"]').fill("8");
  const check = row.locator(".set-check");
  const samples = await check.evaluate(async (el) => {
    const path = el.querySelector(".set-check-feedback path")!;
    const samples: number[] = [];
    (el as HTMLButtonElement).click();
    for (let i = 0; i < 18; i++) {
      await new Promise(requestAnimationFrame);
      samples.push(Number.parseFloat(path.getAttribute("stroke-dasharray") ?? ""));
    }
    return samples;
  });
  expect(samples.some((value) => value > 0 && value < 1)).toBe(true);
  await expect(check).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => check.locator("path").evaluate((path) => parseFloat(path.getAttribute("stroke-dasharray") ?? ""))).toBe(1);
  const track = page.locator(".workout-session-progress-fill");
  await expect.poll(() => track.evaluate((fill) => new DOMMatrixReadOnly(getComputedStyle(fill).transform).a)).toBeCloseTo(1 / 12, 3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).click();
  await expect(check).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => check.locator("path").evaluate((path) => parseFloat(path.getAttribute("stroke-dasharray") ?? ""))).toBe(1);
  clean();
});

test("native motion renders a cold page and completes navigation without background loops", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const clean = await preview(page);
  await page.goto("/");
  await ready(page);
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  await nav.getByRole("button", { name: "История", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "История тренировок", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  await nav.getByRole("button", { name: "Сегодня", exact: true }).click();
  await ready(page);
  const infiniteAnimations = await page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === "running" &&
            animation.effect?.getTiming().iterations === Infinity,
        ).length,
  );
  expect(infiniteAnimations).toBe(0);
  clean();
});

test("workout header buttons keep their labels inside on the narrowest phones", async ({
  page,
}) => {
  const clean = await preview(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await ready(page);
  await page
    .getByRole("button", { name: "Начать тренировку", exact: true })
    .click();
  await expect(page.locator(".workout-athletic")).toBeVisible();
  const clipped = await page.locator(".workout-bar button").evaluateAll(
    (buttons) =>
      buttons
        .filter((button) => button.scrollWidth > button.clientWidth)
        .map(
          (button) =>
            button.getAttribute("aria-label") ?? button.textContent?.trim(),
        ),
  );
  expect(clipped, "подпись выходит за край кнопки").toEqual([]);
  clean();
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(`dialogs ${motion === "reduce" ? "close at once" : "play their exit before leaving"} with reduced-motion: ${motion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    const clean = await preview(page);
    await page.goto("/");
    await ready(page);
    await page
      .getByRole("button", { name: "Ещё", exact: true }).last()
      .click();
    const dialog = page.locator("dialog.modal");
    await expect(dialog).toBeVisible();
    // Класс closing живёт около 160 мс, обычная проверка могла бы его не застать: запоминаем сами.
    await dialog.evaluate((node) => {
      const seen = { closing: false };
      Object.assign(window, { __dialogExit: seen });
      new MutationObserver(() => {
        if (node.classList.contains("closing")) seen.closing = true;
      }).observe(node, { attributes: true, attributeFilter: ["class"] });
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const playedExit = await page.evaluate(
      () =>
        (window as unknown as { __dialogExit: { closing: boolean } })
          .__dialogExit.closing,
    );
    expect(
      playedExit,
      motion === "reduce"
        ? "при reduced-motion окно закрывается сразу, без выхода"
        : "окно уходит через состояние closing",
    ).toBe(motion === "no-preference");
    clean();
  });
}
