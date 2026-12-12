import { expect, test } from "@playwright/test";
import { mark, round01Fixture, startWith } from "./fixtures/round01";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/browser-test";

test("web rest subscribes this browser, reschedules on +30, and cancels on pause", async ({ page }) => {
  await page.addInitScript((endpoint) => {
    const notices: string[] = [];
    const messages: Array<{ type: string }> = [];
    let subscription: { endpoint: string; options: { applicationServerKey: ArrayBuffer }; toJSON: () => { endpoint: string }; unsubscribe: () => Promise<boolean> } | null = null;
    const worker = { postMessage: (data: { type: string }, ports?: MessagePort[]) => {
      messages.push(data);
      if (ports?.[0]) ports[0].postMessage({ action: null });
    } };
    const registration = Object.assign(new EventTarget(), {
      active: worker,
      pushManager: {
        getSubscription: async () => subscription,
        subscribe: async ({ applicationServerKey }: PushSubscriptionOptionsInit) => {
          if (!(applicationServerKey instanceof ArrayBuffer)) throw new Error("Missing application server key");
          subscription = { endpoint, options: { applicationServerKey }, toJSON: () => ({ endpoint }), unsubscribe: async () => { subscription = null; return true; } };
          return subscription;
        },
      },
      getNotifications: async () => [],
      showNotification: async (title: string) => { notices.push(title); },
    });
    Object.defineProperty(navigator, "serviceWorker", {
      value: Object.assign(new EventTarget(), {
        controller: worker,
        register: async () => registration,
        getRegistration: async () => registration,
      }),
    });
    Object.defineProperty(window, "Notification", { value: {
      permission: "default",
      async requestPermission() { this.permission = "granted"; return "granted"; },
    } });
    Object.assign(window, { __webRest: { messages, notices } });
  }, ENDPOINT);
  await round01Fixture(page);
  const requests: Array<{ path: string; method: string; body: Record<string, unknown> | null }> = [];
  await page.route("**/api/push/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push({ path, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
    const result = path.endsWith("vapid-key") ? { publicKey: "BA", serverPushSupported: true }
      : path.endsWith("subscribe") ? { subscribed: true }
      : path.endsWith("test") ? { sent: 1 }
      : { serverScheduled: true };
    await route.fulfill({ json: result });
  });

  await page.getByRole("button", { name: "Ещё", exact: true }).last().click();
  await page.getByRole("button", { name: /^Уведомления отдыха/ }).click();
  const dialog = page.getByRole("dialog", { name: "Уведомления отдыха" });
  await dialog.getByRole("button", { name: "Включить уведомления" }).click();
  await expect(dialog.getByText(/^Web Push подключён/)).toBeVisible();
  await dialog.getByRole("button", { name: "Проверить уведомление" }).click();
  await expect(dialog.getByText(/^Тестовый push отправлен/)).toBeVisible();
  expect(requests.find((r) => r.path.endsWith("test"))?.body).toEqual({ endpoint: ENDPOINT });
  await dialog.getByRole("button", { name: "Закрыть окно" }).click();

  await startWith(page, "Жим штанги лёжа");
  await mark(page, 1);
  const current = () => requests.filter((r) => r.path.endsWith("rest-timer") && r.method === "PUT").at(-1)?.body;
  await expect.poll(current).toMatchObject({ endpoint: ENDPOINT, exerciseId: "bench", exerciseName: "Жим штанги лёжа" });
  const first = current()!;
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__webRest").messages.some((msg: { type: string }) => msg.type === "SCHEDULE_REST"))).toBe(true);
  await page.getByRole("button", { name: "Плюс 30 секунд" }).click();
  await expect.poll(current).toMatchObject({ workoutId: first.workoutId, until: Number(first.until) + 30_000 });
  await page.getByRole("button", { name: "Приостановить таймер" }).click();
  await expect.poll(() => requests.find((r) => r.path.endsWith("rest-timer") && r.method === "DELETE" && r.body?.workoutId === first.workoutId)?.body)
    .toMatchObject({ endpoint: ENDPOINT, workoutId: first.workoutId });
  await page.getByRole("button", { name: "Продолжить таймер" }).click();
  await expect.poll(() => requests.filter((r) => r.method === "PUT" && r.path.endsWith("rest-timer")).length).toBe(3);
  await page.getByRole("button", { name: "Свернуть тренировку" }).click();
  // The pending alarm belongs to the server even when the workout screen is no longer visible.
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__webRest").messages.at(-1)?.inWorkout)).toBe(false);
  expect(await page.evaluate(() => Reflect.get(window, "__webRest").notices)).toEqual([]);
});
