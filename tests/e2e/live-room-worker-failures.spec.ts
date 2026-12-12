import { test, expect } from "@playwright/test";
import { round01Fixture, startWith } from "./fixtures/round01";
import { BENCH, lift, liveWithMyState, roomReads, round09Mobile } from "./fixtures/round09";

test.use(round09Mobile);

test("R09-QA-04: молчащий воркер (запросы висят) — «Нет связи» ≤ 15 с; без комнаты строки нет", async ({ page }) => {
  test.setTimeout(150_000);
  await round01Fixture(page);
  const net: { left: number; down: boolean; hang: boolean } = { left: 0, down: false, hang: false };
  const live = await liveWithMyState(page, net);
  const reads = roomReads(page);
  await page.reload();
  await startWith(page, BENCH);
  await lift(page, 1, "60", "8");
  await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
  await expect.poll(reads, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  net.hang = true;
  const off = Date.now();
  await expect(page.locator(".room-badge-lost")).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - off, "при молчащем воркере строка позже 15 с").toBeLessThanOrEqual(15_500);
});

// QA-R09-12: отправка состояния не доходит, а опрос комнаты проходит
for (const mode of ["putHang", "put503"] as const) {
  test(`R09-QA-12: ${mode === "putHang" ? "PUT состояния молчит" : "PUT состояния отвечает 503"} при живом опросе — «Нет связи» ≤ 15 с, после возврата PUT строка исчезает`, async ({ page }) => {
    test.setTimeout(150_000);
    await round01Fixture(page);
    const net: { left: number; putHang: boolean; put503: boolean } = { left: 0, putHang: false, put503: false };
    const live = await liveWithMyState(page, net);
    const reads = roomReads(page);
    await page.reload();
    await startWith(page, BENCH);
    await lift(page, 1, "60", "8");
    await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(1);
    await expect.poll(reads, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.locator(".room-badge-lost")).toHaveCount(0);
    net[mode] = true;
    const before = reads();
    const tap = Date.now();
    await lift(page, 2, "60", "8");
    await expect(page.locator(".room-badge-lost")).toBeVisible({ timeout: 20_000 });
    expect(Date.now() - tap, "при отказе записи строка позже 15 с").toBeLessThanOrEqual(15_500);
    expect(reads(), "опрос комнаты всё это время проходил").toBeGreaterThan(before);
    // Подход напарника может появиться только после очередного удачного чтения.
    // Оно не должно погасить предупреждение, пока запись недоступна.
    const partner = live.room!.members.find((member) => !member.isMe)!;
    partner.state = { ...partner.state!, setsDone: 3 };
    await expect(page.getByRole("region", { name: "Напарники в комнате" }))
      .toContainText("Жим штанги лёжа · 3/4", { timeout: 10_000 });
    await expect(page.locator(".room-badge-lost")).toBeVisible();
    // запись вернулась: отправка проходит, строка исчезает, у напарника свежее состояние
    net[mode] = false;
    await expect(page.locator(".room-badge-lost")).toHaveCount(0, { timeout: 12_000 });
    await expect.poll(() => live.pushed.at(-1)?.setsDone).toBe(2);
  });
}
