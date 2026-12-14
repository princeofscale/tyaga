import type { Page } from "@playwright/test";
import { beginSession, expect, test } from "./device";

const back = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event("tyaga:back", { cancelable: true })));

async function mockAndroid(page: Page, allowed = true, restChannelEnabled = true) {
  await page.addInitScript(({ allowed, restChannelEnabled }) => {
    const plugin = (name: string, actions: string[]) => ({ name, methods: [
      ...[...actions, "sync", "removeListener"].map((name) => ({ name, rtype: "promise" })),
      { name: "addListener", rtype: "callback" },
    ] });
    Object.assign(window, {
      CapacitorCustomPlatform: { name: "android" },
      Capacitor: {
        PluginHeaders: [
          plugin("RestTimer", ["getState", "enable", "disable", "openSettings", "acknowledge", "getLockSetEvents", "syncLockSets", "clearLockSets", "acknowledgeLockSets"]),
          plugin("AndroidWidget", ["readLaunch", "acknowledgeLaunch"]),
        ],
        nativeCallback: () => "listener",
        nativePromise: async (name: string, method: string, args: { id?: string } = {}) => {
          if (name === "AndroidWidget") {
            if (method === "readLaunch") return JSON.parse(localStorage.getItem("test-launch") ?? "{}");
            if (method === "acknowledgeLaunch") localStorage.removeItem("test-launch");
            if (method === "sync") sessionStorage.setItem("test-widget", JSON.stringify(args));
            return;
          }
          if (method === "openSettings") sessionStorage.setItem("test-settings", JSON.stringify(args));
          if (method === "getState" || method === "enable") return {
            supported: true, lockSetsSupported: true, channel: "android", enabled: allowed, exact: true,
            notificationsAllowed: allowed, restChannelEnabled, lockChannelEnabled: true, permission: allowed && restChannelEnabled,
            action: JSON.parse(localStorage.getItem("test-action") ?? "null"),
          };
          if (method === "getLockSetEvents") return { events: [] };
          if (method === "syncLockSets") return { blocked: false };
          if (method === "acknowledge" && args.id === "test-rest") localStorage.removeItem("test-action");
        },
      },
    });
  }, { allowed, restChannelEnabled });
}

for (const allowed of [false, true]) {
  test(`При отказе в уведомлениях открываются настройки ${allowed ? "канала отдыха" : "приложения"}`, async ({ page }) => {
    await mockAndroid(page, allowed, !allowed);
    await beginSession(page);
    await page.getByRole("button", { name: /Включить уведомление на телефон/ }).tap();
    const dialog = page.getByRole("dialog", { name: "Уведомления отдыха" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(allowed ? "Канал отдыха выключен в Android" : "Нет разрешения Android на уведомления")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Проверить уведомление" })).toHaveCount(0);
    const settings = allowed ? "Звук и вибрация в Android" : "Настройки уведомлений телефона";
    await dialog.getByRole("button", { name: settings }).tap();
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("test-settings") ?? "null")))
      .toEqual({ kind: allowed ? "restChannel" : "notifications" });
    await back(page);
    await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
  });
}

test("Системная кнопка и история сначала закрывают меню, затем сворачивают тренировку", async ({ page }) => {
  await beginSession(page);
  const menu = page.getByRole("menu");
  const open = page.getByRole("button", { name: "Параметры тренировки" });
  const field = page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true });
  await open.tap();
  await expect(menu).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(menu).toHaveCount(0);
  await expect(field).toBeVisible();
  await open.tap();
  await expect(menu).toBeVisible();
  await page.goBack();
  await expect(menu).toHaveCount(0);
  await expect(field).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.getByRole("button", { name: "Продолжить тренировку", exact: true })).toBeVisible();
  expect(await back(page)).toBe(false);
  await page.getByRole("navigation", { name: "Основная навигация" }).getByRole("button", { name: "Тренировка" }).tap();
  await expect(field).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Продолжить тренировку", exact: true })).toBeVisible();
  expect(await back(page)).toBe(false);
});

test("Два продления со свернутым приложением дают +60, уведомление открывает нужный подход", async ({ page }) => {
  await mockAndroid(page);
  await beginSession(page);
  await page.getByRole("button", { name: "Свернуть тренировку" }).tap();
  await expect(page.getByRole("button", { name: "Продолжить тренировку", exact: true })).toBeVisible();
  const info = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("tyaga-draft-account:"))!;
    const d = JSON.parse(localStorage.getItem(key)!);
    const until = d.restUntil + 60000;
    localStorage.setItem("test-action", JSON.stringify({
      id: "test-rest", type: "open", accountId: key.split(":")[1], workoutId: d.workout.id,
      startedAt: d.startedAt, sourceSetId: d.restSourceSetId, ...d.restFocus, until,
      previousUntil: d.restUntil + 30000, previousDeadlines: [d.restUntil, d.restUntil + 30000],
    }));
    return { key, until, id: d.workout.id };
  });
  await page.reload();
  await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("test-action"))).toBeNull();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).restUntil, info.key)).toBe(info.until);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("test-widget") ?? "{}"))).toMatchObject({ workoutId: info.id, until: info.until });
});

test("Холодный старт с ярлыка не создаёт вторую тренировку", async ({ page }) => {
  await mockAndroid(page);
  await beginSession(page);
  const getId = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("test-widget") ?? "{}").workoutId);
  await expect.poll(getId).toBeTruthy();
  const previous = await getId();
  await page.evaluate(() => localStorage.setItem("test-launch", JSON.stringify({ id: "tap-1", route: "workout" })));
  await page.reload();
  await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
  expect(await getId()).toBe(previous);
  expect(await page.evaluate(() => localStorage.getItem("test-launch"))).toBeNull();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const [width, height, zoom, allowed] of [[320, 640, 100, true], [360, 720, 100, false], [390, 844, 150, true]] as const) {
  test(`Запись подхода и отдых доступны для касания ${width}×${height} / ${zoom}%`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockAndroid(page, allowed);
    await beginSession(page);
    if (zoom !== 100) await page.evaluate((size) => { document.documentElement.style.fontSize = size + "%"; }, zoom);
    await page.evaluate(async () => { await document.fonts.ready; });
    const mark = page.getByRole("button", { name: "Отметить выполненным: Жим штанги лёжа, подход 2" });
    const kg = page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true });
    const add = page.getByRole("button", { name: "Плюс 15 секунд" });
    for (const control of [mark, kg, add]) {
      await expect(control).toBeVisible();
      await expect.poll(() => control.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return el.contains(hit) ? "доступно" : `${Math.round(box.top)}–${Math.round(box.bottom)}: ${hit?.className ?? "вне экрана"}`;
      }), { timeout: 2000, message: `Видимость ${control}` }).toBe("доступно");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!allowed) await expect(page.getByRole("button", { name: /Включить уведомлен/ }).first()).toBeInViewport();
  });
}

test("Шаг веса, звук и вибрация не зависят друг от друга; Назад убирает панель ввода", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "vibrate", { value: (pattern: VibratePattern) => {
      sessionStorage.setItem("test-tap", JSON.stringify(pattern));
      return true;
    } });
  });
  await beginSession(page);
  const menu = page.getByRole("button", { name: "Параметры тренировки" });
  const sound = page.getByRole("menuitemcheckbox", { name: /Звук таймера/ });
  const vibration = page.getByRole("menuitemcheckbox", { name: /Вибрация в зале/ });
  await menu.tap();
  await sound.tap();
  await expect(sound).not.toBeChecked();
  await expect(vibration).toBeChecked();
  await back(page);
  const field = page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true });
  await field.tap();
  await page.setViewportSize({ width: 360, height: 415 });
  const shift = page.getByRole("group", { name: "Ввод подхода" }).getByRole("button", { name: /Увеличить на/ });
  await expect(shift).toBeInViewport();
  await expect(field).toBeInViewport();
  await shift.tap();
  await expect(field).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem("test-tap"))).toBe("16");
  expect(await back(page)).toBe(true);
  await expect(shift).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(field).toBeVisible();
  await menu.tap();
  await vibration.tap();
  await sound.tap();
  await back(page);
  await page.reload();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).tap();
  await menu.tap();
  await expect(sound).toBeChecked();
  await expect(vibration).not.toBeChecked();
  await back(page);
  await page.evaluate(() => sessionStorage.removeItem("test-tap"));
  await field.tap();
  await shift.tap();
  expect(await page.evaluate(() => sessionStorage.getItem("test-tap"))).toBeNull();
});

test("Быстрый повтор создаёт новую запись без готовых подходов; старт с недавнего упражнения", async ({ page }) => {
  await beginSession(page);
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  await page.getByText("Тренировка сохранена", { exact: true }).waitFor();
  await page.goto("/");
  const recent = page.getByRole("button", { name: "Начать с упражнения: Жим штанги лёжа" });
  await expect(recent).toBeVisible();
  await page.getByRole("button", { name: /^Повторить прошлую тренировку/ }).tap();
  const field = page.getByLabel("Жим штанги лёжа, подход 1, вес", { exact: true });
  await expect(field).toHaveValue("60");
  const result = await page.evaluate(async () => {
    const { workouts } = await (await fetch("/api/data")).json() as { workouts: { id: string }[] };
    const key = Object.keys(localStorage).find((k) => k.startsWith("tyaga-draft-account:"))!;
    const { workout } = JSON.parse(localStorage.getItem(key)!);
    return { fresh: workout.id !== workouts[0].id, done: workout.exercises[0].sets.some((s: {done: boolean}) => s.done), count: workouts.length };
  });
  expect(result).toEqual({ fresh: true, done: false, count: 1 });
  await page.getByRole("button", { name: "Отметить выполненным: Жим штанги лёжа, подход 1" }).tap();
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  await page.getByText("Тренировка сохранена", { exact: true }).waitFor();
  await page.goto("/");
  await recent.tap();
  await expect(field).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("На 320 px все пять вкладок доступны и восстановление с первого экрана открывает выбор копии", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  const tabs = nav.getByRole("button");
  await expect(tabs).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Начать тренировку", exact: true })).toBeInViewport();
  for (const tab of await tabs.all()) {
    await expect(tab).toBeInViewport({ ratio: 1 });
    const target = await tab.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(48);
    expect(target!.height).toBeGreaterThanOrEqual(48);
  }
  await page.getByRole("button", { name: "Восстановить журнал" }).tap();
  await page.getByRole("button", { name: "Восстановить из файла" }).tap();
  await expect(page.getByRole("dialog", { name: "Восстановление из копии" })).toBeVisible();
  await back(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await nav.getByRole("button", { name: "Ещё", exact: true }).tap();
  for (const name of ["Программы", "Друзья", "Мой профиль", "Добавки", "Упражнения"]) {
    await expect(page.getByRole("dialog").getByRole("button", { name, exact: true })).toBeVisible();
  }
  await page.getByRole("dialog").getByRole("button", { name: "Программы", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "Программы", exact: true })).toBeVisible();
});
