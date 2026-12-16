import { readFile } from "node:fs/promises";
import { mockLive } from "./fixtures/live";
import { mockImportRuns } from "./fixtures/importRuns";
import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { DEFAULT_SETTINGS, makeWorkout } from "../../src/lib/model";
import { mockWeights, weightFixture } from "./fixtures/bodyweight";
import type { FriendsData } from "../../src/domain/FriendsService";
test.use({ timezoneId: "Europe/Saratov" });

const NOW = new Date("2026-11-10T12:00:00Z");
function social(): FriendsData {
  return {
    me: {
      id: "daily-user",
      displayName: "Саша",
      inviteCode: "A1B2C3D4E5F6",
      gym: "",
      focus: "",
      activeUntil: 0,
      weekWorkouts: 0,
      weeklyTarget: 3,
    },
    friends: [
      {
        id: "friend",
        displayName: "Дима",
        gym: "Другой зал",
        focus: "Спина",
        activeUntil: 0,
        weekWorkouts: 2,
        weeklyTarget: 3,
      },
    ],
    requests: [],
    feed: [],
    meetups: [],
    weekStart: "2026-11-09",
    today: "2026-11-10",
    serverTime: NOW.getTime(),
  };
}
async function fixture(page: Page, weights = weightFixture(), data = social()) {
  await page.clock.setFixedTime(NOW);
  const workouts: ReturnType<typeof makeWorkout>[] = [];
  const errors: string[] = [],
    unexpected: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const profile = {
    id: data.me.id,
    email: "daily@example.test",
    displayName: "Саша",
    timeZone: "Europe/Saratov",
    bodyMassKg: null as number | null,
    revision: 1,
    createdAt: NOW.toISOString(),
  };
  await page.route("**/api/**", async (route) => {
    const r = route.request(),
      path = new URL(r.url()).pathname,
      method = r.method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/api/auth/session")
      return json({ registered: true, profile });
    if (path === "/api/auth/profile" && method === "PUT") {
      Object.assign(profile, r.postDataJSON(), {
        revision: profile.revision + 1,
      });
      return json({ profile });
    }
    if (path === "/api/preferences") {
      return method === "PUT"
        ? json({
            accountId: profile.id,
            preferences: r.postDataJSON()?.preferences ?? null,
            updatedAt: Date.now(),
          })
        : json({ accountId: profile.id, preferences: null, updatedAt: null });
    }
    if (path === "/api/data")
      return json({
        workouts,
        settings: { ...DEFAULT_SETTINGS, timeZone: "Europe/Saratov" },
      });
    if (path === "/api/nutrition" && method === "GET")
      return json({ accountId: profile.id, state: null, updatedAt: null });
    if (path === "/api/nutrition/checkins" && method === "GET")
      return json({ accountId: profile.id, checkins: [] });
    if (path === "/api/product")
      return json({ routines: [], favorites: [], customExercises: [] });
    if (path === "/api/workouts" && method === "PUT") {
      const w = r.postDataJSON();
      workouts.push({ ...w, revision: 1 });
      return json({ workout: { ...w, revision: 1 } });
    }
    if (path === "/api/friends" && method === "GET") return json(data);
    if (path === "/api/friends/privacy" && method === "GET")
      return json({
        publicLink: true,
        acceptRequests: true,
        shareHistory: true,
        sharePresence: true,
        shareFocus: true,
      });
    if (path === "/api/friends/status") {
      Object.assign(data.me, r.postDataJSON(), {
        activeUntil: NOW.getTime() + 7200000,
      });
      return json({ ok: true });
    }
    unexpected.push(`${method} ${path}`);
    return json({ error: "Unmocked request; nothing forwarded" }, 503);
  });
  await mockWeights(page, data.me.id, weights);
  await mockLive(page);
  await mockImportRuns(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Сегодня", exact: true }),
  ).toBeVisible();
  return {
    weights,
    workouts,
    profile,
    clean: () => {
      expect(errors).toEqual([]);
      expect(unexpected).toEqual([]);
    },
  };
}
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Основная навигация" })
    .getByRole("button", { name, exact: true });
async function openWeight(page: Page) {
  await nav(page, "Прогресс").click();
  await page.getByRole("tab", { name: "Вес тела", exact: true }).click();
}
function weightSummary(page: Page) {
  return page.getByRole("region", { name: "Сводка веса тела", exact: true });
}
async function shot(page: Page, name: string) {
  await mkdir("artifacts/workflow", { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  await page.screenshot({
    path: `artifacts/workflow/${name}.png`,
    fullPage: true,
  });
}

test("two devices synchronize weight, retain offline edits, resolve conflicts and export", async ({
  page,
  browser,
}) => {
  const shared = weightFixture(),
    a = await fixture(page, shared);
  await openWeight(page);
  await page.getByLabel("Вес, кг", { exact: true }).fill("61,5");
  await page
    .getByRole("button", { name: "Сохранить замер", exact: true })
    .click();
  await expect(
    weightSummary(page).getByText("Синхронизировано", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => shared.documents.get("weight:2026-11-10")?.value)
    .toMatchObject({ weightKg: 61.5 });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    timezoneId: "Europe/Saratov",
    locale: "ru-RU",
  });
  const second = await context.newPage();
  const secondState = { documents: shared.documents, offline: false };
  const b = await fixture(second, secondState);
  await openWeight(second);
  await expect(second.locator(".bw-history-row")).toContainText("61,5");
  secondState.offline = true;
  await second
    .getByRole("button", { name: "Изменить замер 10 нояб. 2026", exact: true })
    .click();
  await second.getByLabel("Вес, кг", { exact: true }).fill("62");
  await second
    .getByRole("button", { name: "Обновить замер", exact: true })
    .click();
  await expect(
    weightSummary(second).getByText("Ждёт отправки: 1", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Вес, кг", { exact: true }).fill("63");
  await page
    .getByRole("button", { name: "Обновить замер", exact: true })
    .click();
  await expect(
    weightSummary(page).getByText("Синхронизировано", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => shared.documents.get("weight:2026-11-10")?.value)
    .toMatchObject({ weightKg: 63 });
  secondState.offline = false;
  await second
    .getByRole("button", { name: "Синхронизировать", exact: true })
    .click();
  await expect(
    second.getByText("Конфликт замеров", { exact: true }),
  ).toBeVisible();
  await expect(second.locator(".bw-history-row")).toContainText("62");
  await second
    .getByRole("button", { name: "Принять из аккаунта", exact: true })
    .click();
  await expect(second.locator(".bw-history-row")).toContainText("63");
  await expect(
    weightSummary(second).getByText("Синхронизировано", { exact: true }),
  ).toBeVisible();
  const download = second.waitForEvent("download");
  await second
    .getByRole("button", { name: "Экспорт веса", exact: true })
    .click();
  expect((await download).suggestedFilename()).toBe("tyaga-bodyweight.json");
  expect(
    await second.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await shot(second, "weight-sync-390");
  a.clean();
  b.clean();
  await context.close();
});

test("undo survives reload and minimization, preserves edited sets and the tools hub replaces clutter", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Ещё", exact: true })
    .last()
    .click();
  const hub = page.getByRole("dialog", {
    name: "Инструменты и настройки",
    exact: true,
  });
  await expect(
    hub.getByRole("button", { name: /Калькулятор блинов/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Начать тренировку", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить упражнение", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить Жим штанги лёжа", exact: true })
    .click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page
    .getByLabel("Жим штанги лёжа, подход 3, вес", { exact: true })
    .fill("90");
  await page
    .getByRole("button", { name: "Убрать последний подход", exact: true })
    .click();
  await page
    .getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })
    .fill("75");
  await page.reload();
  await page
    .getByRole("button", { name: "Продолжить тренировку", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Отменить удаление", exact: true })
    .click();
  await expect(
    page.getByLabel("Жим штанги лёжа, подход 3, вес", { exact: true }),
  ).toHaveValue("90");
  await expect(
    page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true }),
  ).toHaveValue("75");
  await page
    .getByRole("button", { name: "Убрать Жим штанги лёжа", exact: true })
    .click();
  await expect(page.locator(".exercise-card")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Отменить удаление", exact: true })
    .click();
  await expect(page.locator(".exercise-card")).toHaveCount(1);
  const input = page.getByLabel("Жим штанги лёжа, подход 1, вес", {
    exact: true,
  });
  await input.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByLabel("Жим штанги лёжа, подход 1, повторы", { exact: true }),
  ).toBeFocused();
  await shot(page, "workout-input-390");
  f.clean();
});

test("profile and new bodyweight sets share the weighing journal; complete export retains old snapshots", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openWeight(page);
  await page.getByLabel("Вес, кг", { exact: true }).fill("73.5");
  await page
    .getByRole("button", { name: "Сохранить замер", exact: true })
    .click();
  await nav(page, "Сегодня").click();
  await page.getByRole("button", { name: "Мой профиль", exact: true }).click();
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  const profile = page.getByRole("dialog", {
    name: "Мой профиль",
    exact: true,
  });
  await expect(profile.getByLabel("Вес тела, кг", { exact: true })).toHaveValue(
    "73.5",
  );
  await profile.getByLabel("Вес тела, кг", { exact: true }).fill("74.5");
  await profile
    .getByRole("button", { name: "Сохранить профиль", exact: true })
    .click();
  await expect(
    profile.getByText("Профиль сохранён", { exact: true }),
  ).toBeVisible();
  await profile.getByTitle("Лайм", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme-accent", "lime");
  await page.keyboard.press("Escape");
  await nav(page, "Сегодня").click();
  await page
    .getByRole("button", { name: "Начать тренировку", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить упражнение", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Добавить Подтягивания прямым хватом",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page.getByLabel("Подтягивания прямым хватом, подход 1, повторы", { exact: true }).fill("8");
  await page
    .getByRole("button", {
      name: "Отметить выполненным: Подтягивания прямым хватом, подход 1",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Завершить тренировку", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "История тренировок", exact: true }),
  ).toBeVisible();
  const savedNotice = page.getByRole("status").filter({ hasText: "Тренировка сохранена" });
  await savedNotice.getByRole("button", { name: "Скрыть уведомление" }).click();
  await expect(savedNotice).toBeHidden();
  await openWeight(page);
  await page.getByLabel("Вес, кг", { exact: true }).fill("75");
  await page
    .getByRole("button", { name: "Обновить замер", exact: true })
    .click();
  expect(f.workouts[0].exercises[0].bodyMassKg).toBe(74.5);
  await nav(page, "Сегодня").click();
  await page
    .getByRole("button", { name: "Ещё", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: /^Резервная копия/ }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Скачать полную копию", exact: true })
    .click();
  const file = await download;
  const backup = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(backup.version).toBe(5);
  expect(backup.machines).toBeInstanceOf(Array);
  expect(backup.workouts[0].exercises[0].bodyMassKg).toBe(74.5);
  expect(backup.bodyweight.entries.at(-1).weightKg).toBe(75);
  expect(backup.profile.bodyMassKg).toBe(75);
  expect(backup.routines).toEqual([]);
  expect(backup.theme).toBe("lime");
  expect(JSON.stringify(backup)).not.toMatch(/password|token|email/);
  await shot(page, "backup-390");
  f.clean();
});

test("full restore previews weights and keeps existing conflicting dates unless selected", async ({
  page,
}) => {
  const f = await fixture(page);
  await openWeight(page);
  await page.getByLabel("Вес, кг", { exact: true }).fill("70");
  await page
    .getByRole("button", { name: "Сохранить замер", exact: true })
    .click();
  const backup = {
    version: 4,
    workouts: [],
    routines: [],
    customExercises: [],
    favorites: [],
    settings: DEFAULT_SETTINGS,
    theme: "lime",
    bodyweight: {
      entries: [
        {
          id: "restore-old",
          date: "2026-11-08",
          weightKg: 68,
          createdAt: 1,
          note: "из копии",
        },
        {
          id: "restore-today",
          date: "2026-11-10",
          weightKg: 80,
          createdAt: 2,
          note: "другая версия",
        },
      ],
      goal: { targetWeightKg: 82, startWeightKg: 68 },
    },
  };
  const restore = async (replace = false) => {
    await nav(page, "История").click();
    await page
      .getByRole("button", { name: "Импорт истории", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Импорт истории",
      exact: true,
    });
    await dialog
      .getByLabel("Файл истории тренировок", { exact: true })
      .setInputFiles({
        name: "full-backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(backup)),
      });
    await dialog
      .getByRole("button", { name: "Показать предпросмотр", exact: true })
      .click();
    await expect(
      dialog.getByRole("region", { name: "Вес в резервной копии" }),
    ).toContainText("Отличаются 1");
    if (replace)
      await dialog
        .getByLabel("При различиях использовать замеры и цель из файла", {
          exact: true,
        })
        .check();
    await shot(page, replace ? "restore-replace-1440" : "restore-preview-1440");
    await dialog
      .getByRole("button", { name: "Импортировать", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
  };
  await restore();
  await openWeight(page);
  await expect(page.locator(".bw-history-row").first()).toContainText("70");
  await expect(page.locator(".bw-history-row")).toHaveCount(2);
  await restore(true);
  await openWeight(page);
  await expect(page.locator(".bw-history-row").first()).toContainText("80");
  await expect(page.locator(".bw-history-row")).toHaveCount(2);
  f.clean();
});

test("Android notification controls are opt-in and a native action restores the matching workout and next set", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state: {
      supported: boolean;
      enabled: boolean;
      permission: boolean;
      exact: boolean;
      action: Record<string, unknown> | null;
    } = {
      supported: true,
      enabled: false,
      permission: false,
      exact: false,
      action: null,
    };
    const commands: Record<string, unknown>[] = [],
      settings: string[] = [],
      listeners = new Map<string, () => void>();
    let enabledCalls = 0,
      sequence = 0;
    Object.assign(window, {
      CapacitorCustomPlatform: { name: "android" },
      Capacitor: {
        PluginHeaders: [
          {
            name: "RestTimer",
            methods: [
              ...[
                "getState",
                "enable",
                "disable",
                "sync",
                "acknowledge",
                "openSettings",
                "removeListener",
              ].map((name) => ({ name, rtype: "promise" })),
              { name: "addListener", rtype: "callback" },
            ],
          },
        ],
        nativePromise: async (
          _plugin: string,
          method: string,
          input: Record<string, unknown> = {},
        ) => {
          if (method === "getState") return structuredClone(state);
          if (method === "enable") {
            enabledCalls++;
            state.enabled = true;
            state.permission = true;
            return structuredClone(state);
          }
          if (method === "disable") {
            state.enabled = false;
            return structuredClone(state);
          }
          if (method === "sync") {
            commands.push(structuredClone(input));
            return;
          }
          if (method === "acknowledge") {
            if (state.action?.id === input.id) state.action = null;
            return;
          }
          if (method === "openSettings") {
            settings.push(String(input.kind));
            return;
          }
          if (method === "removeListener") {
            listeners.delete(String(input.callbackId));
            return;
          }
          throw new Error("Unexpected native call " + method);
        },
        nativeCallback: (
          _plugin: string,
          method: string,
          _input: unknown,
          callback: () => void,
        ) => {
          if (method !== "addListener") throw new Error(method);
          const id = String(++sequence);
          listeners.set(id, callback);
          return id;
        },
      },
      __restTest: {
        state,
        commands,
        settings,
        get enabledCalls() {
          return enabledCalls;
        },
        notify: () => listeners.forEach((callback) => callback()),
      },
    });
  });
  const f = await fixture(page);
  expect(
    await page.evaluate(() => Reflect.get(window, "__restTest").enabledCalls),
  ).toBe(0);
  await page
    .getByRole("button", { name: "Ещё", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: /^Уведомления отдыха/ }).click();
  await page
    .getByRole("button", { name: "Включить уведомления", exact: true })
    .click();
  await expect(
    page.getByText("Уведомления включены", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Разрешить точный таймер", exact: true })
    .click();
  expect(
    await page.evaluate(() => Reflect.get(window, "__restTest").settings),
  ).toEqual(["exact"]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Начать тренировку", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить упражнение", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить Жим штанги лёжа", exact: true })
    .click();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await page
    .getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true })
    .fill("80");
  await page.getByLabel("Жим штанги лёжа, подход 1, повторы", { exact: true }).fill("8");
  await page
    .getByRole("button", {
      name: "Отметить выполненным: Жим штанги лёжа, подход 1",
      exact: true,
    })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Reflect.get(window, "__restTest").commands.some(
          (c: { until: number | null }) => c.until !== null,
        ),
      ),
    )
    .toBe(true);
  await page
    .getByRole("button", { name: "Свернуть тренировку", exact: true })
    .click();
  const until = await page.evaluate(() => {
    const t = Reflect.get(window, "__restTest");
    const command = t.commands
      .filter((c: { until: number | null }) => c.until !== null)
      .at(-1);
    t.state.action = {
      ...command,
      type: "extend",
      id: "extend-30",
      until: command.until + 30000,
    };
    t.notify();
    return command.until + 30000;
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("tyaga-draft-account:daily-user")!)
            .restUntil,
      ),
    )
    .toBe(until);
  await page.evaluate(() => {
    const t = Reflect.get(window, "__restTest");
    const command = t.commands
      .filter((c: { until: number | null }) => c.until !== null)
      .at(-1);
    t.state.action = { ...command, type: "open", id: "open-from-notification" };
    t.notify();
  });
  await expect(
    page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true }),
  ).toBeFocused();
  await expect(
    page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true }),
  ).toHaveValue("80");
  f.clean();
});
