import test from "node:test";
import assert from "node:assert/strict";
import { JournalCloud, type CloudState } from "../src/device/JournalCloud";
import { deviceAccountClient } from "../src/services/CloudApiClient";
import { BodyweightJournal } from "../src/services/BodyweightJournal";
import { PreferencesSync } from "../src/services/PreferencesSync";
import { NutritionSync } from "../src/services/NutritionSync";
import { UserPreferences } from "../src/domain/UserPreferences";
import { NutritionStore, type NutritionCheckinRecord } from "../src/domain/AdaptiveNutritionEngine";

const A = "alice@example.org";
const B = "bob@example.org";
const url = "https://mock.invalid";
const workout = { id: "local-only", weight: 60, reps: 10 };
const changes = { cursor: 15, more: false, docs: [] };
function store() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}
function fixture(storage = store(), configuredUrl = url) {
  const requests: { path: string; auth: string | null; body?: Record<string, unknown> }[] = [];
  const events: string[] = [];
  const local: string[] = [];
  const config = {
    localId: "phone", cloudId: "remote-a", cloudEmail: A,
    status: 200, docs: [workout], cloudDocs: [] as unknown[],
    notify: (_name: string) => {},
    beforeLocal: async (_path: string) => {},
    beforeRemote: async (_path: string) => {},
  };
  const device = new JournalCloud({
    url: configuredUrl, storage: () => storage, notify: (name) => { events.push(name); config.notify(name); },
    local: {
      async request<T>(path: string) {
        local.push(path);
        await config.beforeLocal(path);
        if (path === "/api/auth/session") return { profile: { id: config.localId, revision: 1 } } as T;
        if (path.startsWith("/api/sync/changes?")) return { ...changes, docs: config.docs } as T;
        if (path === "/api/sync/apply") return { applied: 1 } as T;
        if (path === "/api/auth/profile") return {} as T;
        throw new Error("Unexpected local route: " + path);
      },
    },
    fetch: async (input, init) => {
      const target = new URL(String(input));
      const path = target.pathname + target.search;
      assert.equal(target.origin, new URL(configuredUrl).origin);
      assert.equal(init?.redirect, "error");
      const auth = new Headers(init?.headers).get("Authorization");
      requests.push({ path, auth, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      assert.equal(init?.credentials, "omit");
      await config.beforeRemote(path);
      if (path.startsWith("/api/auth/")) return Response.json({
        profile: { id: config.cloudId, email: config.cloudEmail },
        ...(path === "/api/auth/recover" ? { recoveryCode: "new-code" } : {}),
      }, { headers: { "X-Tyaga-Session": "token-a" } });
      if (config.status !== 200) return Response.json({ error: "Тестовая ошибка" }, { status: config.status });
      if (path === "/api/sync/apply") return Response.json({ applied: 1 });
      if (path.startsWith("/api/sync/changes?")) return Response.json({ ...changes, docs: config.cloudDocs });
      throw new Error("Unexpected cloud route: " + path);
    },
  });
  return { device, config, requests, local, events, storage };
}

test("Android: отключение и перезапуск не дают передать даже новую тренировку аккаунту Б", async () => {
  const { device, storage } = fixture();
  await device.connect("login", A, "secret", "Атлет");
  await device.sync();
  assert.equal(device.status().kind, "synced");
  device.disconnect();
  assert.equal(device.status().kind, "offline");
  assert.equal(device.state(), null);
  assert.equal(storage.getItem("tyaga-cloud"), null);
  assert.doesNotMatch(storage.getItem("tyaga-cloud-owner-v1")!, /secret|token/);
  const next = fixture(storage);
  for (const mode of ["login", "register", "recover"] as const)
    await assert.rejects(next.device.connect(mode, B, "password", "Атлет", "code"), /Резервн/);
  assert.equal(next.requests.length, 0);
  assert.ok(!next.local.includes("/api/auth/profile"));
  next.config.cloudId = "remote-b"; // Even an account recreated with the same email is different.
  await assert.rejects(next.device.connect("login", A, "password", "Атлет"), /другим аккаунтом/);
  assert.ok(!next.requests.some((r) => r.path.startsWith("/api/sync/")));
  next.config.cloudId = "remote-a";
  await next.device.connect("login", "  ALICE@example.org ", "password", "Атлет");
  await next.device.sync();
  const posts = next.requests.filter((r) => r.path === "/api/sync/apply");
  assert.deepEqual(posts.map((r) => r.body), [{ docs: [workout] }]);
  assert.equal(posts[0].auth, "Bearer token-a");
});

test("Android: неизвестный сервер старого токена требует входа; ни токен, ни курсоры не отправляются", async () => {
  const { device, requests, local, storage, config } = fixture();
  const legacy = { email: A, token: "token-old", localCursor: 8, cloudCursor: 11 };
  storage.setItem("tyaga-cloud", JSON.stringify(legacy));
  assert.equal(device.state(), null);
  for (let n = 0; n < 3; n++) { device.markLocalChange(); await device.sync(); }
  assert.equal(device.status().kind, "error");
  assert.equal(device.status().reauth, true);
  assert.equal(device.status().email, undefined);
  assert.equal(device.state(), null);
  assert.equal(requests.length, 0);
  assert.deepEqual(JSON.parse(storage.getItem("tyaga-cloud")!), legacy);
  await assert.rejects(device.connect("login", B, "password", "Атлет"), /прежней почтой/);
  assert.equal(requests.length, 0);
  config.cloudEmail = B;
  await assert.rejects(device.connect("login", A, "password", "Атлет"), /другим аккаунтом/);
  assert.equal(device.state(), null);
  assert.deepEqual(JSON.parse(storage.getItem("tyaga-cloud")!), legacy);
  config.cloudEmail = A;
  await device.connect("login", A, "password", "Атлет");
  await device.sync();
  assert.equal(device.state()?.cloudAccountId, "remote-a");
  assert.equal(device.state()?.accountId, "phone");
  assert.equal(device.state()?.origin, url);
  assert.ok(requests.every((r) => r.auth !== "Bearer token-old"));
  assert.ok(local.some((path) => path.startsWith("/api/sync/changes?since=0&")));
  assert.ok(requests.some((r) => r.path.startsWith("/api/sync/changes?since=0&")));
  device.disconnect();
  await assert.rejects(device.connect("login", B, "password", "Атлет"), /прежней почтой/);
  const old = fixture();
  old.storage.setItem("tyaga-cloud", JSON.stringify(legacy));
  old.device.disconnect(); // Disconnected before any successful migration.
  await assert.rejects(old.device.connect("login", B, "password", "Атлет"), /прежней почтой/);
  const disconnected = fixture();
  disconnected.storage.setItem("tyaga-bodyweight-bound:phone", A);
  await assert.rejects(disconnected.device.connect("login", B, "password", "Атлет"), /прежней почтой/);
});

test("Android: другой origin не получает старый Bearer и не наследует курсоры, смена ID запрещена", async () => {
  const first = fixture(store(), "https://MOCK.invalid:443/");
  await first.device.connect("login", A, "pass", "Атлет");
  await first.device.sync();
  const { storage } = first;
  const same = fixture(storage);
  await same.device.sync();
  assert.equal(same.device.state()?.origin, url);
  assert.equal(same.requests[0].auth, "Bearer token-a");
  assert.ok(same.requests.some(r => r.path.startsWith("/api/sync/changes?since=15&")));
  assert.ok(same.local.some(r => r.startsWith("/api/sync/changes?since=15&")));
  const next = fixture(storage, "https://mock.invalid:444");
  const previous = storage.getItem("tyaga-cloud");
  storage.setItem("tyaga-pending-workouts:phone", "не отправлять");
  for (let n = 0; n < 3; n++) await next.device.sync();
  assert.equal(next.requests.length, 0);
  assert.equal(next.device.status().reauth, true);
  assert.equal(next.device.cachedEmail("phone"), A);
  assert.equal(next.device.state(), null);
  assert.equal(storage.getItem("tyaga-cloud"), previous);
  assert.equal(storage.getItem("tyaga-pending-workouts:phone"), "не отправлять");
  await assert.rejects(next.device.connect("login", B, "pass", "Атлет"), /другим аккаунтом/);
  assert.equal(next.requests.length, 0);
  next.config.cloudId = "other";
  await assert.rejects(next.device.connect("login", A, "pass", "Атлет"), /другим аккаунтом/);
  assert.deepEqual(next.requests.map(r => [r.path, r.auth]), [["/api/auth/login", null]]);
  assert.equal(storage.getItem("tyaga-cloud"), previous);
  next.config.cloudId = "remote-a";
  await next.device.connect("login", A, "pass", "Атлет");
  await next.device.sync();
  assert.equal(next.device.state()?.origin, "https://mock.invalid:444");
  assert.ok(next.requests.some(r => r.path.startsWith("/api/sync/changes?since=0&")));
  assert.ok(next.local.some(r => r.startsWith("/api/sync/changes?since=0&")));
  assert.equal(same.device.state(), null);
  const count = same.requests.length;
  await same.device.sync();
  assert.equal(same.requests.length, count);
});

test("Android: утрата одной привязки и смена профиля блокируют даже проверку токена", async () => {
  for (const key of ["tyaga-cloud", "tyaga-cloud-owner-v1", "local"]) {
    const { device, storage } = fixture();
    await device.connect("login", A, "pass", "Атлет");
    await device.sync();
    const cold = fixture(storage);
    if (key === "local") cold.config.localId = "other";
    else {
      const record = JSON.parse(storage.getItem(key)!);
      delete record.origin;
      storage.setItem(key, JSON.stringify(record));
      assert.equal(device.state(), null);
    }
    await cold.device.sync();
    assert.equal(cold.requests.length, 0);
    assert.equal(cold.device.state(), null);
    assert.equal(cold.device.status().kind, "error");
  }
});

test("Android: плохая привязка или недоступное хранилище блокируют передачу, но не удаляют данные", async () => {
  const { device, requests, storage } = fixture();
  storage.setItem("tyaga-cloud-owner-v1", "{");
  await assert.rejects(device.connect("login", A, "password", "Атлет"), /привязку/);
  assert.equal(storage.getItem("tyaga-cloud-owner-v1"), "{");
  assert.equal(requests.length, 0);
  const full = fixture();
  full.storage.setItem = () => { throw new Error("quota"); };
  let received = "";
  await assert.rejects(full.device.connect("recover", A, "password", "Атлет", "secret-code", (code) => { received = code; }), /привязку/);
  assert.equal(received, "new-code");
  assert.equal(full.device.state(), null);
  assert.ok(!full.requests.some((r) => r.path.startsWith("/api/sync")));
});

test("Android: новый код выдаётся даже до неудачного обмена, ошибка видна и повтор работает", async () => {
  const { device, requests, storage, config } = fixture();
  config.status = 401;
  assert.equal(await device.connect("recover", A, "new-pass", "Атлет", "old-code"), "new-code");
  assert.deepEqual(requests[0], { path: "/api/auth/recover", auth: null, body: { email: A, password: "new-pass", recoveryCode: "old-code" } });
  await device.sync();
  assert.match(device.status().message, /истёк/);
  assert.equal(device.status().kind, "error");
  assert.equal(device.state(), null);
  assert.equal(JSON.parse(storage.getItem("tyaga-cloud")!).localCursor, 0);
  assert.doesNotMatch(storage.getItem("tyaga-cloud")!, /new-code|old-code|new-pass/);
  config.status = 200;
  await device.sync();
  assert.equal(device.status().kind, "synced");
  device.markLocalChange();
  assert.equal(device.status().kind, "pending");
});

test("Android: отмена во время чтения, между пакетами и перед локальной записью", async () => {
  for (const phase of ["read", "upload", "download", "local-change"]) {
    const { device, requests, config, local, events } = fixture();
    config.docs = Array(101).fill(workout);
    config.cloudDocs = [{ id: "from-cloud" }];
    config.beforeLocal = async (path) => {
      if (!path.startsWith("/api/sync/changes?")) return;
      if (phase === "read") device.disconnect();
      if (phase === "local-change") config.localId = "another-phone";
    };
    config.beforeRemote = async (path) => {
      if (phase === "upload" && path === "/api/sync/apply") device.disconnect();
      if (phase === "download" && path.startsWith("/api/sync/changes?")) device.disconnect();
    };
    await device.connect("login", A, "pass", "Атлет");
    await device.sync();
    assert.equal(requests.filter((r) => r.path === "/api/sync/apply").length,
      phase === "download" ? 2 : phase === "upload" ? 1 : 0);
    assert.ok(!local.includes("/api/sync/apply"));
    assert.ok(!events.includes("tyaga:cloud-sync-complete"));
    assert.equal(device.status().kind, phase === "local-change" ? "error" : "offline");
  }
});

test("Android: после отключения устаревший вход и старый ответ не восстанавливают сессию", async () => {
  const { device, config, requests } = fixture();
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((ready) => { resolve = ready; });
    return { promise, resolve };
  }
  const started = deferred();
  const release = deferred();
  config.beforeRemote = async (path) => {
    if (path === "/api/auth/login") { started.resolve(); await release.promise; }
  };
  const connecting = device.connect("login", A, "pass", "Атлет");
  await started.promise;
  device.disconnect();
  release.resolve();
  await assert.rejects(connecting, /сессия/);
  assert.equal(device.state(), null);
  assert.equal(requests.length, 1);
});

test("Android: настройки и питание хранятся под локальным ID, в сети всегда подтверждённый облачный ID", async () => {
  const storage = store();
  const id = "prefs-phone";
  const accountId = "account-cloud";
  const remote: CloudState = { origin: url, cloudAccountId: accountId, accountId: id, email: A, token: "verified", cloudCursor: 1, localCursor: 2 };
  let active: CloudState | null = null;
  let owner = accountId;
  let disconnectInFlight = false;
  const requests: { path: string; body?: { accountId: string } }[] = [];
  const client = deviceAccountClient(id, { url, state: () => active, fetch: async (input, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer verified");
    assert.equal(init?.credentials, "omit");
    const body = init?.body && JSON.parse(String(init.body));
    const path = String(input).slice(url.length);
    requests.push({ path, body });
    if (disconnectInFlight) active = null;
    return Response.json({ accountId: owner, updatedAt: 5, preferences: null, state: null, checkin: body?.checkin });
  } });
  const prefs = new PreferencesSync(id, client, storage);
  const nutrition = new NutritionSync(id, client, storage);
  const p = UserPreferences.normalize({ exerciseNotes: { squat: "Глубоко" } });
  UserPreferences.writeLocal(id, p, storage);
  const data = new NutritionStore(id, storage);
  const state = data.save(NutritionStore.createDefaultState("2026-10-10"));
  assert.equal((await prefs.push(p)).ok, false);
  assert.equal((await nutrition.push(state)).ok, false);
  assert.equal(requests.length, 0);
  active = remote;
  assert.equal((await prefs.pull()).pushedLocal, true);
  assert.equal((await nutrition.pull(data, "2026-10-10")).pushedLocal, true);
  assert.equal((await nutrition.saveCheckin({ checkinDate: "2026-10-10" } as NutritionCheckinRecord, state)).ok, true);
  assert.deepEqual(requests.filter((r) => !!r.body).map((r) => r.body?.accountId), [accountId, accountId, accountId]);
  assert.ok(storage.getItem(`tyaga-prefs-sync-v1:${id}`));
  assert.ok(storage.getItem(`tyaga-nutrition-sync-v5:${id}`));
  assert.equal(storage.getItem(`tyaga-nutrition-sync-v5:${accountId}`), null);
  assert.equal(storage.getItem(`tyaga-prefs-sync-v1:${accountId}`), null);
  owner = id; // Response from a wrong cloud account, even though its ID matches the local ID.
  assert.equal((await prefs.push(p)).ok, false);
  assert.equal(prefs.hasPending(), true);
  assert.equal((await nutrition.push(state)).ok, false);
  assert.equal(nutrition.hasPending(), true);
  owner = accountId;
  disconnectInFlight = true;
  assert.equal((await prefs.push(p)).ok, false);
  assert.equal(prefs.hasPending(), true);
  const count = requests.length;
  active = { ...remote, accountId: "foreign-device" };
  assert.equal((await nutrition.push(state)).ok, false);
  assert.equal(requests.length, count);
});

test("Android: после возвращения сети снимок питания не теряется и уходит без устаревшего профиля", async () => {
  const storage = store();
  const accountId = "offline-phone";
  const data = new NutritionStore(accountId, storage);
  const snapshot = { checkinDate: "2026-10-10", adjustmentReason: "local" } as NutritionCheckinRecord;
  const initial = data.save(NutritionStore.createDefaultState("2026-10-10"));
  const offline = new NutritionSync(accountId, { request: async () => { throw new Error("offline"); } }, storage);
  assert.equal((await offline.saveCheckin(snapshot, initial)).ok, false);
  assert.equal(offline.hasPending(), true);
  const uploads: unknown[] = [];
  const online = new NutritionSync(accountId, {
    async request<T>(path: string, method = "GET", body?: unknown) {
      if (path === "/api/nutrition/checkins") {
        if (method === "GET") return { accountId, checkins: [] } as T;
        uploads.push(body);
        return { accountId, checkin: snapshot } as T;
      }
      return { accountId, state: null, updatedAt: 123 } as T;
    },
  }, storage);
  assert.equal((await online.listCheckins())[0].adjustmentReason, "local");
  assert.equal((await online.pull(data, "2026-10-10")).pushedLocal, true);
  assert.equal(online.hasPending(), false);
  assert.equal(uploads.length, 1);
  assert.equal((uploads[0] as { state?: unknown }).state, undefined);
  assert.equal((await online.listCheckins())[0].adjustmentReason, "local");
});


test("Android: холодный старт без сети сохраняет вес и не выпускает токен до проверки владельца", async (t) => {
  const { storage, device } = fixture();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  await device.connect("login", A, "pass", "Атлет");
  await device.sync();
  const offline = { request: async () => { throw new Error("offline"); } };
  const journal = new BodyweightJournal("phone", "UTC", offline, device.cachedEmail("phone"));
  journal.tracker.addEntry(80, "2026-11-01");
  const cold = fixture(storage);
  const tokens: (string | null)[] = [];
  cold.config.notify = (event) => { if (event === "tyaga:cloud") tokens.push(cold.device.state()?.token ?? null); };
  cold.config.beforeRemote = async () => { throw new TypeError("offline"); };
  await cold.device.sync();
  assert.equal(cold.device.state(), null);
  assert.equal(cold.device.status().kind, "error");
  assert.equal(cold.device.cachedEmail("phone"), A);
  assert.equal(cold.device.cachedEmail("other"), "");
  const restored = new BodyweightJournal("phone", "UTC", offline, cold.device.cachedEmail("phone"));
  assert.equal(restored.tracker.getEntries()[0].weightKg, 80);
  restored.tracker.addEntry(81, "2026-11-02");
  // The token unexpectedly resolves to a different account ID, even with the same email.
  cold.config.beforeRemote = async () => {};
  cold.config.cloudId = "remote-b";
  await cold.device.sync();
  assert.equal(cold.device.state(), null);
  assert.ok(cold.requests.every((r) => r.path === "/api/auth/session"));
  assert.ok(tokens.length > 0 && tokens.every((token) => !token));
  assert.ok(!cold.local.some((path) => path.startsWith("/api/sync/")));
  cold.config.cloudId = "remote-a";
  await cold.device.sync();
  assert.equal(tokens.at(-1), "token-a");
  assert.equal(cold.device.status().kind, "synced");
  const online = new BodyweightJournal("phone", "UTC", offline, cold.device.cachedEmail("phone"));
  assert.equal(online.tracker.getEntries().length, 2);
  assert.equal(online.pendingCount, 2);
  cold.device.disconnect();
  assert.equal(tokens.at(-1), null);
  assert.equal(cold.device.cachedEmail("phone"), A);
});
