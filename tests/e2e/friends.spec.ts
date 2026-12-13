import { mockWeights } from "./fixtures/bodyweight";
import { mockLive } from "./fixtures/live";
import { mockImportRuns } from "./fixtures/importRuns";
import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { DEFAULT_SETTINGS, makeWorkout, type Routine, type Workout } from "../../src/lib/model";
import { FriendsService, type FriendsData } from "../../src/domain/FriendsService";
import { mark, round01Fixture, startWith } from "./fixtures/round01";

// All requests are intercepted. These UI checks never use real users or production D1.
async function fixture(
  page: Page,
  options: { empty?: boolean; signedIn?: boolean; accountId?: string; workouts?: Workout[] } = {},
) {
  let signedIn = options.signedIn ?? true;
  let routines: Routine[] = [];
  let failReads = false;
  const errors: string[] = [],
    unexpected: string[] = [];
  const now = Date.now(),
    today = new Date().toISOString().slice(0, 10);
  const profile = {
    id: options.accountId ?? "me",
    email: "test@example.test",
    displayName: "Саша",
    timeZone: "UTC",
    bodyMassKg: 80,
    revision: 1,
    createdAt: new Date(now).toISOString(),
  };
  const data: FriendsData = {
    me: {
      id: profile.id,
      displayName: "Саша",
      inviteCode: "A1B2C3D4E5F6",
      gym: "",
      focus: "",
      activeUntil: 0,
      weekWorkouts: 2,
    },
    friends: options.empty
      ? []
      : [
          {
            id: "dima",
            displayName: "Дмитрий",
            gym: "Атлетика на Лесной",
            focus: "Спина и бицепс",
            activeUntil: now + 3600000,
            weekWorkouts: 3,
          },
          {
            id: "lena",
            displayName: "Елена",
            gym: "Другой зал",
            focus: "Ноги",
            activeUntil: 0,
            weekWorkouts: 1,
          },
        ],
    requests: options.empty
      ? []
      : [{ id: "artem", displayName: "Артём", direction: "incoming" }],
    feed: options.empty
      ? []
      : [
          {
            id: "workout-dima",
            athleteId: "dima",
            displayName: "Дмитрий",
            name: "Спина и бицепс",
            date: today,
            duration: 54,
            setsCount: 18,
            volumeKg: 4800,
            kudosCount: 2,
            hasGivenKudos: false,
          },
          {
            id: "workout-lena",
            athleteId: "lena",
            displayName: "Елена",
            name: "Ноги и корпус",
            date: today,
            duration: 45,
            setsCount: 14,
            volumeKg: 3200,
            kudosCount: 1,
            hasGivenKudos: false,
          },
        ],
    weekStart: today,
    today,
    serverTime: now,
  };
  const workout = makeWorkout(["bench", "pushup", "lat-pulldown"], [], "UTC");
  workout.name = "Спина и бицепс";
  workout.notes = "Личные заметки";
  workout.exercises[0].sets[0] = { ...workout.exercises[0].sets[0], done: true, weight: 65, reps: 8 };
  workout.exercises[1].sets[0].done = true;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname,
      method = request.method();
    const json = (value: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    if (path === "/api/auth/session")
      return json({ registered: true, profile: signedIn ? profile : null });
    if (path === "/api/auth/login") {
      signedIn = true;
      return json({ profile });
    }
    if (path === "/api/data")
      return json({
        workouts: options.workouts ?? [],
        settings: { ...DEFAULT_SETTINGS, timeZone: "UTC" },
      });
    if (path === "/api/product")
      return json({ routines, customExercises: [], favorites: [] });
    if (path === "/api/routines" && method === "PUT") {
      const routine = { ...request.postDataJSON(), revision: 1 } as Routine;
      routines = [...routines.filter((r) => r.id !== routine.id), routine];
      return json({ routine });
    }
    if (path === "/api/challenges" && method === "GET")
      return json({ accountId: profile.id, challenges: [] });
    if (path === "/api/preferences") {
      return method === "PUT"
        ? json({
            accountId: profile.id,
            preferences: request.postDataJSON()?.preferences ?? null,
            updatedAt: Date.now(),
          })
        : json({ accountId: profile.id, preferences: null, updatedAt: null });
    }
    if (path === "/api/friends" && method === "GET")
      return failReads
        ? json({ error: "Нет связи. Попробуй ещё раз." }, 503)
        : json({ ...data, serverTime: Date.now() });
    if (path === "/api/friends/status") {
      const body = request.postDataJSON();
      data.me = {
        ...data.me,
        gym: body.gym,
        focus: body.focus,
        activeUntil: body.inGym ? Date.now() + 7200000 : 0,
      };
      return json({ ok: true });
    }
    if (path === "/api/friends/requests") {
      const code = request.postDataJSON().code;
      if (code === data.me.inviteCode)
        return json({ error: "Это твой код. Отправь его другу." }, 400);
      if (code !== "112233445566") return json({ error: "Код не найден" }, 404);
      if (!data.requests.some((r) => r.id === "new-friend"))
        data.requests.push({
          id: "new-friend",
          displayName: "Иван",
          direction: "outgoing",
        });
      return json({ ok: true });
    }
    const athleteId = path.match(/^\/api\/friends\/athletes\/([^/]+)\/workouts$/)?.[1];
    if (athleteId && method === "GET") {
      const athlete = data.friends.find((item) => item.id === athleteId);
      if (!athlete) return json({ error: "Тренировки недоступны" }, 404);
      return json({ athlete, workouts: data.feed.filter((item) => item.athleteId === athleteId), serverTime: Date.now() });
    }
    if (path === "/api/friends/workouts/workout-dima" && method === "GET") {
      const item = data.feed.find((entry) => entry.id === "workout-dima");
      if (!item) return json({ error: "Тренировка недоступна" }, 404);
      return json(FriendsService.workoutBreakdown(workout, item));
    }
    if (path.startsWith("/api/friends/connections/")) {
      const id = path.split("/").pop()!;
      data.requests = data.requests.filter((r) => r.id !== id);
      if (method === "PUT")
        data.friends.push({
          id,
          displayName: "Артём",
          gym: "Спортзал у дома",
          focus: "Жим и дельты",
          activeUntil: Date.now() + 3600000,
          weekWorkouts: 2,
        });
      if (method === "DELETE") {
        data.friends = data.friends.filter((f) => f.id !== id);
        data.feed = data.feed.filter((w) => w.athleteId !== id);
      }
      return json({ ok: true });
    }
    if (path.startsWith("/api/friends/kudos/")) {
      const workout = data.feed.find((w) => w.id === path.split("/").pop())!;
      const given = request.postDataJSON().given as boolean;
      if (given !== workout.hasGivenKudos) workout.kudosCount += given ? 1 : -1;
      workout.hasGivenKudos = given;
      return json({ ok: true });
    }
    unexpected.push(`${method} ${path}`);
    return json({ error: "Unmocked request; never forwarded" }, 503);
  });
  await mockWeights(page, profile.id);
  await mockLive(page);
  await mockImportRuns(page);
  return {
    data,
    failReads: (value: boolean) => {
      failReads = value;
    },
    clean: () => {
      expect(errors).toEqual([]);
      expect(unexpected).toEqual([]);
    },
  };
}
const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Основная навигация" });
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}
async function screenshot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await mkdir("artifacts/friends", { recursive: true });
  await page.screenshot({
    path: `artifacts/friends/${name}.png`,
    fullPage: true,
  });
}

test("mobile navigation exposes programs and friends at every width; a ready program starts a workout", async ({
  page,
}) => {
  const f = await fixture(page, { empty: true });
  for (const width of [320, 360, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Сегодня", exact: true }),
    ).toBeVisible();
    for (const name of [
      "Сегодня",
      "Программы",
      "Друзья",
      "История",
      "Прогресс",
      "Упражнения",
    ])
      await expect(
        nav(page).getByRole("button", { name, exact: true }),
      ).toBeInViewport();
    await nav(page)
      .getByRole("button", { name: "Программы", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Программы", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Программа v2 · 5 дней/ }),
    ).toBeVisible();
    await noOverflow(page);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /Программа v2 · 5 дней/ }).click();
  await expect(page.locator(".routine-card")).toHaveCount(5);
  await screenshot(page, "programs-390");
  await page
    .locator(".routine-card")
    .first()
    .getByRole("button", { name: "Начать", exact: true })
    .click();
  await expect(page.locator(".workout-athletic")).toBeVisible();
  await expect(page.locator(".exercise-card").first()).toBeVisible();
  f.clean();
});

test("friends: accept, see active training, inspect exercises, and revoke access", async ({ page }) => {
  const f = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  const cards = page.locator(".friend-row-card");
  await expect(cards).toHaveCount(2);
  await page.getByRole("button", { name: "Принять", exact: true }).click();
  await expect(cards).toHaveCount(3);
  const friend = cards.filter({ has: page.getByRole("heading", { name: "Дмитрий", exact: true }) });
  await expect(friend.getByText("На тренировке", { exact: true })).toBeVisible();
  await friend.getByRole("button", { name: "Тренировки друга: Дмитрий", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Тренировки · Дмитрий", exact: true });
  await history.getByRole("button", { name: "Упражнения: Спина и бицепс", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Спина и бицепс", exact: true });
  await expect(details.getByRole("heading", { name: /Жим штанги лёжа/ })).toBeVisible();
  await expect(details.getByRole("heading", { name: /Отжимания от пола/ })).toBeVisible();
  await expect(details).toContainText("65 кг × 8");
  await expect(details).not.toContainText("Личные заметки");
  await expect(details.getByRole("heading", { name: /Тяга верхнего блока/ })).toHaveCount(0);
  await details.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await history.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  const kudos = page.getByRole("button", {
    name: "Респект: Дмитрий, Спина и бицепс",
    exact: true,
  });
  await kudos.click();
  await expect(kudos).toHaveAttribute("aria-pressed", "true");
  await expect(kudos).toContainText("3");
  await page.reload();
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  await expect(kudos).toHaveAttribute("aria-pressed", "true");
  await kudos.click();
  await expect(kudos).toHaveAttribute("aria-pressed", "false");
  f.data.friends.find(({ id }) => id === "dima")!.activeUntil = 0;
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(friend.getByText("На тренировке", { exact: true })).toHaveCount(0);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width > 960 ? 1080 : 844 });
    await noOverflow(page);
    if (width === 390 || width === 1440)
      await screenshot(page, `team-${width}`);
  }
  await page.getByRole("button", { name: "Удалить друга: Дмитрий", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Удалить из друзей?", exact: true });
  await remove.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(cards).toHaveCount(2);
  await expect(kudos).toHaveCount(0);
  f.clean();
});

test("invitations survive sign-in, show recoverable errors, and never fabricate friends", async ({
  page,
}) => {
  const f = await fixture(page, { empty: true, signedIn: false });
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto("/?friend=112233445566");
  const home = new URL("/", page.url()).href;
  await page.getByLabel("Почта", { exact: true }).fill("test@example.test");
  await page.getByLabel("Пароль", { exact: true }).fill("test passphrase");
  await page.getByRole("button", { name: "Войти в Тягу", exact: true }).click();
  const invite = page.getByRole("region", { name: "Добавить друга", exact: true });
  const input = invite.getByLabel("Код или ссылка друга", { exact: true });
  await expect(input).toHaveValue("112233445566");
  await input.fill(f.data.me.inviteCode);
  await invite.getByRole("button", { name: "Отправить заявку", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Это твой код");
  await expect(input).toHaveValue(f.data.me.inviteCode);
  await input.fill("https://tyaga.example/?friend=112233445566");
  await invite.getByRole("button", { name: "Отправить заявку", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(page).toHaveURL(home);
  const outgoing = page.getByText("Заявка отправлена", { exact: true }).last();
  await expect(outgoing).toBeVisible();
  await expect(page.locator(".friend-row-card")).toHaveCount(0);
  await screenshot(page, "empty-360");
  f.failReads(true);
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Нет связи");
  await expect(outgoing).toBeVisible();
  f.failReads(false);
  await page.getByRole("button", { name: "Обновить", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  f.clean();
});

test("friends Motion enters, reacts and settles without infinite background animation", async ({
  page,
}) => {
  const f = await fixture(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  const invitation = page.getByRole("button", { name: "Добавить друга", exact: true });
  await invitation.click();
  await expect(page.getByRole("region", { name: "Добавить друга", exact: true })).toBeVisible();
  await expect(page.locator(".friends-add-card")).toHaveCSS("opacity", "1");
  await invitation.click();
  await expect(page.locator(".friend-online-pill").first()).toHaveCSS("opacity", "1");
  const button = page.getByRole("button", {
    name: "Респект: Дмитрий, Спина и бицепс",
    exact: true,
  });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (a) =>
              a.playState === "running" &&
              a.effect?.getTiming().iterations === Infinity,
          ).length,
    ),
  ).toBe(0);
  f.clean();
});

test("friends overview separates people from activity and supports keyboard navigation", async ({ page }) => {
  const f = await fixture(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Разделы друзей" });
  const overviewTab = tabs.getByRole("tab", { name: /^Друзья/ });
  await overviewTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: /Вместе/ })).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: /Вместе/ })).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByRole("tabpanel", { name: /Программы/ })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(overviewTab).toBeFocused();

  const people = page.getByRole("region", { name: "Мои друзья", exact: true });
  const feed = page.getByRole("region", { name: "Тренировки друзей", exact: true });
  const add = page.getByRole("button", { name: "Добавить друга", exact: true });
  const firstProfile = people.getByRole("heading", { name: "Дмитрий", exact: true });
  await expect(firstProfile).toBeInViewport();
  await expect(add).toHaveAttribute("aria-expanded", "false");
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const [roster, activity] = await Promise.all([people.boundingBox(), feed.boundingBox()]);
    if (width < 960) {
      expect(activity!.y).toBeGreaterThan(roster!.y + roster!.height);
    } else {
      expect(activity!.x).toBeGreaterThan(roster!.x + roster!.width);
      expect(Math.abs(roster!.y - activity!.y)).toBeLessThan(3);
    }
    await noOverflow(page);
  }
  await page.setViewportSize({ width: 360, height: 844 });
  await people.getByRole("button", { name: "К ленте", exact: true }).click();
  await expect(feed.getByRole("heading", { name: "Тренировки друзей" })).toBeFocused();

  await add.click();
  await expect(page.getByLabel("Код или ссылка друга", { exact: true })).toBeFocused();
  await add.click();
  await expect(page.getByRole("region", { name: "Добавить друга", exact: true })).toHaveCount(0);
  await people.getByRole("button", { name: "Поделиться программой: Дмитрий", exact: true }).click();
  const program = page.getByRole("dialog", { name: "Общая программа", exact: true });
  await expect(program.getByRole("button", { name: "Дмитрий", exact: true })).toHaveAttribute("aria-pressed", "true");
  await program.getByRole("button", { name: "Закрыть окно", exact: true }).click();
  await people.getByRole("button", { name: "Вместе: Дмитрий", exact: true }).click();
  await expect(page.getByRole("region", { name: "Комната совместной тренировки" })).toBeVisible();
  f.clean();
});

test("revoke clears a selected friend's cards even when the refresh fails", async ({ page }) => {
  const f = await fixture(page);
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  const feed = page.getByRole("region", { name: "Тренировки друзей", exact: true });
  const filters = feed.getByRole("group", { name: "Фильтр по другу" });
  const filter = filters.getByRole("button", { name: "Дмитрий", exact: true });
  await filter.click();
  await expect(filter).toHaveAttribute("aria-pressed", "true");
  await expect(feed.getByRole("heading", { name: "Спина и бицепс" })).toBeVisible();
  await expect(feed.getByRole("heading", { name: "Ноги и корпус" })).toHaveCount(0);
  f.failReads(true);
  await page.getByRole("button", { name: "Удалить друга: Дмитрий", exact: true }).click();
  const remove = page.getByRole("dialog", { name: "Удалить из друзей?", exact: true });
  await remove.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Сохранено, но список не обновился");
  await expect(page.locator(".friend-row-card").filter({ hasText: "Дмитрий" })).toHaveCount(0);
  await expect(feed.getByRole("heading", { name: "Спина и бицепс" })).toHaveCount(0);
  await expect(feed.getByRole("heading", { name: "Ноги и корпус" })).toBeVisible();
  f.clean();
});

test("friends feed hiding is reversible on this device and does not change friendship", async ({ page }) => {
  const f = await fixture(page);
  const socialWrites: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/friends/") && request.method() !== "GET")
      socialWrites.push(request.url());
  });
  await page.setViewportSize({ width: 360, height: 800 });

  const showFriends = async () => {
    await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
    await expect(page.getByRole("region", { name: "Тренировки друзей", exact: true })).toBeVisible();
  };
  await page.goto("/");
  await showFriends();
  const feed = page.getByRole("region", { name: "Тренировки друзей", exact: true });
  const settings = feed.locator(".friends-feed-settings > summary");
  const dima = feed.getByRole("button", { name: "Скрывать в ленте: Дмитрий", exact: true });
  const lena = feed.getByRole("button", { name: "Скрывать в ленте: Елена", exact: true });
  const dimaWorkout = feed.getByRole("heading", { name: "Спина и бицепс" });
  const lenaWorkout = feed.getByRole("heading", { name: "Ноги и корпус" });

  const filters = feed.getByRole("group", { name: "Фильтр по другу" });
  await filters.getByRole("button", { name: "Дмитрий", exact: true }).click();
  await expect(lenaWorkout).toHaveCount(0);
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(feed.getByText(/на этом устройстве, до выхода из аккаунта/)).toBeVisible();
  await expect(dima).toHaveAttribute("aria-pressed", "false");
  await dima.focus();
  await page.keyboard.press("Space");
  await expect(dima).toBeFocused();
  await expect(dima).toHaveAttribute("aria-pressed", "true");
  await expect(dimaWorkout).toHaveCount(0);
  await expect(lenaWorkout).toBeVisible(); // formerly selected Дмитрий falls back to all visible friends

  const card = page.locator(".friend-row-card").filter({ hasText: "Дмитрий" });
  await expect(card.getByText("На тренировке", { exact: true })).toBeVisible();
  await card.getByRole("button", { name: "Тренировки друга: Дмитрий" }).click();
  const history = page.getByRole("dialog", { name: "Тренировки · Дмитрий" });
  await expect(history.getByRole("heading", { name: "Спина и бицепс" })).toBeVisible();
  await history.getByRole("button", { name: "Закрыть окно" }).click();

  await page.reload();
  await showFriends();
  await expect(dimaWorkout).toHaveCount(0);
  await expect(lenaWorkout).toBeVisible();
  await settings.click();
  await expect(dima).toHaveAttribute("aria-pressed", "true");
  await lena.click();
  await expect(feed.getByText("Лента скрыта. Вернуть тренировки можно в настройках ленты.")).toBeVisible();
  await dima.click();
  await expect(dimaWorkout).toBeVisible();
  await expect(lenaWorkout).toHaveCount(0);
  await lena.click();
  await expect(filters.getByRole("button", { name: "Все", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(lenaWorkout).toBeVisible();
  await noOverflow(page);
  expect(socialWrites).toEqual([]);
  f.clean();
});

test("friend feed preferences follow the viewer account rather than a shared browser", async ({ page, context }) => {
  const one = await fixture(page, { accountId: "first" });
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  await page.locator(".friends-feed-settings > summary").click();
  await page.getByRole("button", { name: "Скрывать в ленте: Дмитрий", exact: true }).click();
  const key = "tyaga-muted-friend-feed:first:first";
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBe('["dima"]');

  const other = await context.newPage();
  const two = await fixture(other, { accountId: "second" });
  await other.goto("/");
  await nav(other).getByRole("button", { name: "Друзья", exact: true }).click();
  const feed = other.getByRole("region", { name: "Тренировки друзей", exact: true });
  await expect(feed.getByRole("heading", { name: "Спина и бицепс" })).toBeVisible();
  expect(await other.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
  one.clean();
  two.clean();
});

test("the finish control discloses the cloud Friends audience before saving", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await round01Fixture(page);
  await startWith(page, "Жим штанги лёжа");
  await mark(page, 1);
  const finish = page.getByRole("button", { name: "Завершить тренировку", exact: true });
  await expect(finish).toHaveAccessibleDescription(/Подтверждённые друзья.*название, дата и результаты/);
  const disclosure = page.locator(".workout-visibility > summary");
  await disclosure.focus();
  await page.keyboard.press("Enter");
  const rules = page.locator(".workout-visibility");
  await expect(rules).toHaveAttribute("open", "");
  await expect(rules).toContainText("Другим людям запись недоступна");
  await expect(rules).toContainText("название тренировки, дата, длительность, число рабочих подходов, тоннаж и число респектов");
  await expect(rules).toContainText("вес или помощь, повторы или время, RIR");
  await expect(rules).toContainText("Заметки тренировки и вес тела.");
  expect(f.savedBodies).toHaveLength(0);
  await finish.click();
  await expect.poll(() => f.savedBodies.length).toBe(1);
});

test("starting and finishing a workout publishes and clears status without leaking the draft title", async ({ page }) => {
  const fixture = await round01Fixture(page);
  const writes: unknown[] = [];
  let releaseStart: () => void = () => {};
  const firstWrite = new Promise<void>((resolve) => { releaseStart = resolve; });
  await page.route("**/api/friends/status", async (route) => {
    writes.push(route.request().postDataJSON());
    if (writes.length === 1) await firstWrite;
    await route.fulfill({ json: { ok: true } });
  });

  try {
    await startWith(page, "Жим штанги лёжа");
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({ inGym: true, source: "workout" });
    await page.getByLabel("Название тренировки", { exact: true }).fill("Личный заголовок черновика");
    await mark(page, 1);
    await page.getByRole("button", { name: "Завершить тренировку", exact: true }).click();
    await expect(page.getByRole("heading", { name: "История тренировок", exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    releaseStart();
    await expect.poll(() => writes.at(-1)).toEqual({ inGym: false, source: "workout", focus: "" });
    expect(writes).toHaveLength(2);
    expect(JSON.stringify(writes)).not.toContain("Личный заголовок");
    expect(fixture.savedBodies).toHaveLength(1);
  } finally {
    releaseStart();
  }
});

test("профиль напарника: история браузера, респект, перезагрузка и закрытая ссылка", async ({ page }) => {
  const f = await fixture(page);
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/");
  await nav(page).getByRole("button", { name: "Друзья", exact: true }).click();
  const dima = page.getByRole("heading", { name: "Дмитрий", exact: true });
  await dima.getByRole("button").click();
  await expect(page).toHaveURL(/\/p\/dima$/);
  await expect(page.getByRole("heading", { name: "Лента тренировок" })).toBeVisible();
  await expect(page.getByText("Атлетика на Лесной · Спина и бицепс", { exact: true })).toBeVisible();
  await expect(page.locator(".ath-page")).not.toContainText(/@|Вес тела|Код приглашения|Сохранить профиль/);
  await expect(page.getByRole("button", { name: "Редактировать", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ритм тренировок" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const respect = page.getByRole("button", { name: /Респект/ });
  await respect.click();
  await expect(respect).toHaveText("Респект · 3");
  await page.goBack();
  await expect(dima.getByRole("button")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/\/p\/dima$/);
  await expect(respect).toHaveAttribute("aria-pressed", "true");
  // Напарник пропал из сети: сервер ещё хранит фокус, но статус уже истёк.
  f.data.friends[0].activeUntil = Date.now() - 1;
  await page.reload();
  await expect(page.getByText("Атлетика на Лесной", { exact: true })).toBeVisible();
  await expect(respect).toHaveText("Респект · 3");
  await respect.click();
  await expect(respect).toHaveText("Респект · 2");
  await page.goto("/p/not-a-friend");
  await expect(page.getByRole("heading", { name: "Профиль недоступен" })).toBeVisible();
  await expect(page.locator(".ath-page")).not.toContainText(/Дмитрий|Спина и бицепс|Лента тренировок/);
  f.clean();
});

test("мой профиль: личный ритм, переход к выбранной неделе и возврат к полной ленте", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-03-19T13:00:00Z"));
  const names = [
    ["2026-03-18", "Ноги и корпус"],
    ["2026-03-16", "Верх тела"],
    ["2026-03-11", "Тяга и спина"],
    ["2026-03-11", "Вечерний жим"],
    ["2026-02-20", "Плечи"],
    ["2026-02-09", "Контрольный жим"],
    ["2026-02-03", "База"],
    ["2026-01-21", "Техника"],
    ["2025-11-18", "Старая запись"],
  ];
  const workouts = names.map(([date, name]) => {
    const workout = makeWorkout(["bench"], [], "UTC");
    Object.assign(workout, { date, name, createdAt: date + "T12:00:00Z", duration: 46 });
    workout.exercises[0].sets[0] = { ...workout.exercises[0].sets[0], done: true, weight: 65, reps: 8 };
    return workout;
  });
  const f = await fixture(page, { workouts });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Мой профиль", exact: true }).click();
  const rhythm = page.getByRole("region", { name: "Ритм тренировок" });
  await expect(rhythm).toBeVisible();
  await expect(rhythm.getByText("Активных недель: 6 из 12", { exact: true })).toBeVisible();
  const next = rhythm.getByRole("button", { name: "Следующая неделя" });
  await expect(next).toBeDisabled();
  await expect(rhythm.getByText("2 тренировки · эта неделя", { exact: true })).toBeVisible();
  if (process.env.KEEP_PROFILE_SHOT) {
    await page.screenshot({ path: process.env.KEEP_PROFILE_SHOT, fullPage: false, animations: "disabled" });
  }
  const previous = rhythm.getByRole("button", { name: "Предыдущая неделя" });
  await previous.focus();
  await previous.press("Enter");
  await expect(next).toBeEnabled();
  await expect(rhythm.getByText("2 тренировки", { exact: true })).toBeVisible();
  await expect(rhythm.getByText("11 мар.", { exact: true })).toBeVisible();
  await rhythm.getByRole("button", { name: "Показать в ленте" }).press("Enter");
  const heading = page.getByRole("heading", { name: "Лента тренировок" });
  await expect(heading).toBeFocused();
  await expect(page.getByRole("button", { name: /Тяга и спина/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Ноги и корпус/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Все тренировки", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: /Ноги и корпус/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Мой профиль" }).getByLabel("Имя", { exact: true })).toBeVisible();
  f.clean();
});

test("мой профиль без тренировок не подставляет активность", async ({ page }) => {
  const f = await fixture(page, { empty: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Мой профиль", exact: true }).click();
  const rhythm = page.getByRole("region", { name: "Ритм тренировок" });
  await expect(rhythm.getByText("Активных недель: 0 из 12", { exact: true })).toBeVisible();
  await expect(rhythm.getByText(/Пока за этот период записей нет/)).toBeVisible();
  await expect(rhythm.getByRole("button")).toHaveCount(0);
  f.clean();
});
