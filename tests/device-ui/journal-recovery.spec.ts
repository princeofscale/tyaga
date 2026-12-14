import { type Page } from "@playwright/test";
import { beginSession, expect, test } from "./device";

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first();
const open = async (page: Page) => {
  await button(page, "Ещё").tap();
  await button(page, /^Резервная копия/).tap();
};
const choose = async (page: Page, text: string) => {
  await page.getByLabel("Файл истории тренировок").setInputFiles({ name: "journal.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await button(page, "Показать предпросмотр").tap();
};
async function mockSave(page: Page) {
  await page.addInitScript(() => {
    const plugin = (name: string, actions: string[]) => ({ name, methods: [
      ...[...actions, "sync", "removeListener"].map(name => ({ name, rtype: "promise" })),
      { name: "addListener", rtype: "callback" },
    ] });
    Object.assign(window, { CapacitorCustomPlatform: { name: "android" }, Capacitor: {
      PluginHeaders: [plugin("BackupFile", ["begin", "append", "save", "abort"]), plugin("AndroidWidget", ["readLaunch", "acknowledgeLaunch"]),
        plugin("RestTimer", ["getState", "getLockSetEvents", "syncLockSets", "clearLockSets", "acknowledgeLockSets"])],
      nativeCallback: () => "mock",
      nativePromise: async (name: string, method: string, args: { text?: string }) => {
        if (name === "BackupFile") {
          if (method === "begin") {
            sessionStorage.removeItem("file");
            return sessionStorage.getItem("cancel") ? { status: "cancelled" } : { status: "ready", id: "file" };
          }
          if (method === "append") sessionStorage.setItem("file", (sessionStorage.getItem("file") ?? "") + args.text);
          if (method === "save") return { status: "verified" };
        }
        if (method === "getLockSetEvents") return { events: [] };
        return {};
      },
    } });
  });
}

test("Android: отмена не подтверждает копию, v6 возвращает черновик с проверкой и не затирает открытую тренировку", async ({ page }) => {
  await mockSave(page);
  await beginSession(page);
  await button(page, "Свернуть тренировку").tap();
  await open(page);
  await page.evaluate(() => sessionStorage.setItem("cancel", "1"));
  await button(page, "Скачать полную копию").tap();
  await expect(page.locator(".toast")).toContainText("Сохранение отменено");
  await page.evaluate(() => sessionStorage.removeItem("cancel"));
  await button(page, "Скачать полную копию").tap();
  await expect(page.locator(".toast")).toContainText("сохранена и проверена");
  const file = await page.evaluate(() => sessionStorage.getItem("file")!);
  const copy = JSON.parse(file);
  expect(copy.draft.workout.exercises[0].sets[0]).toMatchObject({ weight: 60, reps: 10, done: true });
  expect(copy.draft.restUntil).toBeNull();
  expect(copy.draft.owner).toBeUndefined();
  await button(page, "Восстановить из файла").tap();
  await choose(page, file.replace('"weight":60', '"weight":65'));
  await expect(page.getByText(/Не совпала контрольная сумма/)).toBeVisible();
  await choose(page, file);
  await expect(page.getByText(/Уже открыта другая тренировка/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /как новую тренировку/ })).toHaveCount(0);
  // Simulate a later restart after closing the workout, within this test profile only.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith("tyaga-draft-account:"))!;
    localStorage.removeItem(key);
  });
  await page.goto("/");
  await open(page);
  await button(page, "Восстановить из файла").tap();
  await choose(page, file);
  await expect(page.getByText("Контрольная сумма совпала.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /как новую тренировку/ })).toBeChecked();
  await button(page, "Импортировать").tap();
  await button(page, "Открыть тренировку").tap();
  await page.reload();
  await expect(button(page, "Продолжить тренировку")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith("tyaga-draft-account:"))!)!));
  expect(saved.workout.id).not.toBe(copy.draft.workout.id);
  expect(saved.workout.exercises[0].sets).toEqual(copy.draft.workout.exercises[0].sets);
  expect(saved.restUntil).toBeNull();
  await open(page);
  await button(page, "Восстановить из файла").tap();
  await expect(button(page, /Перед переносом/)).toBeVisible();
});

test("Автокопия черновика переживает перезапуск, доступна в предпросмотре и ничего не заменяет без подтверждения", async ({ page }) => {
  await beginSession(page);
  await button(page, "Свернуть тренировку").tap();
  await open(page);
  await button(page, "Восстановить из файла").tap();
  const local = page.getByRole("region", { name: "Автокопии на телефоне" });
  await expect(local.getByRole("button", { name: /черновик/ })).toBeVisible({ timeout: 12500 });
  await page.reload();
  await open(page);
  await button(page, "Восстановить из файла").tap();
  await local.getByRole("button", { name: /черновик/ }).tap();
  await button(page, "Показать предпросмотр").tap();
  await expect(page.getByText("Контрольная сумма совпала.")).toBeVisible();
  await expect(page.getByText(/Уже открыта другая тренировка/)).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Перед переносом: отказ записи снимка останавливает импорт, повтор и просмотр отличающейся версии не меняют оригинал", async ({ page }) => {
  await beginSession(page);
  await button(page, "Завершить тренировку").tap();
  await expect(page.getByText("Тренировка сохранена", { exact: true })).toBeVisible();
  await page.reload();
  await open(page);
  await button(page, "Восстановить из файла").tap();
  const history = () => page.evaluate(async () => {
    const data = await (await fetch("/api/data")).json() as { workouts: import("../../src/lib/types").Workout[] };
    return data.workouts;
  });
  const [original] = await history();
  const incoming = { ...original, id: "second", notes: "Перенести отдельно" };
  const other = { ...original, notes: "Вариант из старой копии" };
  const file = JSON.stringify({ version: 3, workouts: [incoming, other] });
  await choose(page, file);
  await expect(page.getByText("Новых 1 · Уже есть 0 · Отличаются 1")).toBeVisible();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      const req = put.apply(this, args);
      if (this.name === "backups" && Array.isArray(args[1])) {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return req;
    };
  });
  await button(page, "Импортировать").tap();
  await expect(page.getByText(/Перенос не начат/)).toBeVisible();
  expect(await history()).toEqual([original]);
  await button(page, "Импортировать").tap();
  await expect(page.getByRole("status", { name: "Итог восстановления" })).toContainText("добавлено 1");
  const after = await history();
  expect(after).toHaveLength(2);
  expect(after).toContainEqual(original);
  await page.reload();
  await open(page);
  await button(page, "Восстановить из файла").tap();
  await choose(page, file);
  await page.getByText("Отличающиеся записи: 1").tap();
  await button(page, "Открыть вариант как черновик").tap();
  await button(page, "Открыть тренировку").tap();
  await page.reload();
  await expect(button(page, "Продолжить тренировку")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith("tyaga-draft-account:"))!)!));
  expect(saved.workout.notes).toBe(other.notes);
  expect(saved.workout.id).not.toBe(original.id);
  expect(saved.editing).toBe(false);
  expect(await history()).toEqual(after);
});

test("Уцелевший черновик 1.2 остаётся изолированным после создания отдельного журнала и перезапуска", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("partial")) {
      localStorage.setItem("tyaga-draft-account:prior", "private-orphan");
      localStorage.setItem("tyaga-cloud", JSON.stringify({ email: "prior@example.invalid", token: "dummy" }));
      sessionStorage.setItem("partial", "1");
    }
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Журнал не открылся" })).toBeVisible();
  await button(page, "Восстановить в отдельном журнале").tap();
  await button(page, "Отмена").tap();
  expect(await page.evaluate(() => localStorage.getItem("tyaga-cloud"))).toContain("dummy");
  await button(page, "Восстановить в отдельном журнале").tap();
  await button(page, "Создать отдельный журнал").tap();
  await expect(button(page, "Начать тренировку")).toBeVisible();
  await page.reload();
  await expect(button(page, "Начать тренировку")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("tyaga-draft-account:prior"))).toBe("private-orphan");
  expect(await page.evaluate(() => localStorage.getItem("tyaga-cloud"))).toBeNull();
  await expect(page.locator("body")).not.toContainText("private-orphan");
});
