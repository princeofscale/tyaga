import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { ApiClient, ApiError } from "./ApiClient";
import type { LockCardOpen, LockScreenCompletion, LockScreenPlan } from "../domain/LockScreenWorkout";

export const lockSetPreference = {
  key: (accountId: string) => `tyaga-lock-sets:${accountId}`,
  enabled(accountId: string) {
    try { return localStorage.getItem(this.key(accountId)) === "1"; }
    catch { return false; }
  },
  set(accountId: string, value: boolean) {
    if (value) localStorage.setItem(this.key(accountId), "1");
    else localStorage.removeItem(this.key(accountId));
  },
};

type LockSetScope = { accountId: string; workoutId?: string; startedAt?: number; discardEvents?: boolean; keepRest?: boolean };
export type RestSettingsKind = "notifications" | "exact" | "restChannel" | "lockChannel";

export type RestAction = {
  id: string;
  type: "open" | "extend";
  accountId: string;
  workoutId: string;
  startedAt?: number;
  sourceSetId?: string;
  until: number;
  previousUntil?: number;
  /** All exact predecessors since the last durable bridge acknowledgement. */
  previousDeadlines?: number[];
  exerciseId?: string;
  setId?: string;
};

export type RestTimerState = {
  supported: boolean;
  enabled: boolean;
  permission: boolean;
  exact: boolean;
  action: RestAction | null;
  channel?: "android" | "web-push" | "web-local";
  pushSubscribed?: boolean;
  lockSetsSupported?: boolean;
  hasLockEvents?: boolean;
  lockActive?: boolean;
  cardOpen?: LockCardOpen | null;
  notificationsAllowed?: boolean;
  restChannelEnabled?: boolean;
  lockChannelEnabled?: boolean;
  restSound?: boolean;
  restVibration?: boolean;
};

export type RestTimerCommand = {
  inWorkout?: boolean;
  startedAt?: number;
  sourceSetId?: string;
  accountId: string;
  workoutId: string;
  until: number | null;
  exerciseId?: string;
  setId?: string;
  exerciseName?: string;
};

export interface RestTimerBridge {
  getState(accountId?: string): Promise<RestTimerState>;
  requestPermission?(): Promise<void>;
  enable(): Promise<RestTimerState>;
  disable(): Promise<RestTimerState>;
  clearSession?(accountId: string, discardEvents?: boolean): Promise<void>;
  sync(command: RestTimerCommand): Promise<void>;
  syncLockSets?(plan: LockScreenPlan): Promise<{ blocked: boolean }>;
  getLockSetEvents?(scope: { accountId: string }): Promise<{ events: LockScreenCompletion[] }>;
  acknowledgeLockSets?(scope: { accountId: string; ids: string[] }): Promise<void>;
  clearLockSets?(scope: LockSetScope): Promise<void>;
  acknowledge(input: { id: string }): Promise<void>;
  openSettings(input: { kind: RestSettingsKind }): Promise<void>;
  test?: () => Promise<{ delivered: boolean; channel: string }>;
  addListener(event: "action", listener: () => void): Promise<PluginListenerHandle>;
}

const bridge = registerPlugin<RestTimerBridge>("RestTimer");
const WEB_PREF_KEY = "tyaga_web_rest_notify";
const pushApi = new ApiClient(undefined, false); // A cancelled push during sign-out must not trigger another sign-out.

type WebTimer = Omit<RestTimerCommand, "until" | "inWorkout"> & { until: number };
type RemoteTimer = WebTimer & { endpoint: string };
type WebActions = Pick<RestTimerState, "action" | "cardOpen" | "hasLockEvents" | "lockActive"> & { lockSetsVersion?: number };
const sameTimer = (current: WebTimer | null, next: WebTimer) =>
  current?.accountId === next.accountId && current.workoutId === next.workoutId && current.until === next.until;

const unavailable: RestTimerState = {
  supported: false, enabled: false, permission: false, exact: false, action: null,
};

function decodeKey(key: string): ArrayBuffer {
  const padding = "=".repeat((4 - key.length % 4) % 4);
  return Uint8Array.from(atob((key + padding).replace(/-/g, "+").replace(/_/g, "/")), (byte) => byte.charCodeAt(0)).buffer;
}

function validKey(subscription: PushSubscription, key: ArrayBuffer): boolean {
  const stored = subscription.options.applicationServerKey;
  if (!stored) return false;
  const expected = new Uint8Array(key);
  const actual = new Uint8Array(stored);
  return expected.length === actual.length && expected.every((byte, index) => byte === actual[index]);
}

class WebRestPushBridge implements RestTimerBridge {
  private owner: string | null = null;
  private pendingAction: RestAction | null = null;
  private listeners = new Set<() => void>();
  private swListenerAttached = false;
  private localJob: number | null = null;
  private localTimer: WebTimer | null = null;
  private pushEndpoint: string | null = null;
  private lastTimer: WebTimer | null = null;
  private remoteTimer: RemoteTimer | null = null;
  private cancelledWorkout: string | null = null;
  private inWorkout = false;

  private supportedBrowser(): boolean {
    return typeof window !== "undefined" && "Notification" in window;
  }

  private enabled(): boolean {
    if (!this.supportedBrowser() || Notification.permission !== "granted") return false;
    try { return localStorage.getItem(WEB_PREF_KEY) === "1"; }
    catch { return false; }
  }

  private setEnabled(enabled: boolean) {
    try { localStorage.setItem(WEB_PREF_KEY, enabled ? "1" : "0"); }
    catch { /* Настройки недоступны в приватном режиме. */ }
  }

  private emitAction(action: RestAction) {
    if (action.accountId !== this.owner) return;
    this.pendingAction = action;
    this.listeners.forEach((fn) => fn());
  }

  private attachSwListener() {
    if (this.swListenerAttached || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    this.swListenerAttached = true;
    navigator.serviceWorker.addEventListener("message", (event) => {
      const data = event.data as { type?: string; action?: RestAction | null; timer?: WebTimer; scheduled?: boolean } | undefined;
      if (data?.type === "TYAGA_LOCK_SET" && data.timer && data.timer.accountId === this.owner && this.enabled()) {
        this.clearLocalTimer();
        this.cancelledWorkout = null;
        this.lastTimer = data.timer;
        this.remoteTimer = data.scheduled && this.pushEndpoint ? { ...data.timer, endpoint: this.pushEndpoint } : null;
        if (!data.scheduled && data.timer.until > Date.now()) this.startLocalTimer(data.timer);
        if (document.visibilityState === "visible") this.listeners.forEach((fn) => fn());
      }
      if (data?.type === "TYAGA_LOCK_OPEN" && document.visibilityState === "visible") this.listeners.forEach((fn) => fn());
      if (data?.type === "TYAGA_REST_ACTION" && data.action) this.emitAction(data.action);
    });
  }

  private async registration(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
    try { return (await navigator.serviceWorker.getRegistration("/")) ?? null; }
    catch { return null; }
  }

  private async worker(): Promise<ServiceWorker | null> {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
    return navigator.serviceWorker.controller ?? (await this.registration())?.active ?? null;
  }

  private async postSwMessage(message: Record<string, unknown>) {
    try { (await this.worker())?.postMessage(message); }
    catch { /* Вкладка без активного service worker. */ }
  }

  private async askWorker<T>(message: Record<string, unknown>, timeoutMs = 9000): Promise<T> {
    const worker = await this.worker();
    if (!worker) throw new Error("Для карточки тренировки нужен активный сервис сайта");
    const channel = new MessageChannel();
    let timeout: number | undefined;
    try {
      return await new Promise<T>((resolve, reject) => {
        timeout = window.setTimeout(() => reject(new Error("Не удалось проверить отметки. Открой сайт ещё раз")), timeoutMs);
        channel.port1.onmessage = ({ data }) => data?.error ? reject(new Error(data.error)) : resolve(data);
        worker.postMessage(message, [channel.port2]);
      });
    } finally {
      window.clearTimeout(timeout);
      channel.port1.close();
      channel.port2.close();
    }
  }

  syncLockSets(plan: LockScreenPlan) {
    if (!this.enabled() || this.owner !== plan.accountId) return this.clearLockSets({ accountId: plan.accountId }).then(() => ({ blocked: false }));
    return this.askWorker<{ blocked: boolean }>({ type: "SYNC_LOCK_SETS", accountId: plan.accountId, plan, push: !!this.pushEndpoint });
  }

  getLockSetEvents(scope: { accountId: string }) {
    return this.askWorker<{ events: LockScreenCompletion[] }>({ type: "GET_LOCK_SETS", ...scope });
  }

  acknowledgeLockSets(input: { accountId: string; ids: string[] }) {
    return this.askWorker<void>({ type: "ACK_LOCK_SETS", ...input });
  }

  clearLockSets(scope: LockSetScope) {
    return this.askWorker<void>({ type: "CLEAR_LOCK_SETS", ...scope });
  }

  private clearLocalTimer() {
    if (this.localJob !== null) window.clearTimeout(this.localJob);
    this.localJob = null;
    this.localTimer = null;
  }

  private startLocalTimer(timer: WebTimer) {
    if (sameTimer(this.localTimer, timer)) {
      this.localTimer = timer;
      return;
    }
    this.clearLocalTimer();
    this.localTimer = timer;
    this.localJob = window.setTimeout(() => {
      const current = this.localTimer;
      this.clearLocalTimer();
      if (!current || !this.enabled() || this.owner !== current.accountId ||
          Date.now() > current.until + 180_000 ||
          (document.visibilityState === "visible" && this.inWorkout)) return;
      void this.showLocalNotification(current);
    }, Math.max(0, timer.until - Date.now()));
  }

  private async showLocalNotification(timer?: WebTimer): Promise<boolean> {
    if (!this.enabled()) return false;
    const title = timer ? "Отдых завершён" : "Тяга · тест уведомлений";
    const body = timer
      ? (timer.exerciseName ? `${timer.exerciseName} · следующий подход` : "Пора к следующему подходу")
      : "Проверка уведомлений, пока вкладка открыта.";
    const tag = timer ? `tyaga-rest-${timer.until}` : "tyaga-rest-test";
    const reg = await this.registration();
    const stillCurrent = () => this.enabled() && (!timer || sameTimer(this.lastTimer, timer));
    if (!stillCurrent()) return false;
    try {
      if (reg?.active) {
        if (timer && (await reg.getNotifications({ tag })).length) return true;
        if (!stillCurrent()) return false;
        await reg.showNotification(title, {
          body, icon: "/icon-192.png", tag,
          data: timer ? { ...timer, url: "/", local: true } : { local: true },
        });
      } else {
        const note = new Notification(title, { body, icon: "/icon-192.png", tag });
        if (timer) note.onclick = () => {
          window.focus();
          this.emitAction({ ...timer, type: "open", id: `web-${Date.now()}` });
          note.close();
        };
      }
      return true;
    } catch { return false; }
  }

  /** A browser subscription alone does not mean the backend supports background delivery. */
  private async connectPush(allowNew: boolean): Promise<string | null> {
    this.pushEndpoint = null;
    if (!this.owner || navigator.onLine === false) return null;
    const registration = await this.registration();
    if (!registration?.active || !("pushManager" in registration)) return null;
    try {
      let sub = await registration.pushManager.getSubscription();
      if (!sub && !allowNew) return null;
      const config = await pushApi.request<{ publicKey: string | null; serverPushSupported: boolean }>("/api/push/vapid-key");
      if (!config.serverPushSupported || !config.publicKey) return null;
      const applicationServerKey = decodeKey(config.publicKey);
      if (sub && !validKey(sub, applicationServerKey)) {
        if (!allowNew) return null;
        await sub.unsubscribe();
        sub = null;
      }
      if (!sub) sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const state = await pushApi.request<{ subscribed: boolean }>("/api/push/subscribe", "PUT", { subscription: sub.toJSON() });
      if (state.subscribed) this.pushEndpoint = sub.endpoint;
      return this.pushEndpoint;
    } catch { return null; }
  }

  async getState(accountId?: string): Promise<RestTimerState> {
    if (!this.supportedBrowser()) return unavailable;
    this.attachSwListener();
    if (accountId && this.owner !== accountId) {
      if (this.owner) await this.clearSession(this.owner, true);
      this.owner = accountId;
    }
    const enabled = this.enabled();
    if (enabled && !this.pushEndpoint) await this.connectPush(false);
    if (!enabled) this.pushEndpoint = null;
    const consent = !!this.owner && lockSetPreference.enabled(this.owner);
    // A missing registration cannot receive taps (e.g. private mode). A registered
    // worker timing out is different: never overwrite a potentially unread receipt.
    const messages = this.owner && await this.worker() ? await this.askWorker<WebActions>({ type: "GET_REST_ACTION", accountId: this.owner }, consent ? 9000 : 800)
      .catch((error) => { if (consent) throw error; return null; }) : null;
    const action = this.pendingAction ?? (messages?.action?.accountId === this.owner ? messages.action : null);
    const maxActions = (Notification as typeof Notification & { maxActions?: number }).maxActions ?? 0;
    if (action) this.pendingAction = action;
    return {
      supported: true,
      enabled,
      permission: Notification.permission === "granted",
      exact: !!this.pushEndpoint,
      action,
      channel: this.pushEndpoint ? "web-push" : "web-local",
      pushSubscribed: !!this.pushEndpoint,
      lockSetsSupported: messages?.lockSetsVersion === 1 && (maxActions > 0 || !!messages.hasLockEvents || !!messages.lockActive),
      lockChannelEnabled: maxActions > 0,
      cardOpen: messages?.cardOpen,
      hasLockEvents: messages?.hasLockEvents,
      lockActive: messages?.lockActive,
    };
  }

  async requestPermission(): Promise<void> {
    if (!this.supportedBrowser()) throw new Error("Браузер не поддерживает уведомления.");
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Уведомления не разрешены в браузере.");
  }

  async enable(): Promise<RestTimerState> {
    this.setEnabled(true);
    if (this.owner) await this.postSwMessage({ type: "SET_WORKOUT_STATE", accountId: this.owner, inWorkout: this.inWorkout });
    await this.connectPush(true);
    return this.getState();
  }

  private async cancelTimer(accountId: string, workoutId?: string) {
    const scope = this.lastTimer?.workoutId ?? (workoutId || undefined);
    const endpoint = this.remoteTimer?.endpoint ?? this.pushEndpoint;
    const key = `${accountId}:${scope ?? ""}`;
    this.clearLocalTimer();
    this.lastTimer = null;
    this.remoteTimer = null;
    if (this.cancelledWorkout === key) return;
    await this.postSwMessage({ type: "CANCEL_REST", accountId, workoutId: scope, inWorkout: this.inWorkout });
    if (!endpoint || navigator.onLine === false) return;
    try {
      await pushApi.request("/api/push/rest-timer", "DELETE", { endpoint, workoutId: scope });
      this.cancelledWorkout = key;
    } catch { /* The inactive service worker timer is cancelled locally; retry on reconnect. */ }
  }

  private async disconnect(accountId: string, authenticated: boolean, discardEvents = false) {
    this.setEnabled(false);
    this.clearLocalTimer();
    this.pendingAction = null;
    await this.postSwMessage({ type: "CLEAR_REST_SESSION", accountId, discardEvents });
    if (authenticated) await this.cancelTimer(accountId);
    this.pushEndpoint = null;
    this.remoteTimer = null;
    this.lastTimer = null;
    this.cancelledWorkout = null;
    try {
      const sub = await (await this.registration())?.pushManager?.getSubscription();
      if (sub) {
        if (authenticated) await pushApi.request("/api/push/unsubscribe", "POST", { endpoint: sub.endpoint }).catch(() => undefined);
        await sub.unsubscribe();
      }
    } catch { /* Разрешение или подписка могли уже исчезнуть. */ }
  }

  async disable(): Promise<RestTimerState> {
    if (this.owner) await this.disconnect(this.owner, true);
    else this.setEnabled(false);
    return this.getState();
  }

  async clearSession(accountId: string, discardEvents = false): Promise<void> {
    if (this.owner && this.owner !== accountId) return;
    await this.disconnect(accountId, false, discardEvents);
    this.owner = null;
  }

  async sync(command: RestTimerCommand): Promise<void> {
    if (!this.supportedBrowser() || command.accountId !== this.owner) return;
    this.inWorkout = !!command.inWorkout;
    const { until, workoutId, accountId, exerciseId, setId, exerciseName } = command;
    if (!this.enabled()) {
      if (this.lastTimer) await this.cancelTimer(accountId, workoutId);
      return;
    }
    await this.postSwMessage({ type: "SET_WORKOUT_STATE", accountId, inWorkout: this.inWorkout });
    if (until === null || !workoutId) {
      if (this.lastTimer || this.pushEndpoint) await this.cancelTimer(accountId, workoutId);
      return;
    }
    const timer = { accountId, workoutId, until, exerciseId, setId, exerciseName };
    // Do not cancel an already scheduled rest just because its deadline has passed.
    // The device or push provider may still be delivering its notification.
    if (until <= Date.now() || sameTimer(this.remoteTimer, timer)) return;

    const previous = this.lastTimer;
    this.lastTimer = timer;
    this.cancelledWorkout = null;
    this.startLocalTimer(timer);
    if (previous && !sameTimer(previous, timer)) {
      await this.postSwMessage({ type: "CANCEL_REST", accountId, workoutId: previous.workoutId, until: previous.until, inWorkout: this.inWorkout });
    }
    const endpoint = this.pushEndpoint ?? await this.connectPush(false);
    if (!endpoint || until <= Date.now()) return;
    try {
      const result = await pushApi.request<{ serverScheduled: boolean }>("/api/push/rest-timer", "PUT", { ...timer, endpoint });
      if (!result.serverScheduled) throw new Error("Сервер не подтвердил таймер");
      this.remoteTimer = { ...timer, endpoint };
      this.clearLocalTimer();
      await this.postSwMessage({ type: "SCHEDULE_REST", timer, inWorkout: this.inWorkout, serverScheduled: true });
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 503)) this.pushEndpoint = null;
      throw new Error("Фоновый push не запланирован. Оставь вкладку открытой для сигнала.", { cause: error });
    }
  }

  async test(): Promise<{ delivered: boolean; channel: string }> {
    if (!this.enabled()) throw new Error("Сначала включи уведомления.");
    if (this.pushEndpoint) {
      const response = await pushApi.request<{ sent: number }>("/api/push/test", "POST", { endpoint: this.pushEndpoint });
      if (!response.sent) throw new Error("Тестовый push не отправлен. Подключи фоновые уведомления заново.");
      return { delivered: true, channel: "web-push" };
    }
    return { delivered: await this.showLocalNotification(), channel: "web-local" };
  }

  async acknowledge({ id }: { id: string }): Promise<void> {
    if (this.pendingAction?.id === id) this.pendingAction = null;
    await this.postSwMessage({ type: "ACK_REST_ACTION", id });
  }

  async openSettings(): Promise<void> {
    throw new Error("Разрешение можно изменить в настройках сайта в браузере.");
  }

  async addListener(_event: "action", listener: () => void): Promise<PluginListenerHandle> {
    this.attachSwListener();
    this.listeners.add(listener);
    return { remove: async () => { this.listeners.delete(listener); } };
  }
}

const defaultWebBridge = new WebRestPushBridge();

/** Serialized bridge writes prevent a slow old schedule from replacing a newer pause/cancellation. */
export class RestTimerService {
  private queue: Promise<unknown> = Promise.resolve();
  private sequence = 0;

  constructor(
    private native: RestTimerBridge = bridge,
    private available = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android",
    private web: RestTimerBridge = defaultWebBridge,
  ) {}

  private activeBridge(): RestTimerBridge {
    return this.available() ? this.native : this.web;
  }

  supported() {
    return this.available() || (typeof window !== "undefined" && "Notification" in window);
  }

  private run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.queue.then(action, action);
    this.queue = result.catch(() => undefined);
    return result;
  }

  read(accountId?: string) {
    return this.run(() => this.available() ? this.native.getState() : this.web.getState(accountId));
  }

  enable() {
    const target = this.activeBridge();
    // Start the web permission prompt inside the tap, not after queued network work.
    const permission = this.available() ? undefined : this.web.requestPermission?.();
    void permission?.catch(() => undefined);
    return this.run(async () => {
      await permission;
      return target.enable();
    });
  }

  disable() {
    ++this.sequence;
    return this.run(() => this.activeBridge().disable());
  }

  clearSession(accountId: string, discardEvents = false) {
    ++this.sequence;
    return this.run(async () => {
      if (!this.available()) return this.web.clearSession?.(accountId, discardEvents);
      if ((await this.native.getState()).lockSetsSupported) {
        await this.native.clearLockSets!({ accountId, discardEvents });
      }
      await this.native.sync({ accountId, workoutId: "", until: null });
    });
  }

  // The Android receiver and the site worker implement the same durable outbox.
  lockEvents(accountId: string) {
    return this.run(() => this.activeBridge().getLockSetEvents!({ accountId }));
  }

  publishLockSets(plan: LockScreenPlan) {
    return this.run(() => this.activeBridge().syncLockSets!(plan));
  }

  acknowledgeLockSets(accountId: string, ids: string[]) {
    return this.run(() => this.activeBridge().acknowledgeLockSets!({ accountId, ids }));
  }

  clearLockSets(scope: LockSetScope) {
    return this.run(() => this.activeBridge().clearLockSets!(scope));
  }

  sync(command: RestTimerCommand) {
    const sequence = ++this.sequence;
    return this.run(async () => {
      if (sequence === this.sequence) await this.activeBridge().sync(command);
    });
  }

  sendTest() {
    return this.run(async () => {
      const target = this.activeBridge();
      if (target.test) return target.test();
      return { delivered: false, channel: "unsupported" };
    });
  }

  acknowledge(id: string) {
    return this.run(() => this.activeBridge().acknowledge({ id }));
  }

  openSettings(kind: RestSettingsKind) {
    return this.activeBridge().openSettings({ kind });
  }

  listen(action: () => void) {
    return this.activeBridge().addListener("action", action);
  }
}

export const restTimerService = new RestTimerService();
