import { test as base, expect, type Page } from "@playwright/test";
import path from "node:path";

export const test = base.extend({
  page: async ({ page }, runTest) => {
    const dir = path.resolve(process.env.TYAGA_TEST_APK ? "dist/device" : "dist/device-tests");
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://localhost") return route.abort("internetdisconnected");
      const requested = url.pathname === "/" || url.pathname.startsWith("/p/") ? "/index.html" : url.pathname;
      const file = path.resolve(dir, `.${decodeURIComponent(requested)}`);
      if (!file.startsWith(dir + path.sep)) return route.abort();
      return route.fulfill({ path: file, ...(file.endsWith(".wasm") ? { contentType: "application/wasm" } : {}) });
    });
    await runTest(page);
  },
});
export { expect };

export async function beginSession(page: Page) {
  await page.goto("/");
  const tap = (name: string) => page.getByRole("button", { name, exact: true }).first().tap();
  await tap("Начать тренировку");
  await tap("Добавить Жим штанги лёжа");
  await tap("Готово");
  const field = (kind: string) => page.getByLabel(`Жим штанги лёжа, подход 1, ${kind}`, { exact: true });
  await field("вес").fill("60");
  await field("повторы").fill("10");
  await field("повторы").blur();
  await tap("Отметить выполненным: Жим штанги лёжа, подход 1");
  await expect(page.getByLabel("Жим штанги лёжа, подход 2, вес", { exact: true })).toBeVisible();
}
