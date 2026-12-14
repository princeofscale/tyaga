import type { Page } from "@playwright/test";
import { beginSession, expect, test } from "./device";

const readJournal = (page: Page) => page.evaluate(async () => {
  const data = await (await fetch("/api/data")).json() as { workouts: unknown[] };
  return { entries: data.workouts.length, draft: Object.keys(localStorage).some((k) => k.startsWith("tyaga-draft-account:")) };
});
const finish = (page: Page) => page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
const saved = (page: Page) => page.getByText("Тренировка сохранена", { exact: true });

test("Сразу после подтверждения сохранённая тренировка переживает перезапуск", async ({ page }) => {
  await beginSession(page);
  await finish(page);
  await saved(page).waitFor();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Сегодня", exact: true })).toBeVisible();
  expect(await readJournal(page)).toEqual({ entries: 1, draft: false });
});

for (const failure of ["abort", "exception"]) {
  test(`Ошибка хранилища (${failure}): черновик остаётся, повтор сохраняет ровно одну запись`, async ({ page }) => {
    await beginSession(page);
    await page.evaluate((kind) => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
        if (this.name !== "files" || args[1] !== "db") return put.apply(this, args);
        IDBObjectStore.prototype.put = put;
        if (kind === "exception") throw new DOMException("Test storage full", "QuotaExceededError");
        const request = put.apply(this, args);
        this.transaction.abort();
        return request;
      };
    }, failure);
    await finish(page);
    await expect(page.getByText(/Не удалось сохранить данные на телефоне/).first()).toBeVisible();
    await expect(saved(page)).toHaveCount(0);
    expect(await readJournal(page)).toEqual({ entries: 0, draft: true });
    await page.getByRole("button", { name: "Повторить сохранение" }).tap();
    await saved(page).waitFor();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Сегодня", exact: true })).toBeVisible();
    expect(await readJournal(page)).toEqual({ entries: 1, draft: false });
  });
}

for (const status of [200, 401]) {
  test(`Потеря локальной сессии (${status}) не стирает замеры и черновик`, async ({ page }) => {
    await beginSession(page);
    const { weightKey, queue } = await page.evaluate((code) => {
      const id = Object.keys(localStorage).find((key) => key.startsWith("tyaga-draft-account:"))!.split(":")[1];
      const key = `tyaga-bodyweight-sync:${id}:cloud:offline`;
      const entry = { id: "local", date: "2026-03-08", weightKg: 76.5, createdAt: 123456 };
      const queue = JSON.stringify({
        entries: [entry], goal: { targetWeightKg: null, startWeightKg: null }, revisions: {}, conflicts: {},
        pending: { [`weight:${entry.date}`]: { value: entry, revision: 0, mutationId: "local-change" } },
      });
      localStorage.setItem(key, queue);
      const original = window.fetch;
      window.fetch = (input, init) => {
        if (input !== "/api/auth/session") return original(input, init);
        return Promise.resolve(Response.json({ registered: true, profile: null }, { status: code }));
      };
      window.dispatchEvent(new Event("tyaga:auth-expired"));
      return { weightKey: key, queue };
    }, status);
    await expect(page.getByText(/Не удалось подтвердить локальный профиль/)).toBeVisible();
    await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), weightKey)).toBe(queue);
    expect(await readJournal(page)).toEqual({ entries: 0, draft: true });
    await page.reload();
    await expect(page.getByRole("button", { name: "Продолжить тренировку", exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), weightKey)).toBe(queue);
  });
}

test("Сбой чтения при запуске не заменяет журнал новым и не стирает открытый черновик", async ({ page }) => {
  await beginSession(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("failed-open")) return;
    sessionStorage.setItem("failed-open", "1");
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === "tyaga-device") throw new DOMException("Test unavailable", "UnknownError");
      return open(name, version);
    };
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Журнал не открылся" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Выйти из аккаунта" })).toHaveCount(0);
  await page.getByRole("button", { name: "Повторить запуск" }).tap();
  await page.getByRole("button", { name: "Продолжить тренировку", exact: true }).tap();
  await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
  expect(await readJournal(page)).toEqual({ entries: 0, draft: true });
});
