import { expect, type BrowserContext, type Page } from "@playwright/test";
import type { Draft } from "../../../src/lib/draft";
import { round01Fixture } from "./round01";
import { BENCH } from "./round11";

export const DRAFT_KEY = "tyaga-draft-account:round01-user";
export const readStorage = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
export const draftKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("tyaga-draft-account:")));
export const storedDraft = async (page: Page): Promise<Draft | null> => JSON.parse((await readStorage(page, DRAFT_KEY)) ?? "null");
export async function openSecondTab(context: BrowserContext, size = { width: 390, height: 844 }) {
  const tab = await context.newPage();
  await tab.setViewportSize(size);
  await round01Fixture(tab);
  return tab;
}
export async function set(page: Page, n: number, kg: string, reps: string, done = true) {
  await page.getByLabel(`${BENCH}, подход ${n}, вес`, { exact: true }).fill(kg);
  await page.getByLabel(`${BENCH}, подход ${n}, повторы`, { exact: true }).fill(reps);
  if (done) await page.getByRole("button", { name: `Отметить выполненным: ${BENCH}, подход ${n}`, exact: true }).click();
}
export const follower = (page: Page) => page.getByText("Эта тренировка открыта в другом окне — здесь только просмотр.", { exact: true });
export const takeover = (page: Page) => page.getByRole("button", { name: "Продолжить здесь", exact: true });
export const resume = (page: Page) => page.getByRole("button", { name: /Продолжить тренировку/ }).first().click();
export const editor = (page: Page) => page.locator(".workout-edit-frame");
export const ownerRow = (page: Page) => page.getByText("Это окно основное — изменения сохраняются", { exact: true });
export async function handoff(page: Page) {
  await takeover(page).click();
  await expect(ownerRow(page)).toBeVisible();
  await expect(editor(page)).not.toHaveAttribute("inert");
}

export const SET_DONE = (n: number) => `Отметить выполненным: ${BENCH}, подход ${n}`;
