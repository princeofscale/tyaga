import { expect, test } from "@playwright/test";
import type { Draft } from "../../src/lib/draft";
import { NOW, round01Fixture, startWith } from "./fixtures/round01";

// Full Chromium implements the notification service; headless-shell always denies it.
test.use({ channel: "chromium", serviceWorkers: "allow", permissions: ["notifications"], viewport: { width: 360, height: 740 } });

test("Сайт: кнопка из системной карточки переживает перезагрузку, отдых считается с нажатия", async ({ page, context }) => {
  const fixture = await round01Fixture(page);
  await page.route("**/api/push/vapid-key", route => route.fulfill({ json: { publicKey: null, serverPushSupported: false } }));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const worker = context.serviceWorkers()[0];
  // The app fixture uses a fixed date; align the real service worker with it.
  await worker.evaluate((now) => { Date.now = () => now; }, NOW.getTime());
  const name = "Жим штанги лёжа";
  await startWith(page, name);
  const cards = () => page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    return (await r.getNotifications({ tag: "tyaga-live-workout" })).map(n => ({ title: n.title, body: n.body,
      actions: (n as Notification & { actions: { title: string }[] }).actions.map(a => a.title) }));
  });
  expect(await cards()).toEqual([]);
  const openSettings = async () => {
    await page.getByRole("button", { name: "Параметры тренировки", exact: true }).click();
    await page.getByRole("menuitem", { name: /Уведомления отдыха/ }).click();
  };
  await openSettings();
  const dialog = page.getByRole("dialog", { name: "Уведомления отдыха" });
  await dialog.getByRole("button", { name: "Включить уведомления" }).click();
  const checkbox = dialog.getByRole("checkbox", { name: "Подходы на экране блокировки" });
  await expect(dialog).toContainText("Уведомления включены");
  await expect(checkbox).toBeEnabled();
  expect(await cards()).toEqual([]);
  await checkbox.check();
  await dialog.getByRole("button", { name: "Закрыть окно" }).click();
  const weight = page.getByLabel(`${name}, подход 1, вес`, { exact: true });
  await weight.fill("0");
  await weight.blur();
  await expect.poll(cards).toMatchObject([{ title: "Тренировка идёт", actions: [] }]);
  await weight.fill("62.5");
  await page.getByLabel(`${name}, подход 1, повторы`, { exact: true }).fill("8");
  await page.getByLabel(`${name}, подход 1, повторы`, { exact: true }).blur();
  await expect.poll(cards).toMatchObject([{ title: expect.stringContaining(name), body: expect.stringContaining("62,5"), actions: ["Подход выполнен"] }]);
  const tappedAt = NOW.getTime() + 30000;
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" }); });
  // Chromium has no Playwright API to press OS buttons. Dispatch the action of
  // the actual Notification twice into the installed worker, not a mock bridge.
  const seconds = await worker.evaluate(async at => {
    Date.now = () => at;
    const scope = globalThis as unknown as { registration: ServiceWorkerRegistration };
    const [notification] = await scope.registration.getNotifications({ tag: "tyaga-live-workout" });
    const tasks: Promise<unknown>[] = [];
    for (let i = 0; i < 2; i++) {
      dispatchEvent(Object.assign(new Event("notificationclick"), {
        action: "complete", notification, waitUntil(task: Promise<unknown>) { tasks.push(task); },
      }));
    }
    await Promise.all(tasks);
    const cache = await caches.open("tyaga-rest-meta-v1");
    const record = await (await cache.match("/__tyaga_lock_sets_v1"))!.json() as { events: { step: { restSeconds: number } }[] };
    if (record.events.length !== 1) throw new Error("Одна кнопка должна записать ровно один подход");
    return record.events[0].step.restSeconds;
  }, tappedAt);
  expect(seconds).toBeGreaterThan(0);
  await expect.poll(cards).toMatchObject([{ body: expect.stringContaining("Отдых до") }]);
  await page.clock.setFixedTime(new Date(tappedAt + 5000));
  await page.reload();
  await expect.poll(() => page.evaluate(() => {
    const draft: Draft = JSON.parse(localStorage.getItem("tyaga-draft-account:round01-user")!);
    const rows = draft.workout.exercises[0].sets.filter(s => s.done);
    return { weight: rows[0]?.weight, reps: rows[0]?.reps, count: rows.length, rest: draft.restUntil, at: draft.activity?.at };
  })).toEqual({ weight: 62.5, reps: 8, count: 1, rest: tappedAt + seconds * 1000, at: tappedAt });
  expect(fixture.savedBodies).toHaveLength(0);
  await page.getByRole("button", { name: "Ещё", exact: true }).last().click();
  await page.getByRole("button", { name: /^Уведомления отдыха/ }).click();
  await checkbox.uncheck();
  await expect.poll(cards).toEqual([]);
});
