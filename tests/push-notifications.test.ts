import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  base64UrlDecode,
  base64UrlEncode,
  generateVapidKeys,
  sendWebPushMessage,
  pushEndpoint,
  encryptWebPushPayload,
} from "../server/WebPushCrypto";
import { REST_TIMER_TTL_MS, RestTimerCoordinator } from "../server/RestTimerCoordinator";
import { buildServiceWorkerSource } from "../scripts/serviceWorkerPlugin";
import ToolsHub from "../src/components/ToolsHub";
import RestNotificationSettings from "../src/components/RestNotificationSettings";
import { setup } from "./fixtures/api";
import { LocalD1 } from "../src/device/LocalD1";
import { WebPushService } from "../server/WebPushService";

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBuf(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

async function decryptAes128Gcm(
  body: Uint8Array,
  uaPrivateKey: CryptoKey,
  uaPublicRaw: Uint8Array,
  authSecret: Uint8Array,
): Promise<string> {
  const salt = body.slice(0, 16);
  const idLen = body[20];
  const asPublicRaw = body.slice(21, 21 + idLen);
  const ciphertext = body.slice(21 + idLen);

  const asPublicKey = await crypto.subtle.importKey(
    "raw",
    toBuf(asPublicRaw),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asPublicKey }, uaPrivateKey, 256),
  );
  const keyInfo = new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPublicRaw, ...asPublicRaw]);
  const sharedKey = await crypto.subtle.importKey("raw", toBuf(shared), "HKDF", false, ["deriveBits"]);
  const ikm = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: toBuf(authSecret), info: toBuf(keyInfo) },
      sharedKey,
      256,
    ),
  );
  const ikmKey = await crypto.subtle.importKey("raw", toBuf(ikm), "HKDF", false, ["deriveBits"]);
  const cek = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: toBuf(salt), info: toBuf(enc.encode("Content-Encoding: aes128gcm\0")) },
      ikmKey,
      128,
    ),
  );
  const nonce = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: toBuf(salt), info: toBuf(enc.encode("Content-Encoding: nonce\0")) },
      ikmKey,
      96,
    ),
  );
  const aesKey = await crypto.subtle.importKey("raw", toBuf(cek), "AES-GCM", false, ["decrypt"]);
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBuf(nonce) }, aesKey, toBuf(ciphertext)),
  );
  assert.equal(decrypted[decrypted.length - 1], 0x02);
  return dec.decode(decrypted.slice(0, -1));
}

test("WebPushCrypto encrypts RFC 8291 aes128gcm payload and signs verifiable ES256 VAPID JWT", async () => {
  const vapid = await generateVapidKeys();
  const uaKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));

  let capturedHeaders: Record<string, string> = {};
  let capturedBody = new Uint8Array();
  const res = await sendWebPushMessage({
    subscription: {
      endpoint: "https://fcm.googleapis.com/fcm/send/test-sub-1",
      keys: {
        p256dh: base64UrlEncode(uaPublicRaw),
        auth: base64UrlEncode(authSecret),
      },
    },
    payload: { kind: "rest-done", exerciseName: "Жим лёжа", until: 1799999999000 },
    publicKey: vapid.publicKey,
    privateJwk: vapid.privateJwk,
    topic: "tyaga-rest",
    fetcher: async (_url, init) => {
      assert.equal(init?.redirect, "manual");
      const h = new Headers(init?.headers);
      capturedHeaders = Object.fromEntries(h.entries());
      capturedBody = new Uint8Array(await new Response(init?.body).arrayBuffer());
      return new Response(null, { status: 201 });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(capturedHeaders["content-encoding"], "aes128gcm");
  assert.equal(capturedHeaders["urgency"], "high");
  assert.equal(capturedHeaders["topic"], "tyaga-rest");
  assert.equal(new DataView(capturedBody.buffer).getUint32(16), 4096);
  assert.equal(capturedBody[20], 65);

  const match = capturedHeaders["authorization"].match(/^vapid t=([^,]+),\s*k=(.+)$/);
  assert.ok(match, "Authorization must follow VAPID scheme");
  assert.equal(match[2], vapid.publicKey);
  const [hPart, pPart, sPart] = match[1].split(".");
  const payloadJson = JSON.parse(dec.decode(base64UrlDecode(pPart))) as { aud: string; sub: string; exp: number };
  const nowSec = Math.floor(Date.now() / 1000);
  assert.ok(payloadJson.exp > nowSec && payloadJson.exp < nowSec + 86400);
  assert.equal(payloadJson.aud, "https://fcm.googleapis.com");
  assert.equal(payloadJson.sub, "mailto:notifications@tyaga.app");

  const verifyKey = await crypto.subtle.importKey(
    "raw",
    toBuf(base64UrlDecode(vapid.publicKey)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const validSig = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    verifyKey,
    toBuf(base64UrlDecode(sPart)),
    toBuf(enc.encode(`${hPart}.${pPart}`)),
  );
  assert.equal(validSig, true);

  const decrypted = await decryptAes128Gcm(capturedBody, uaKeys.privateKey, uaPublicRaw, authSecret);
  assert.deepEqual(JSON.parse(decrypted), {
    kind: "rest-done",
    exerciseName: "Жим лёжа",
    until: 1799999999000,
  });
});

test("push subscriptions allow only secure browser push providers and bound payload size", async () => {
  for (const host of ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "wns2.notify.windows.com"]) {
    assert.ok(pushEndpoint(`https://${host}/token`));
  }
  for (const endpoint of ["http://fcm.googleapis.com/test", "https://example.test/test", "https://fcm.googleapis.com.example.test/test", "https://fcm.googleapis.com:444/test", "https://a@fcm.googleapis.com/test", "https://fcm.googleapis.com/test#fragment"]) {
    assert.equal(pushEndpoint(endpoint), null);
  }
  await assert.rejects(encryptWebPushPayload(new Uint8Array(3994), "", ""), /слишком большой/);
});

test("no DO means no background capability or successful subscription", async () => {
  const { call, db } = await setup();
  try {
    assert.deepEqual((await call("a", "/api/push/vapid-key")).data, { publicKey: null, subscribed: false, serverPushSupported: false });
    assert.equal((await call("a", "/api/push/subscribe", "PUT", {})).status, 503);
  } finally { db.close(); }
});

test("a queued old alarm does not fire a new deadline early, and provider failures retry without duplicating completion", async (context) => {
  const { ids, db } = await setup();
  try {
    const epoch = Date.now();
    context.mock.timers.enable({ apis: ["Date"], now: epoch });
    const d1 = new LocalD1(db) as unknown as D1Database;
    const push = new WebPushService(d1);
    const ownerId = ids.get("a")!;
    const endpoint = "https://fcm.googleapis.com/fcm/send/only-one-device";
    const client = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const p256dh = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", client.publicKey)));
    const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
    await push.subscribe(ownerId, { endpoint, keys: { p256dh, auth } });
    const subscriptionId = (await push.subscriptionId(ownerId, endpoint))!;
    const timers = new Map<string, unknown>();
    let nextAlarm: number | null = null;
    const txn = {
      get: async (key: string) => timers.get(key),
      put: async (key: string, value: unknown) => { timers.set(key, value); },
      delete: async (key: string) => { timers.delete(key); },
      setAlarm: async (until: number) => { nextAlarm = until; },
      deleteAlarm: async () => { nextAlarm = null; },
    };
    const mock = { storage: { transaction: <T>(run: (storage: typeof txn) => Promise<T>) => run(txn) } };
    const coordinator = new RestTimerCoordinator(mock as unknown as DurableObjectState, { DB: d1 });
    const schedule = (until: number, previousUntil?: number) => coordinator.fetch(new Request("https://do.test/schedule", {
      method: "POST",
      body: JSON.stringify({ ownerId, subscriptionId, workoutId: "workout-1", until, previousUntil }),
    }));
    const oldUntil = epoch + 10_000;
    const until = oldUntil + 30_000;
    assert.equal((await schedule(oldUntil)).status, 204);
    assert.equal((await schedule(until)).status, 204);
    let sent = 0;
    let status = 503;
    context.mock.method(globalThis, "fetch", async () => { sent++; return new Response(null, { status }); });
    context.mock.timers.setTime(oldUntil);
    await coordinator.alarm();
    assert.equal(sent, 0);
    assert.equal(nextAlarm, until);
    context.mock.timers.setTime(until);
    await assert.rejects(coordinator.alarm(), /временно недоступен/);
    assert.equal(sent, 1);
    status = 201;
    await coordinator.alarm();
    await coordinator.alarm();
    assert.equal(sent, 2);
    assert.equal(nextAlarm, until + REST_TIMER_TTL_MS);

    const extended = until + 30_000;
    assert.equal((await schedule(extended, until)).status, 204);
    assert.equal((await schedule(extended + 1000, until)).status, 409);
    assert.equal(nextAlarm, extended);
    context.mock.timers.setTime(extended + REST_TIMER_TTL_MS);
    await coordinator.alarm();
    assert.equal(sent, 2, "too late to notify after the TTL window");
    assert.equal(timers.size, 0);
  } finally { db.close(); }
});

const origin = "https://tyaga.test";
const phoneEndpoint = "https://fcm.googleapis.com/fcm/send/phone";
const timer = { kind: "rest-done", accountId: "acc-1", workoutId: "w-1", until: 1_799_999_999_000, setId: "next-set", exerciseName: "Приседания со штангой" };

type Note = { title: string; tag: string; body?: string; actions?: { action: string; title: string }[]; data?: Record<string, unknown>; silent?: boolean; close: () => void };
type FixtureWindow = { id: string; visibilityState: string; focused: boolean; postMessage: (message: unknown) => void; focus: () => Promise<void> };

function serviceWorker() {
  const clock = { now: timer.until };
  const shown: Note[] = [];
  const notifications = new Set<Note>();
  const opened: string[] = [];
  const windows: FixtureWindow[] = [];
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const stored = new Map<string, Response>();
  let responseStatus = 200;
  let storageFull = false;
  let listeners = new Map<string, (event: unknown) => void>();
  const restart = () => {
    listeners = new Map();
    const sandbox = {
      URL, Request, Response, Headers, AbortController, setTimeout, clearTimeout,
      Date: { now: () => clock.now },
      fetch: async (url: string, init: RequestInit) => {
        requests.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return Response.json({ serverScheduled: responseStatus === 200 }, { status: responseStatus });
      },
      caches: {
        open: async () => ({
          put: async (key: string, response: Response) => { if (storageFull) throw new Error("quota"); stored.set(key, response); },
          match: async (key: string) => stored.get(key)?.clone(),
          delete: async (key: string) => stored.delete(key),
        }),
      },
      self: {
        location: { origin },
        clients: {
          matchAll: async () => windows,
          openWindow: async (url: string) => { opened.push(url); },
        },
        registration: {
          pushManager: { getSubscription: async () => ({ endpoint: phoneEndpoint }) },
          showNotification: async (title: string, options: { tag: string; data?: Record<string, unknown> }) => {
            const note: Note = { title, ...options, close: () => notifications.delete(note) };
            notifications.add(note);
            shown.push(note);
          },
          getNotifications: async ({ tag }: { tag?: string } = {}) => [...notifications].filter((note) => !tag || tag === note.tag),
        },
        addEventListener: (name: string, fn: (event: unknown) => void) => { listeners.set(name, fn); },
      },
    };
    new vm.Script(buildServiceWorkerSource("testver", ["/", "/index.html"])).runInNewContext(sandbox);
  };
  restart();
  const dispatch = async (type: string, fields: Record<string, unknown>) => {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({ ...fields, waitUntil: (work: Promise<unknown>) => pending.push(work) });
    await Promise.all(pending);
  };
  return {
    clock, shown, opened, windows, requests, restart, setStatus: (status: number) => { responseStatus = status; },
    storageFull: (full: boolean) => { storageFull = full; },
    rpc: async (data: Record<string, unknown>) => {
      let reply: { events?: { id: string; completedAt: number; step: { setId: string } }[]; blocked?: boolean; cardOpen?: { step?: { setId: string } }; error?: string } = {};
      await dispatch("message", { data, ports: [{ postMessage: (result: typeof reply) => { reply = result; } }] });
      return reply;
    },
    push: (data: unknown) => dispatch("push", { data: { json: () => data } }),
    post: (data: Record<string, unknown>, id?: string) => dispatch("message", { data, source: id ? { id } : undefined }),
    pending: async (accountId = timer.accountId) => {
      const answer: { action: Record<string, unknown> | null } = { action: null };
      await dispatch("message", { data: { type: "GET_REST_ACTION", accountId }, ports: [{ postMessage: ({ action }: typeof answer) => { answer.action = action; } }] });
      return answer.action;
    },
    click: (action: string, data?: Record<string, unknown>) => dispatch("notificationclick", {
      action, notification: { close: () => notifications.forEach((note) => note.close()), data },
    }),
  };
}

test("service worker wakes with no open app and deduplicates/suppresses cancelled, stale and signed-out notifications", async () => {
  const sw = serviceWorker();
  await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId, inWorkout: false });
  await sw.post({ type: "SCHEDULE_REST", serverScheduled: true, timer });
  sw.restart();
  await sw.push(timer);
  assert.equal(sw.shown[0]?.title, "Отдых завершён");
  sw.shown[0].close();
  sw.restart();
  await sw.push(timer);
  assert.equal(sw.shown.length, 1, "duplicate after worker restart and dismissal");

  const next = { ...timer, until: timer.until + 12_000 };
  await sw.post({ type: "SCHEDULE_REST", timer: next, serverScheduled: true });
  await sw.post({ type: "CANCEL_REST", ...next });
  sw.restart();
  sw.clock.now = next.until;
  await sw.push(next);
  await sw.push({ ...next, until: sw.clock.now - REST_TIMER_TTL_MS });
  await sw.push({ ...next, kind: "unknown" });
  assert.equal(sw.shown.length, 1, "stale and cancelled timers are suppressed");
  await sw.post({ type: "CLEAR_REST_SESSION", accountId: timer.accountId });
  sw.restart();
  await sw.push({ ...next, until: sw.clock.now });
  assert.equal(sw.shown.length, 1, "an already queued push cannot re-alert a signed-out browser");
});

test("a matching visible workout shows the mandatory push quietly; a hidden workout gets the normal OS alert", async () => {
  const sw = serviceWorker();
  sw.windows.push({ id: "client-a", visibilityState: "hidden", focused: false, postMessage: () => {}, focus: async () => {} });
  await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId, inWorkout: true }, "client-a");
  await sw.push(timer);
  assert.equal(sw.shown.length, 1, "a workout tab switching to another app is hidden, not foreground");
  assert.equal(sw.shown[0].silent, undefined);
  sw.windows[0].visibilityState = "visible";
  sw.clock.now += 20_000;
  await sw.push({ ...timer, until: sw.clock.now });
  assert.equal(sw.shown.length, 2);
  assert.equal(sw.shown[1].silent, true, "Safari needs a visible system card, but it does not need another sound");
});

test("open works after restart and +30 uses the browser endpoint and commits only on server acknowledgement", async () => {
  const sw = serviceWorker();
  await sw.push(timer);
  const info = sw.shown[0].data!;
  await sw.click("open", { ...info, url: "https://off-origin.invalid/" });
  assert.deepEqual(sw.opened, ["/"]);
  sw.restart();
  const pending = await sw.pending();
  assert.equal(pending?.type, "open");
  assert.equal(pending?.setId, "next-set");
  assert.equal(await sw.pending("different-account"), null);
  await sw.post({ type: "ACK_REST_ACTION", id: pending?.id });
  assert.equal(await sw.pending(), null);

  sw.setStatus(401);
  await sw.click("extend", info);
  assert.equal(sw.shown.at(-1)?.title, "Не удалось продлить отдых");
  assert.equal(await sw.pending(), null);
  const attempt = sw.requests[0];
  assert.equal(attempt.url, origin + "/api/push/rest-timer");
  assert.equal(attempt.body.endpoint, phoneEndpoint);
  assert.equal(attempt.body.previousUntil, timer.until);
  assert.equal(attempt.body.accountId, timer.accountId);
  assert.equal(attempt.body.until, timer.until + 30_000);

  sw.setStatus(200);
  await sw.click("extend", info);
  assert.equal((await sw.pending())?.until, timer.until + 30_000);
  await sw.click("extend", info);
  assert.equal(sw.requests.length, 2, "the old notification cannot extend the updated timer again");
  sw.clock.now += 30_000;
  sw.restart();
  await sw.push({ ...timer, until: sw.clock.now });
  assert.equal(sw.shown.at(-1)?.title, "Отдых завершён");
});

const lockScope = { accountId: timer.accountId, workoutId: timer.workoutId, startedAt: timer.until - 5000 };
const lockPlan = {
  ...lockScope, expiresAt: timer.until + 1_000_000,
  steps: ["s1", "s2"].map((setId, i) => ({ exerciseId: "bench", setId, label: "Жим · подход " + (i + 1),
    detail: "62,5 кг × 8", signature: "test-" + setId, restSeconds: 90 })),
};
const publishLock = { type: "SYNC_LOCK_SETS", ...lockScope, plan: lockPlan, push: true };
const getEvents = { type: "GET_LOCK_SETS", accountId: timer.accountId };

test("Сайт: только кнопка отмечает подготовленный подход, сохраняет его до ACK и заводит push от момента нажатия без окон", async () => {
  const sw = serviceWorker();
  await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId });
  assert.equal((await sw.rpc(publishLock)).blocked, false);
  const first = sw.shown.at(-1)!;
  assert.equal(first.actions?.[0].title, "Подход выполнен");
  assert.match(first.body!, /62,5 кг × 8/);
  sw.restart();
  await sw.click("complete", first.data);
  const next = sw.shown.at(-1)!;
  assert.match(next.title, /Жим · подход 2/);
  assert.match(next.body!, /Отдых до/);
  assert.equal(sw.opened.length, 0);
  assert.equal(sw.requests.length, 1);
  assert.equal(sw.requests[0].body.until, timer.until + 90_000);
  assert.equal(sw.requests[0].body.setId, "s2");
  assert.equal(sw.requests[0].body.endpoint, phoneEndpoint);
  assert.doesNotMatch(JSON.stringify(sw.requests[0].body), /62,5|signature/);
  sw.restart();
  sw.clock.now += 4000;
  await sw.click("complete", first.data);
  assert.equal(sw.requests.length, 1);
  assert.equal((await sw.rpc(publishLock)).blocked, true);
  assert.equal((await sw.rpc({ ...getEvents, accountId: "other" })).events?.length, 0);
  const events = (await sw.rpc(getEvents)).events!;
  assert.equal(events.length, 1);
  assert.equal(events[0].completedAt, timer.until);
  assert.equal(events[0].step.setId, "s1");
  await sw.click("", next.data);
  assert.equal(sw.opened.length, 1);
  assert.equal((await sw.rpc({ ...getEvents, type: "GET_REST_ACTION" })).cardOpen?.step?.setId, "s2");
  await sw.rpc({ type: "ACK_LOCK_SETS", accountId: "other", ids: [events[0].id] });
  assert.equal((await sw.rpc(getEvents)).events?.length, 1);
  await sw.rpc({ type: "ACK_LOCK_SETS", accountId: timer.accountId, ids: [events[0].id] });
  assert.equal((await sw.rpc(getEvents)).events?.length, 0);
});

test("Сайт: старый токен, истечение, выход и отказ хранилища не записывают подход и не запускают отдых", async () => {
  for (const reason of ["clear", "expiry", "session", "change", "full"]) {
    const sw = serviceWorker();
    await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId });
    await sw.rpc(publishLock);
    const note = sw.shown.at(-1)!;
    if (reason === "clear") await sw.rpc({ type: "CLEAR_LOCK_SETS", ...lockScope });
    if (reason === "expiry") sw.clock.now = lockPlan.expiresAt;
    if (reason === "session") await sw.post({ type: "CLEAR_REST_SESSION", accountId: timer.accountId });
    if (reason === "change") await sw.rpc({ ...publishLock, plan: { ...lockPlan, steps: lockPlan.steps.slice(1) } });
    if (reason === "full") sw.storageFull(true);
    sw.restart();
    await sw.click("complete", note.data);
    sw.restart();
    assert.equal((await sw.rpc(getEvents)).events?.length, 0, reason);
    assert.equal(sw.requests.length, 0, reason);
    if (reason === "full") assert.match(sw.shown.at(-1)!.title, /не записан/i);
  }
});

test("Сайт: недоступный push не стирает отметки и не мешает записать следующий подход", async () => {
  const sw = serviceWorker();
  await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId });
  await sw.rpc(publishLock);
  sw.setStatus(503);
  await sw.click("complete", sw.shown.at(-1)?.data);
  assert.match(sw.shown.at(-1)!.body!, /без гарантии сигнала/);
  const second = sw.shown.at(-1)!;
  sw.restart();
  sw.clock.now += 85_000;
  await sw.click("complete", second.data);
  assert.equal(sw.shown.at(-1)?.actions?.length ?? 0, 0);
  assert.equal((await sw.rpc(getEvents)).events?.length, 2);
});

test("Сайт: отключение сигналов отзывает кнопку, не теряя отметку, выход удаляет личные данные", async () => {
  const sw = serviceWorker();
  await sw.post({ type: "SET_WORKOUT_STATE", accountId: timer.accountId });
  await sw.rpc({ ...publishLock, push: false });
  await sw.click("complete", sw.shown.at(-1)?.data);
  const second = sw.shown.at(-1)!;
  assert.equal(sw.requests.length, 0);
  await sw.post({ type: "CLEAR_REST_SESSION", accountId: timer.accountId, discardEvents: false });
  sw.restart();
  sw.clock.now += 3000;
  await sw.click("complete", second.data);
  assert.equal((await sw.rpc(getEvents)).events?.length, 1);
  await sw.post({ type: "CLEAR_REST_SESSION", accountId: timer.accountId, discardEvents: true });
  sw.restart();
  assert.equal((await sw.rpc(getEvents)).events?.length, 0);
});

test("ToolsHub renders Rest Notification entry matching E2E route", () => {
  const html = renderToStaticMarkup(createElement(ToolsHub, { onChoose: () => {} }));
  assert.match(html, /Уведомления отдыха/);
  assert.match(html, /Push-сигнал на телефон/);

  const settingsHtml = renderToStaticMarkup(createElement(RestNotificationSettings));
  assert.match(settingsHtml, /Проверяем уведомления/);
});
