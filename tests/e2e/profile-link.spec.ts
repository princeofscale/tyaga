import { test, expect, type Page } from "@playwright/test";
import { nav, round01Fixture, NOW, doneWorkout } from "./fixtures/round01";
import { LaidDupPlan } from "../../src/domain/LaidDupPlan";
import type { Relationship } from "../../src/domain/FriendsService";

test.use({
  viewport: { width: 320, height: 760 },
  hasTouch: true,
  isMobile: true,
});
const id = "a048d7b6-c94f-48f4-a3b6-186fa14171ce";
const path = `/p/${id}`;
const athlete = {
  id,
  displayName: "Александра Миронова",
  gym: "",
  focus: "По плану: Жим штанги лёжа · 6/14 подх.",
  activeUntil: +NOW + 60000,
  weekWorkouts: 2,
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test("Ссылка: гость, вход, заявка, принятие, респект, скрытие журнала и удаление", async ({
  page,
}) => {
  const apk = page.waitForResponse("**/app-version.json");
  const { errors } = await round01Fixture(page, { signedOut: true });
  await (await apk).finished();
  // A new visitor has no account on this browser. The explicit login action must still win.
  await page.route(
    "**/api/auth/session",
    (route) => route.fulfill({ json: { registered: false, profile: null } }),
    { times: 2 },
  );
  let relation: Relationship = "none";
  let closed = false,
    hidden = false;
  await page.route(`**/api/profiles/${id}`, (r) =>
    closed
      ? r.fulfill({ status: 404, json: { error: "Закрыто" } })
      : r.fulfill({
          json: { id, displayName: athlete.displayName, canRequest: true },
        }),
  );
  await page.route(`**/api/friends/athletes/${id}/workouts?profile=1`, (r) =>
    r.fulfill({
      json: {
        athlete: { ...athlete, historyHidden: hidden },
        relationship: relation,
        canRequest: relation === "none",
        serverTime: +NOW,
        workouts:
          relation === "friends" && !hidden
            ? [
                {
                  id: "lift",
                  athleteId: id,
                  name: "Ноги и спина",
                  date: "2026-11-09",
                  setsCount: 10,
                  volumeKg: 3300,
                  duration: 42,
                  kudosCount: 0,
                  hasGivenKudos: false,
                },
              ]
            : [],
      },
    }),
  );
  await page.route("**/api/friends/requests", (r) => {
    expect(r.request().postDataJSON()).toEqual({ profileId: id });
    relation = "outgoing";
    return r.fulfill({ json: { ok: true } });
  });
  await page.route(`**/api/friends/connections/${id}`, (r) => {
    relation = r.request().method() === "PUT" ? "friends" : "none";
    return r.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/friends/kudos/lift", (r) =>
    r.fulfill({ json: { ok: true } }),
  );
  closed = true;
  await page.goto(path);
  await expect(page.getByText("Профиль недоступен")).toBeVisible();
  closed = false;
  await page.reload();
  await expect(
    page.getByRole("heading", { name: athlete.displayName }),
  ).toBeVisible();
  await fits(page);
  await button(page, "Добавить в друзья").click();
  await page.locator("#auth-email").fill("round01@example.test");
  await page.locator("#auth-password").fill("correct horse battery");
  await button(page, "Войти в Тягу").click();
  await expect(page.locator(".ath-private")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(path);
  await button(page, "Добавить в друзья").click();
  await button(page, "Отменить заявку").click();
  await expect(button(page, "Добавить в друзья")).toBeVisible();
  relation = "incoming";
  await page.reload();
  await expect(button(page, "Отклонить")).toBeVisible();
  await button(page, "Принять заявку").click();
  await page.getByRole("button", { name: /Респект/ }).click();
  await expect(page.getByRole("button", { name: /Респект/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("Ноги и спина")).toBeVisible();
  await fits(page);
  hidden = true;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(page.getByText("Журнал скрыт настройками атлета")).toBeVisible();
  await expect(page.getByText("Ноги и спина")).toHaveCount(0);
  await button(page, "Удалить из друзей").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить", exact: true })
    .click();
  await expect(button(page, "Добавить в друзья")).toBeVisible();
  expect(errors).toEqual([]);
});

test("В профиле отдельно сохраняются пять разрешений, скрытая ссылка не возвращается после перезагрузки", async ({
  page,
}) => {
  const firstStatus = page.waitForResponse("**/api/friends?presence=1");
  const { errors } = await round01Fixture(page);
  await (await firstStatus).finished();
  let privacy = {
    publicLink: true,
    acceptRequests: true,
    shareHistory: true,
    sharePresence: true,
    shareFocus: true,
  };
  await page.route("**/api/friends/privacy", (r) => {
    if (r.request().method() === "PUT") privacy = r.request().postDataJSON();
    return r.fulfill({ json: privacy });
  });
  await page.goto("/p/me");
  await button(page, "Конфиденциальность").click();
  await expect(page.getByRole("switch")).toHaveCount(5);
  await page.getByRole("switch", { name: "Профиль по ссылке" }).click();
  await page.getByRole("switch", { name: "Статус «В зале»" }).click();
  await expect(
    page.getByRole("switch", { name: "Детали тренировки" }),
  ).toBeDisabled();
  await fits(page);
  await button(page, "Сохранить настройки").click();
  await expect(page.getByText(/Ссылка закрыта/)).toBeVisible();
  expect(privacy).toEqual({
    publicLink: false,
    acceptRequests: true,
    shareHistory: true,
    sharePresence: false,
    shareFocus: true,
  });
  await page.reload();
  await expect(page.getByText(/Ссылка закрыта/)).toBeVisible();
  await expect(button(page, "Ссылка")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Сегодня: фото отдельно от DUP, статус напарника и прогноз с шагом в 2,5 кг", async ({
  page,
}) => {
  const routines = LaidDupPlan.routines({
    version: "v2",
    startMonday: "2026-11-02",
    maxes: { bench: 100, squat: 120, deadlift: 165, ohp: 50 },
    extras: true,
    light: false,
  });
  const workouts = ["2026-10-24", "2026-10-31", "2026-11-07"].map((date, i) =>
    doneWorkout("База", date, [
      ["bench", 80 + 2 * i, 4, 3],
      ["squat", 100, 4, 3],
      ["deadlift-bar", 125 + i, 4, 3],
    ]),
  );
  const firstStatus = page.waitForResponse("**/api/friends?presence=1");
  const fixture = await round01Fixture(page, { routines, workouts });
  await (await firstStatus).finished();
  fixture.profile.bodyMassKg = 83;
  await page.route("**/api/friends?presence=1", (r) =>
    r.fulfill({ json: { serverTime: +NOW, friends: [athlete] } }),
  );
  await page.route(`**/api/friends/athletes/${id}/workouts?profile=1`, (r) =>
    r.fulfill({
      json: {
        athlete,
        serverTime: +NOW,
        relationship: "friends",
        workouts: [],
      },
    }),
  );
  await page.reload();
  await expect(page.locator(".today-friends")).toContainText(athlete.focus);
  await expect(page.locator(".hero-laid-strip")).toContainText("DUP v2");
  for (const width of [320, 390, 430, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await fits(page);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const image = document
            .querySelector(".plan-plate")!
            .getBoundingClientRect();
          const strip = document
            .querySelector(".hero-laid-strip")!
            .getBoundingClientRect();
          return strip.top >= image.bottom || strip.right <= image.left;
        }),
      )
      .toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 760 });
  await page.locator(".today-friends button").click();
  await expect(button(page, "Удалить из друзей")).toBeVisible();
  await nav(page, "Прогресс").click();
  await page
    .getByText("Разряд DOTS и прогноз целей", { exact: false })
    .first()
    .click();
  const score = page.locator(".sf-score strong");
  await expect(score).toBeVisible();
  const male = await score.innerText();
  await button(page, "Женская шкала").click();
  await expect(score).not.toHaveText(male);
  await page.getByRole("button", { name: /Увеличить цель Жим лёжа/ }).click();
  await expect(page.locator(".sf-target-stepper strong")).toHaveText(
    "102,5 кг",
  );
  await expect(page.locator(".sf-summary")).toContainText("нед.");
  await fits(page);
  await button(page, "Сбросить цель").click();
  await expect(page.locator(".sf-target-stepper strong")).toHaveText("100 кг");
  expect(fixture.errors).toEqual([]);
});
