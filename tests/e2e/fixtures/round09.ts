import type { Page } from "@playwright/test";
import { liveMock, mockLive, roomWithPartner, type LiveMock } from "./live";

export const round09Mobile = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "ru-RU", timezoneId: "Europe/Saratov" };

export const BENCH = "Жим штанги лёжа";
export const SIZES = [{ width: 390, height: 844 }, { width: 360, height: 800 }];
export const SIZES3 = [...SIZES, { width: 320, height: 640 }];
export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Подход: вес, повторы, ✓. */
export async function lift(page: Page, n: number, kg: string, reps: string) {
  await page.getByLabel(`${BENCH}, подход ${n}, вес`, { exact: true }).fill(kg);
  await page.getByLabel(`${BENCH}, подход ${n}, повторы`, { exact: true }).fill(reps);
  await page.getByRole("button", { name: `Отметить выполненным: ${BENCH}, подход ${n}`, exact: true }).click();
}

/** Как воркер: «мой» участник в комнате получает то, что приложение выложило. `fail.left` — сколько отправок оборвать. */
export async function liveWithMyState(page: Page, fail: { left: number; down?: boolean; hang?: boolean; putHang?: boolean; put503?: boolean } = { left: 0 }, shared?: LiveMock): Promise<LiveMock> {
  const live = shared ?? (await mockLive(page, liveMock(roomWithPartner())));
  if (shared) await mockLive(page, shared);
  await page.route("**/api/friends/live/state", (route) => {
    if (fail.left > 0) {
      fail.left--;
      return route.abort("failed");
    }
    // Частичный отказ: чтение комнаты работает, запись состояния — нет.
    if (fail.putHang) return new Promise<void>(() => {});
    if (fail.put503) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
    const state = route.request().postDataJSON();
    live.pushed.push(state);
    live.room!.members.find((m) => m.isMe)!.state = state;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ room: live.room }) });
  });
  // «Без сети»: подставные ответы браузер выдаёт и при setOffline, поэтому обрыв связи с комнатой — здесь.
  await page.route("**/api/friends/live**", (route) => (fail.hang ? new Promise<void>(() => {}) : fail.down ? route.abort("internetdisconnected") : route.fallback()));
  return live;
}

export const LOST = "Нет связи — напарник видит старое";

/** Считаем успешные ответы, а не попытки опроса или секунды ожидания. */
export function roomReads(page: Page) {
  let count = 0;
  page.on("response", (response) => {
    if (!response.ok() || response.request().method() !== "GET" || new URL(response.url()).pathname !== "/api/friends/live") return;
    void response.json().then(({ room }) => { if (room) count++; }).catch(() => undefined);
  });
  return () => count;
}
