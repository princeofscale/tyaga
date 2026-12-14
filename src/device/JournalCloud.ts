import { browserTimeZone } from "../lib/calendar";
import { replicate, type SyncPage } from "../lib/replicate";
import type { AccountProfile } from "../lib/account";
import type { ApiClient } from "../services/ApiClient";

// One local database per installation. Disconnect removes credentials, never ownership.
const SESSION_KEY = "tyaga-cloud";
const OWNER_KEY = "tyaga-cloud-owner-v1";
const wrongOwner = "Этот журнал связан с другим аккаунтом. Войди с прежней почтой или восстанови пароль по коду. Резервную копию можно сохранить в «Ещё → Резервная копия». Данные на телефоне не удалены.";
const expired = "Вход в облако истёк. Отключи облако и войди снова с прежней почтой.";
const unavailable = "Не удалось проверить привязку журнала. Сохрани резервную копию и проверь свободное место на телефоне.";
const interrupted = "Облачная сессия изменилась. Повтори вход.";
const address = (s: string) => s.trim().toLowerCase();
const present = (v: unknown): v is string => typeof v === "string" && !!v.trim();

// An old build stored the local accountId (sometimes missing) and email, not the cloud ID.
type Owner = { accountId?: string; cloudAccountId?: string; email: string };
type Session = Owner & {
  token: string;
  localCursor: number;
  cloudCursor: number;
  lastSyncAt?: string;
  error?: string;
};
export type CloudState = Session & Required<Owner>;
export type CloudMode = "login" | "register" | "recover";
export type CloudStatus = {
  kind: "offline" | "syncing" | "synced" | "error" | "pending";
  message: string;
  lastSyncAt?: string;
  email?: string;
};

type Options = {
  url: string;
  storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
  local: Pick<ApiClient, "request">;
  fetch: typeof fetch;
  notify: (name: string) => void;
};

function checkOwner(owner: Owner | null, candidate: Owner) {
  if (!owner) return;
  if (address(owner.email) !== address(candidate.email) ||
    (owner.accountId && candidate.accountId && owner.accountId !== candidate.accountId) ||
    (owner.cloudAccountId && candidate.cloudAccountId && owner.cloudAccountId !== candidate.cloudAccountId)) {
    throw new Error(wrongOwner);
  }
}

/** Owns binding, credentials and sync lifetime. No other client gets a legacy or unverified token. */
export class JournalCloud {
  private epoch = 0;
  private controller = new AbortController();
  private verified: CloudState | null = null;
  private running: Promise<void> | null = null;
  private error = "";
  private retryChanges = false;
  private changes = 0;
  private synced = 0;

  constructor(private readonly io: Options) {}

  private notify() { this.io.notify("tyaga:cloud"); }

  private read<T extends Owner>(key: string): T | null {
    try {
      const raw = this.io.storage().getItem(key);
      if (raw === null) return null;
      const value = JSON.parse(raw);
      if (!present(value?.email) || (value.accountId !== undefined && !present(value.accountId)) ||
          (value.cloudAccountId !== undefined && !present(value.cloudAccountId)) ||
          (key === SESSION_KEY && !present(value.token))) throw new Error();
      return value;
    } catch { throw new Error(unavailable); }
  }

  private write(key: string, value: Owner | null) {
    try {
      const store = this.io.storage();
      if (value) store.setItem(key, JSON.stringify(value));
      else store.removeItem(key);
    } catch { throw new Error(unavailable); }
  }

  private owner(localId?: string): Owner | null {
    const binding = this.read<Owner>(OWNER_KEY);
    const session = this.read<Session>(SESSION_KEY);
    if (session) checkOwner(binding, session);
    let owner = binding ?? session;
    // Old Android versions could leave only the bodyweight journal's email on disconnect.
    if (localId && !binding) {
      const old = this.io.storage().getItem(`tyaga-bodyweight-bound:${localId}`);
      if (old) {
        const previous = { accountId: localId, email: old };
        checkOwner(owner, previous);
        if (!owner?.accountId) owner = { ...previous, ...owner };
      }
    }
    return owner;
  }

  private bind({ accountId, email, cloudAccountId }: Owner) {
    // Whitelist fields: an expired token, password or recovery code must not survive disconnect.
    const owner = { accountId, email: address(email), cloudAccountId };
    checkOwner(this.owner(accountId), owner);
    this.write(OWNER_KEY, owner);
  }

  /** A local cache key, never authorization. Keeps the same weight outbox available offline. */
  cachedEmail(accountId: string): string {
    try {
      const owner = this.owner(accountId);
      return owner?.accountId === accountId ? address(owner.email) : "";
    } catch { return ""; }
  }

  state(): CloudState | null {
    const active = this.verified;
    if (!active) return null;
    try {
      const stored = this.read<Session>(SESSION_KEY);
      const binding = this.read<Owner>(OWNER_KEY);
      if (!binding?.accountId || !binding.cloudAccountId || stored?.token !== active.token) return null;
      checkOwner(binding, active);
      checkOwner(stored, active);
      return { ...active };
    } catch { return null; }
  }

  status(): CloudStatus {
    let session: Session | null;
    try { session = this.read<Session>(SESSION_KEY); }
    catch { return { kind: "error", message: unavailable }; }
    const summary = session ? { email: session.email, lastSyncAt: session.lastSyncAt } : {};
    if (this.running && session) return { ...summary, kind: "syncing", message: "Синхронизация журнала…" };
    if (this.error || session?.error) return { ...summary, kind: "error", message: this.error || session!.error! };
    if (!session) return { kind: "offline", message: "Журнал на телефоне · облако не подключено" };
    if (!session.lastSyncAt || !this.state() || this.changes !== this.synced)
      return { ...summary, kind: "pending", message: "Журнал ждёт синхронизации" };
    const stamp = new Date(session.lastSyncAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return { ...summary, kind: "synced", message: `Журнал синхронизирован · ${stamp}` };
  }

  markLocalChange() {
    this.changes++;
    if (this.verified && !this.running) this.notify();
  }

  private invalidate() {
    this.epoch++;
    this.controller.abort();
    this.controller = new AbortController();
    this.running = null;
    this.retryChanges = false;
    this.verified = null;
    this.error = "";
  }

  disconnect() {
    this.invalidate();
    try {
      const session = this.read<Session>(SESSION_KEY);
      if (session && !this.read<Owner>(OWNER_KEY)) this.bind(session);
      this.write(SESSION_KEY, null);
    } catch {
      // Fail closed: never discard the last surviving owner marker on storage failure.
      this.error = unavailable;
    }
    this.notify();
  }

  private async remote<T>(path: string, token: string | null, body?: unknown) {
    if (!this.io.url) throw new Error("Облако не настроено в этой версии приложения.");
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const signal = this.controller.signal;
    signal.addEventListener("abort", cancel, { once: true });
    const timeout = setTimeout(cancel, 20_000);
    try {
      const response = await this.io.fetch(this.io.url + path, {
        method: body === undefined ? "GET" : "POST", credentials: "omit", cache: "no-store",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
      });
      if (response.status === 401 && token) throw new Error(expired);
      const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
      if (!response.ok || !data) throw new Error(data?.error || "Облако недоступно. Повтори попытку.");
      return { data, token: response.headers.get("X-Tyaga-Session") };
    } catch (e) {
      if (signal.aborted) throw new Error(interrupted, { cause: e });
      if (controller.signal.aborted || e instanceof TypeError)
        throw new Error("Нет связи с облаком. Проверь интернет и повтори попытку.", { cause: e });
      throw e;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
    }
  }

  private async localProfile() {
    const { profile } = await this.io.local.request<{ profile: AccountProfile | null }>("/api/auth/session");
    if (!profile?.id) throw new Error("Не удалось открыть журнал на телефоне. Повтори попытку.");
    return profile;
  }

  private assertCurrent(epoch: number, token?: string) {
    if (epoch !== this.epoch || (token && this.read<Session>(SESSION_KEY)?.token !== token)) throw new Error(interrupted);
  }

  async connect(mode: CloudMode, email: string, password: string, displayName: string, recoveryCode?: string, onCode?: (code: string) => void) {
    const initial = this.epoch;
    const local = await this.localProfile();
    this.assertCurrent(initial);
    const owner = this.owner(local.id);
    const candidate = { accountId: local.id, email: address(email) };
    checkOwner(owner, candidate);
    if (owner && mode === "register") throw new Error(wrongOwner);
    if (this.read<Session>(SESSION_KEY)) throw new Error("Сначала отключи текущую сессию облака.");
    const epoch = ++this.epoch;
    const { data, token } = await this.remote<{ profile: AccountProfile; recoveryCode?: string }>(
      `/api/auth/${mode}`, null, {
        email: candidate.email, password,
        ...(mode === "register" ? { displayName, timeZone: browserTimeZone() } : {}),
        ...(mode === "recover" ? { recoveryCode } : {}),
      },
    );
    this.assertCurrent(epoch);
    if (data.recoveryCode) onCode?.(data.recoveryCode);
    if (!token || !present(data.profile?.id) || !present(data.profile?.email)) throw new Error("Облако не выдало сессию. Попробуй ещё раз.");
    if ((await this.localProfile()).id !== local.id) throw new Error(wrongOwner);
    this.assertCurrent(epoch);
    checkOwner(candidate, { email: data.profile.email });
    const state: CloudState = { ...candidate, cloudAccountId: data.profile.id, token, localCursor: 0, cloudCursor: 0 };
    this.bind(state);
    this.write(SESSION_KEY, state);
    this.verified = state;
    this.error = "";
    this.notify();
    try {
      await this.io.local.request("/api/auth/profile", "PUT", {
        displayName: data.profile.displayName, timeZone: data.profile.timeZone,
        bodyMassKg: data.profile.bodyMassKg, revision: local.revision,
      });
      if (this.epoch === epoch) this.io.notify("tyaga:auth-expired");
    } catch { /* A concurrent edit can legitimately keep the local profile. */ }
    // Show one-time recovery material without waiting for a full journal transfer.
    if (this.epoch === epoch) void this.sync();
    return data.recoveryCode;
  }

  sync(): Promise<void> {
    if (!this.io.url) return Promise.resolve();
    if (this.running) {
      if (this.changes !== this.synced) this.retryChanges = true;
      return this.running;
    }
    const epoch = this.epoch;
    const task = this.run(epoch).catch((e) => {
      if (epoch !== this.epoch) return;
      this.error = e instanceof Error ? e.message : "Сбой синхронизации. Повтори попытку.";
      if (this.error === wrongOwner || this.error === expired || this.error === interrupted) this.verified = null;
      if (this.state()) {
        this.verified = { ...this.verified!, error: this.error };
        try { this.write(SESSION_KEY, this.verified); } catch { this.error = unavailable; }
      }
    }).finally(() => {
      if (epoch !== this.epoch) return;
      this.running = null;
      const again = this.retryChanges && this.changes !== this.synced;
      this.retryChanges = false;
      this.notify();
      if (again) void this.sync();
    });
    this.running = task;
    this.notify();
    return task;
  }

  private async run(epoch: number) {
    const session = this.read<Session>(SESSION_KEY);
    if (!session) return;
    const local = await this.localProfile();
    this.assertCurrent(epoch, session.token);
    const owner = this.owner(local.id);
    checkOwner(owner, { accountId: local.id, email: session.email });
    let cloudAccountId = session.cloudAccountId;
    if (!this.state() || !cloudAccountId || !session.accountId) {
      // On every cold launch a stored token proves both identities before ANY client
      // can use it. A disconnected phone has the cache key but no network credentials.
      const { data } = await this.remote<{ profile: AccountProfile | null }>("/api/auth/session", session.token);
      this.assertCurrent(epoch, session.token);
      if (!present(data.profile?.id) || !present(data.profile?.email)) throw new Error(expired);
      if ((await this.localProfile()).id !== local.id) throw new Error(wrongOwner);
      this.assertCurrent(epoch, session.token);
      const verified = { email: data.profile.email, accountId: local.id, cloudAccountId: data.profile.id };
      checkOwner(session, verified);
      this.bind(verified);
      cloudAccountId = verified.cloudAccountId;
    }
    let state: CloudState = { ...session, accountId: local.id, cloudAccountId, email: address(session.email) };
    checkOwner(owner, state);
    this.write(SESSION_KEY, state);
    this.verified = state;
    this.notify();
    const guard = () => {
      this.assertCurrent(epoch, state.token);
      if (!this.state()) throw new Error(wrongOwner);
    };
    const keep = (patch: Partial<CloudState>) => {
      guard();
      state = { ...state, ...patch };
      this.write(SESSION_KEY, state);
      this.verified = state;
    };
    const changes = this.changes;
    const page = (since: number) => `/api/sync/changes?since=${since}&capabilities=machines-v1`;
    await replicate(
      (since) => { guard(); return this.io.local.request<SyncPage>(page(since)); },
      async (docs) => {
        guard();
        if ((await this.localProfile()).id !== state.accountId) throw new Error(wrongOwner);
        guard();
        await this.remote("/api/sync/apply", state.token, { docs });
      },
      state.localCursor, (localCursor) => keep({ localCursor }),
    );
    let changed = 0;
    await replicate(
      async (since) => { guard(); return (await this.remote<SyncPage>(page(since), state.token)).data; },
      async (docs) => {
        guard();
        if ((await this.localProfile()).id !== state.accountId) throw new Error(wrongOwner);
        guard();
        changed += (await this.io.local.request<{ applied: number }>("/api/sync/apply", "POST", { docs })).applied;
      },
      state.cloudCursor, (cloudCursor) => keep({ cloudCursor }),
    );
    keep({ lastSyncAt: new Date().toISOString(), error: undefined });
    this.synced = changes;
    this.error = "";
    if (changed) this.io.notify("tyaga:synced");
    this.io.notify("tyaga:cloud-sync-complete");
  }
}
