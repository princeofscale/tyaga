import { expect, test } from "@playwright/test";
import { NOW, round01Fixture, startWith } from "./fixtures/round01";
import type { Draft } from "../../src/lib/draft";
import type { LockScreenCompletion, LockScreenPlan } from "../../src/domain/LockScreenWorkout";

// The native receiver has separate Android tests; exercise the real app's bridge contract through a cold WebView restore.
for (const extend of [false, true]) test(`Android: два подхода с заблокированного экрана и восстановление ${extend ? "продлённого отдыха" : "отдыха от нажатия"}`, async ({ page }) => {
  const draftKey = "tyaga-draft-account:round01-user";
  await page.addInitScript(() => {
    const promises = ["getState", "enable", "disable", "sync", "acknowledge", "removeListener", "getLockSetEvents", "syncLockSets", "clearLockSets", "acknowledgeLockSets"];
    Object.assign(window, { CapacitorCustomPlatform: { name: "android" }, Capacitor: {
      PluginHeaders: [{ name: "RestTimer", methods: [...promises.map(name => ({ name, rtype: "promise" })), { name: "addListener", rtype: "callback" }] }],
      nativeCallback: () => "listener",
      nativePromise: async (_plugin: string, method: string, args: Record<string, unknown> = {}) => {
        const events: LockScreenCompletion[] = JSON.parse(localStorage.getItem("fixture-inbox") ?? "[]");
        if (method === "getState") return { supported: true, lockSetsSupported: true, enabled: true, permission: true, exact: true, channel: "android", action: JSON.parse(localStorage.getItem("fixture-action") ?? "null") };
        if (method === "acknowledge") localStorage.removeItem("fixture-action");
        if (method === "getLockSetEvents") return { events };
        if (method === "syncLockSets") {
          if (events.length) return { blocked: true };
          localStorage.setItem("fixture-plan", JSON.stringify(args));
          return { blocked: false };
        }
        if (method === "clearLockSets") localStorage.removeItem("fixture-plan");
        if (method === "acknowledgeLockSets") {
          // Commit must already be on disk at the instant JS acknowledges reception.
          const draft: Draft = JSON.parse(localStorage.getItem("tyaga-draft-account:round01-user")!);
          const ids = args.ids as string[];
          const accepted = events.filter(e => ids.includes(e.id));
          localStorage.setItem("fixture-ack-durable", String(accepted.every(e => draft.workout.exercises.some(ex => ex.sets.some(s => s.id === e.step.setId && s.done)))));
          localStorage.setItem("fixture-inbox", JSON.stringify(events.filter(e => !ids.includes(e.id))));
        }
      },
    } });
  });
  const fixture = await round01Fixture(page);
  const bench = "Жим штанги лёжа";
  await startWith(page, bench);
  for (const [field, value] of [["вес", "62.5"], ["повторы", "8"]]) await page.getByLabel(`${bench}, подход 1, ${field}`, { exact: true }).fill(value);
  expect(await page.evaluate(() => localStorage.getItem("fixture-plan"))).toBeNull();
  await page.getByRole("button", { name: "Параметры тренировки", exact: true }).click();
  await page.getByRole("menuitem", { name: /Уведомления отдыха/ }).click();
  await page.getByRole("checkbox", { name: "Подходы на экране блокировки" }).check();
  const readPlan = () => page.evaluate((): LockScreenPlan | null => JSON.parse(localStorage.getItem("fixture-plan") ?? "null"));
  await expect.poll(async () => (await readPlan())?.steps.length ?? 0).toBeGreaterThanOrEqual(2);
  const plan = (await readPlan())!;
  expect(plan.steps[0].detail).toContain("62,5");
  // Model two delivered Android taps without waking JS, followed by ordinary WebView process death.
  const events = plan.steps.slice(0, 2).map((step, i) => ({ accountId: plan.accountId, workoutId: plan.workoutId, startedAt: plan.startedAt,
    id: `tap-${i}`, completedAt: NOW.getTime() + (i + 1) * 60_000, step }));
  await page.evaluate(receipts => localStorage.setItem("fixture-inbox", JSON.stringify(receipts)), events);
  const previousUntil = events[1].completedAt + events[1].step.restSeconds * 1000;
  if (extend) await page.evaluate(action => localStorage.setItem("fixture-action", JSON.stringify(action)), {
    type: "extend", id: "extend-one", accountId: plan.accountId, workoutId: plan.workoutId, previousUntil, until: previousUntil + 30_000,
  });
  await page.clock.setFixedTime(new Date(extend ? previousUntil + 5_000 : NOW.getTime() + 135_000));
  await page.reload();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fixture-ack-durable"))).toBe("true");
  if (extend) await expect.poll(() => page.evaluate(() => localStorage.getItem("fixture-action"))).toBeNull();
  const stored: Draft = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), draftKey);
  expect(stored.workout.exercises[0].sets.filter(s => s.done).map(s => s.id)).toEqual(events.map(e => e.step.setId));
  expect(stored.restUntil).toBe(previousUntil + (extend ? 30_000 : 0));
  expect(stored.restRecommendation).toEqual({ seconds: 120, label: "Многосуставное · 2:00", reason: events[1].step.restReason });
  expect(stored.activity?.at).toBe(events[1].completedAt);
  expect(fixture.savedBodies).toHaveLength(0);
});
