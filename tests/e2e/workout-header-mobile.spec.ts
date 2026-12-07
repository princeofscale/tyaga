import { expect, test } from "@playwright/test";
import { mark, round01Fixture, startWith } from "./fixtures/round01";

const SCRATCH_DIR =
  "/Users/princeofscale/.dsh/agy-accounts/acc_1795369994214_u5pid/.gemini/antigravity-cli/brain/a7b7fa4c-7ff1-442b-a64b-76f97466748d/scratch";

for (const [width, height] of [
  [390, 844],
  [320, 640],
] as const) {
  test.describe(`Mobile workout header ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: true, hasTouch: true });

    test("keeps headline, command strip, finish CTA, clock and menu unclipped before and after scroll", async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== "chromium", "Mobile viewport layout check runs in Chromium");

      await round01Fixture(page);
      await startWith(page, "Жим штанги лёжа", "Тяга верхнего блока", "Приседания со штангой");
      await mark(page, 1, "Жим штанги лёжа", "60", "8");
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const initial = await page.evaluate(() => {
        const headline = document.querySelector<HTMLElement>(".workout-headline");
        const strip = document.querySelector<HTMLElement>(".workout-command-strip");
        const finish = document.querySelector<HTMLElement>(".finish-button");
        const clock = document.querySelector<HTMLElement>(".live-clock-badge");
        const clippedButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".workout-bar button"))
          .filter((b) => b.scrollWidth > b.clientWidth)
          .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "");

        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          scrollHeight: document.documentElement.scrollHeight,
          headlineWidth: headline?.getBoundingClientRect().width ?? 0,
          stripWidth: strip?.getBoundingClientRect().width ?? 0,
          finishBox: finish?.getBoundingClientRect().toJSON() ?? null,
          clockBox: clock?.getBoundingClientRect().toJSON() ?? null,
          clippedButtons,
        };
      });

      expect(initial.headlineWidth).toBeGreaterThan(width * 0.7);
      expect(initial.stripWidth).toBeGreaterThan(width * 0.7);
      expect(initial.scrollWidth).toBeLessThanOrEqual(initial.clientWidth + 1);
      expect(initial.clippedButtons).toEqual([]);
      expect(initial.finishBox).not.toBeNull();
      expect(initial.clockBox).not.toBeNull();
      expect(initial.finishBox.left).toBeGreaterThanOrEqual(0);
      expect(initial.finishBox.right).toBeLessThanOrEqual(width + 1);
      expect(initial.finishBox.top).toBeGreaterThanOrEqual(0);
      expect(initial.finishBox.bottom).toBeLessThanOrEqual(height);
      expect(initial.clockBox.left).toBeGreaterThanOrEqual(0);
      expect(initial.clockBox.right).toBeLessThanOrEqual(width + 1);

      if (width === 390) {
        await page.screenshot({ path: `${SCRATCH_DIR}/workout-header-390.png` });
      }

      // Open parameters menu and verify it never overflows left or right edge
      await page.getByRole("button", { name: "Параметры тренировки", exact: true }).click();
      const menu = page.locator(".workout-more-menu");
      await expect(menu).toBeVisible();
      const menuBox = await menu.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.x).toBeGreaterThanOrEqual(0);
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(width + 1);
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();

      // Scroll down and verify pinned finish button & live clock remain visible at top
      await page.evaluate(() => {
        const targetY = Math.min(700, Math.max(350, document.documentElement.scrollHeight - window.innerHeight));
        window.scrollTo(0, targetY);
        return new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      });

      const scrolled = await page.evaluate(() => {
        const finish = document.querySelector<HTMLElement>(".finish-button");
        const clock = document.querySelector<HTMLElement>(".live-clock-badge");
        return {
          scrollY: window.scrollY,
          finishBox: finish?.getBoundingClientRect().toJSON() ?? null,
          clockBox: clock?.getBoundingClientRect().toJSON() ?? null,
        };
      });

      expect(scrolled.scrollY).toBeGreaterThan(200);
      expect(scrolled.finishBox.top).toBeGreaterThanOrEqual(-2);
      expect(scrolled.finishBox.bottom).toBeLessThanOrEqual(90);
      expect(scrolled.finishBox.right).toBeLessThanOrEqual(width + 1);
      expect(scrolled.clockBox.top).toBeGreaterThanOrEqual(-2);
      expect(scrolled.clockBox.bottom).toBeLessThanOrEqual(90);
      expect(scrolled.clockBox.right).toBeLessThanOrEqual(width + 1);

      if (width === 390) {
        await page.screenshot({ path: `${SCRATCH_DIR}/workout-header-390-scrolled.png` });
      }
    });
  });
}
