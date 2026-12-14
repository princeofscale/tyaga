import type { Page } from "@playwright/test";
import { beginSession, expect, test } from "./device";

async function phoneSettings(page: Page) {
  const nav = page.getByRole("navigation", { name: "Основная навигация" });
  await expect(nav.getByRole("button")).toHaveCount(5);
  await nav.getByRole("button", { name: "Ещё", exact: true }).tap();
  await page.getByRole("button", { name: /Телефон и данные/ }).tap();
  const panel = page.getByRole("region", { name: "Облако", exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

async function mockCloud(page: Page) {
  const logins: string[] = [];
  const transfers: Array<{ owner: string; workouts: number }> = [];
  await page.route("https://cloud.tyaga.test/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = {
      "access-control-allow-origin": "https://localhost", "access-control-allow-headers": "content-type,authorization",
      "access-control-expose-headers": "X-Tyaga-Session", "access-control-allow-methods": "GET,POST,OPTIONS,PUT",
    };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (["/api/auth/login", "/api/auth/recover"].includes(path)) {
      const { email } = req.postDataJSON();
      logins.push(email);
      return route.fulfill({ headers: { ...headers, "X-Tyaga-Session": `test-${email[0]}` }, json: {
        profile: { email, id: `test-id-${email[0]}`, displayName: "Атлет", timeZone: "Europe/Astrakhan", bodyMassKg: null },
        ...(path.endsWith("recover") ? { recoveryCode: "TEST-ONLY-NEW-CODE" } : {}),
      } });
    }
    if (path === "/api/auth/session") {
      const id = req.headers().authorization.slice(-1);
      return route.fulfill({ headers, json: { profile: { id: `test-id-${id}`, email: `${id}@example.invalid` } } });
    }
    if (path === "/api/sync/changes") return route.fulfill({ headers, json: { docs: [], cursor: 0, more: false } });
    if (path === "/api/sync/apply") {
      const { docs } = req.postDataJSON();
      transfers.push({ owner: req.headers().authorization, workouts: docs.filter((d: { kind: string }) => d.kind === "workout").length });
      return route.fulfill({ headers, json: { applied: docs.length, skipped: 0 } });
    }
    return route.fulfill({ headers, status: 404, json: {} });
  });
  return { logins, transfers };
}

test("После отключения облака другой аккаунт не получает офлайн-тренировку", async ({ page }) => {
  const calls = await mockCloud(page);
  const login = async (email: string) => {
    const panel = await phoneSettings(page);
    await panel.getByLabel("Почта").fill(email);
    await panel.getByLabel("Пароль", { exact: true }).fill("offline-test-password");
    const connect = panel.getByRole("button", { name: "Войти в облако" });
    await expect(connect).toBeDisabled();
    const consent = panel.getByRole("checkbox", { name: /Это мой аккаунт/ });
    await expect(consent).toHaveAccessibleName(new RegExp(email));
    if (email.startsWith("b@")) await expect(consent).toHaveAccessibleName(/1 тренировка/);
    await consent.check();
    await connect.tap();
  };
  await page.goto("/");
  await login("a@example.invalid");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("tyaga-cloud") ?? "{}").lastSyncAt)).toBeTruthy();
  await page.getByRole("button", { name: "Отключить", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Войти в облако" })).toBeVisible();
  await beginSession(page);
  await page.getByRole("button", { name: "Завершить тренировку", exact: true }).tap();
  await expect(page.getByText("Тренировка сохранена", { exact: true })).toBeVisible();
  await page.goto("/");
  await login("b@example.invalid");
  await expect(page.getByText(/Этот журнал связан с другим аккаунтом/)).toBeVisible();
  expect(calls.logins).toEqual(["a@example.invalid"]);
  expect(calls.transfers.some((entry) => entry.workouts > 0)).toBe(false);
  await page.reload();
  await login("a@example.invalid");
  await expect.poll(() => calls.transfers.filter((entry) => entry.workouts)).toEqual([{ owner: "Bearer test-a", workouts: 1 }]);
});

test("Код восстановления нельзя потерять нажатием Назад; экономия сохраняется после перезапуска", async ({ page }) => {
  await mockCloud(page);
  await page.goto("/");
  const panel = await phoneSettings(page);
  await page.getByRole("switch", { name: /Экономия заряда/ }).check();
  await panel.getByRole("button", { name: "Забыл пароль" }).tap();
  await panel.getByLabel("Почта").fill("a@example.invalid");
  await panel.getByLabel("Код восстановления").fill("TEST-ONLY-OLD-CODE");
  await panel.getByLabel("Новый пароль").fill("offline-test-password");
  await panel.getByRole("checkbox", { name: /Это мой аккаунт/ }).check();
  await panel.getByRole("button", { name: "Установить пароль" }).tap();
  const prompt = page.getByRole("dialog", { name: "Новый код восстановления" });
  await expect(prompt.getByText("TEST-ONLY-NEW-CODE")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("tyaga:back", { cancelable: true })));
  await expect(prompt.getByText(/Сначала запиши код/)).toBeVisible();
  await prompt.getByRole("checkbox").check();
  await prompt.getByRole("button", { name: "Готово" }).tap();
  await expect(prompt).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html[data-power-saver]")).toHaveCount(1);
});
