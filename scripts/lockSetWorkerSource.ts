/** Runs inside the generated worker, serialized with rest pushes/cancellations by queueRest.
 * One durable Cache.put advances the cursor AND records the tap. Unlike cosmetic rest
 * metadata, acknowledgements may never fall back to the worker's volatile memory. */
export const lockSetWorkerSource = `
const LOCK_RECORD = "/__tyaga_lock_sets_v1";
const LOCK_TAG = "tyaga-live-workout";
const LOCK_IDLE = 30 * 60 * 1000;
const lockId = () => "set-" + Date.now() + "-" + Math.random().toString(36).slice(2);
const lockMatches = (p, scope) => !!p && p.accountId === scope.accountId &&
  (!scope.workoutId || p.workoutId === scope.workoutId) && (scope.startedAt == null || p.startedAt === scope.startedAt);

async function lockRecord() {
  const stored = await (await caches.open(REST_META_CACHE)).match(LOCK_RECORD);
  return stored ? stored.json() : { events: [] };
}
async function saveLock(record) {
  const cache = await caches.open(REST_META_CACHE);
  if (!record.plan && !record.open && !record.events.length) await cache.delete(LOCK_RECORD);
  else await cache.put(LOCK_RECORD, new Response(JSON.stringify(record)));
}
async function hideLock() {
  for (const n of await self.registration.getNotifications({ tag: LOCK_TAG })) n.close();
}
async function displayLock(p, noSignal = false) {
  const step = p.steps[0];
  const resting = p.restUntil > Date.now();
  const end = resting ? new Intl.DateTimeFormat("ru-RU", { timeStyle: "medium" }).format(p.restUntil) : "";
  const title = step?.label || (p.waiting ? "Тренировка идёт" : "Подход записан");
  const body = [step?.detail || (p.waiting ? "Заполни подход в Тяге" : "Продолжить в Тяге"),
    resting && ("Отдых до " + end + (noSignal ? " · без гарантии сигнала" : ""))].filter(Boolean).join(" · ");
  const existing = await self.registration.getNotifications({ tag: LOCK_TAG });
  if (existing.some(n => n.data?.token === p.token && n.body === body && n.title === title)) return;
  await self.registration.showNotification(title, {
    body, icon: "/icon-192.png", tag: LOCK_TAG, silent: true, requireInteraction: true,
    data: { kind: "lock-set", token: p.token },
    actions: step ? [{ action: "complete", title: "Подход выполнен" }] : [],
  });
}
async function clearLock(scope, record) {
  record ??= await lockRecord();
  const active = lockMatches(record.plan, scope);
  const open = lockMatches(record.open, scope);
  if (active) delete record.plan;
  if (open) delete record.open;
  if (scope.discardEvents) record.events = record.events.filter(e => !lockMatches(e, scope));
  if (active || open || scope.discardEvents) await saveLock(record);
  if (active) await hideLock();
}
async function lockCommand(data, state) {
  const record = await lockRecord();
  const events = record.events.filter(e => e.accountId === data.accountId);
  if (data.type === "GET_LOCK_SETS") return { events };
  if (data.type === "ACK_LOCK_SETS") {
    record.events = record.events.filter(e => e.accountId !== data.accountId || !data.ids.includes(e.id));
    await saveLock(record);
    return {};
  }
  if (data.type === "CLEAR_LOCK_SETS") { await clearLock(data, record); return {}; }
  const plan = data.plan;
  if (!plan || !plan.accountId || !plan.workoutId || plan.accountId !== state?.accountId ||
      plan.accountId !== data.accountId || !Number.isSafeInteger(plan.startedAt) || !Number.isSafeInteger(plan.expiresAt) ||
      !Array.isArray(plan.steps) || plan.steps.length > 64 || plan.steps.some(s => !s.setId || !s.signature || !s.label ||
        !s.detail || !Number.isInteger(s.restSeconds) || s.restSeconds < 1 || s.restSeconds > 600)) throw new Error("Invalid workout");
  if (events.length) return { blocked: true };
  const now = Date.now();
  if (plan.expiresAt <= now || plan.startedAt > now || (!plan.steps.length && !plan.waiting)) {
    await clearLock({ accountId: plan.accountId }, record);
    return { blocked: false };
  }
  const old = lockMatches(record.plan, plan) ? record.plan : null;
  const same = old && old.expiresAt > now && JSON.stringify(old.steps) === JSON.stringify(plan.steps);
  const fresh = { ...plan, expiresAt: Math.min(plan.expiresAt, now + LOCK_IDLE), push: !!data.push,
    token: same ? old.token : lockId(), lastTap: old?.lastTap || 0 };
  if (JSON.stringify(record.plan) !== JSON.stringify(fresh)) await saveLock({ ...record, plan: fresh });
  await displayLock(fresh, !fresh.push);
  return { blocked: false };
}

async function lockClick(action, info, at) {
  const state = await readRestMeta(REST_STATE_URL);
  const record = await lockRecord();
  const plan = record.plan;
  if (!plan || !info.token || info.token !== plan.token || plan.accountId !== state?.accountId) return;
  const { accountId, workoutId, startedAt, expiresAt, steps } = plan;
  if (at < startedAt || at >= expiresAt) {
    await clearLock(plan, record);
    if (action !== "complete") return { focus: true, action: null };
    await self.registration.showNotification("Время карточки истекло", {
      tag: LOCK_TAG, icon: "/icon-192.png", body: "Подход не записан. Вернись в тренировку.", data: { kind: "lock-error" },
    });
    return;
  }
  const step = steps[0];
  if (action !== "complete") {
    record.open = { id: lockId(), accountId, workoutId, startedAt, expiresAt, step };
    await saveLock(record);
    return { focus: true, action: null, lockOwner: accountId };
  }
  if (!step || (plan.lastTap && at - plan.lastTap < 1500)) { await displayLock(plan); return; }
  if (record.events.length >= 128) throw new Error("Outbox full");
  record.events.push({ accountId, workoutId, startedAt, step, id: plan.token, completedAt: at });
  plan.steps = steps.slice(1);
  plan.token = lockId();
  plan.lastTap = at;
  plan.expiresAt = at + LOCK_IDLE;
  plan.restUntil = at + step.restSeconds * 1000;
  await saveLock(record);
  const next = plan.steps[0];
  const timer = { accountId, workoutId, until: plan.restUntil, exerciseId: next?.exerciseId, setId: next?.setId };
  await writeRestMeta(REST_STATE_URL, { ...state, timer: { workoutId, until: timer.until, key: restKey(timer) } });
  await closeRestNotifications(n => n.accountId === accountId && validRest(n)).catch(() => {});
  await displayLock(plan, !plan.push).catch(() => {});
  // Network failure never rolls back the stored set or changes the start of rest.
  const scheduled = plan.push && await requestRestPush(timer).catch(() => false);
  if (plan.push && !scheduled) await displayLock(plan, true).catch(() => {});
  for (const client of await restWindows().catch(() => [])) {
    try { client.postMessage({ type: "TYAGA_LOCK_SET", timer, scheduled }); } catch { /* Closed tab: replay on next launch. */ }
  }
}
`;
