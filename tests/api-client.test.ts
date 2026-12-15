import test from "node:test";
import assert from "node:assert/strict";
import { ApiClient, ApiError } from "../src/services/ApiClient";
import { withRequestDeadline } from "../src/lib/requestDeadline";

const waitForAbort = (signal: AbortSignal) => new Promise<never>((_, reject) => {
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
});

test("request deadline cancels a hanging transport and stops after it returns", async () => {
  await assert.rejects(withRequestDeadline(5, waitForAbort), { name: "TimeoutError" });
  const caller = new AbortController();
  const completed = await withRequestDeadline(5, async (signal) => signal, caller.signal);
  caller.abort();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(completed.aborted, false, "finished request keeps neither the timer nor the caller's listener");
});

test("ApiClient forwards caller cancellation and does not send an already-cancelled request", async () => {
  let requests = 0;
  const client = new ApiClient(async (_, init) => { requests++; return waitForAbort(init!.signal!); });
  const caller = new AbortController();
  const reply = client.request("/api/data", "GET", undefined, caller.signal);
  caller.abort();
  await assert.rejects(reply, { name: "AbortError" });
  await assert.rejects(client.request("/api/data", "GET", undefined, caller.signal), { name: "AbortError" });
  assert.equal(requests, 1);
});

test("a cloud 401 does not expire Android's local journal session; web 401 still expires it", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const events = new EventTarget();
  let expired = 0;
  events.addEventListener("tyaga:auth-expired", () => expired++);
  Object.defineProperty(globalThis, "window", { value: events, configurable: true });
  const transport: typeof fetch = async () => new Response(JSON.stringify({ error: "Вход истёк" }), { status: 401 });
  try {
    await assert.rejects(new ApiClient(transport, false).request("/api/friends"), ApiError);
    assert.equal(expired, 0);
    await assert.rejects(new ApiClient(transport).request("/api/friends"), ApiError);
    assert.equal(expired, 1);
    await assert.rejects(new ApiClient(transport).request("/api/auth/login", "POST", {}), ApiError);
    assert.equal(expired, 1);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
