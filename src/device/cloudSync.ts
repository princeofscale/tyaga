import { apiClient } from "../services/ApiClient";
import { cloudOrigin, JournalCloud, type CloudMode, type CloudStatus } from "./JournalCloud";

export type { CloudState, CloudStatus } from "./JournalCloud";
export const CLOUD_URL = cloudOrigin(import.meta.env?.VITE_CLOUD_URL ?? "");
const notify = (name: string) => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(name));
};
const journal = new JournalCloud({
  url: CLOUD_URL,
  storage: () => localStorage,
  local: apiClient,
  fetch: (input, init) => fetch(input, init),
  notify,
});

export const cloudState = () => journal.state();
export const weightCacheBinding = (accountId: string) => journal.cachedEmail(accountId);
const failed = new Set<string>();
let sectionToken: string | undefined;
export function reportCloudSection(path: string, error: boolean) {
  const token = cloudState()?.token;
  if (!token) return;
  if (sectionToken !== token) failed.clear();
  sectionToken = token;
  if (failed.has(path) === error) return;
  if (error) failed.add(path);
  else failed.delete(path);
  notify("tyaga:cloud");
}
export function cloudStatus(): CloudStatus {
  const status = journal.status();
  if (status.kind !== "synced" || !failed.size || sectionToken !== cloudState()?.token) return status;
  const sections = [failed.has("/api/preferences") && "настройки", failed.has("/api/nutrition") && "питание",
    failed.has("/api/nutrition/checkins") && "снимки питания"].filter(Boolean).join(", ");
  return { ...status, kind: "error", message: `Журнал синхронизирован. Не удалось обновить: ${sections}.` };
}
export const syncCloud = () => journal.sync();
export const disconnectCloud = () => journal.disconnect();
export const connectCloud = (mode: CloudMode, email: string, password: string, displayName: string, recoveryCode?: string, onCode?: (code: string) => void) =>
  journal.connect(mode, email, password, displayName, recoveryCode, onCode);

async function retryNutrition() {
  const state = cloudState();
  if (!state) return;
  const { accountId, token } = state;
  try {
    const needsRetry = token === sectionToken && (failed.has("/api/nutrition") || failed.has("/api/nutrition/checkins"));
    const meta = JSON.parse(localStorage.getItem(`tyaga-nutrition-sync-v5:${accountId}`) ?? "null");
    if (!needsRetry && !meta?.pending && !meta?.pendingCheckins?.length) return;
    // Avoid loading the nutrition engine on ordinary journal syncs or users without nutrition data.
    const [{ NutritionSync }, { NutritionStore }, { localDate }] = await Promise.all([
      import("../services/NutritionSync"), import("../domain/AdaptiveNutritionEngine"), import("../lib/calendar"),
    ]);
    if (cloudState()?.token !== token) return;
    const syncer = new NutritionSync(accountId);
    await syncer.pull(new NutritionStore(accountId), localDate());
    if (needsRetry && cloudState()?.token === token && !syncer.hasPending()) await syncer.listCheckins();
  } catch {
    if (cloudState()?.token === token) reportCloudSection("/api/nutrition", true);
  }
}

/** Sync on launch, a few seconds after local edits, on reconnect and on resume. */
export function startCloudSync() {
  if (!CLOUD_URL) return;
  window.addEventListener("tyaga:cloud-sync-complete", () => void retryNutrition());
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener("tyaga:local-change", () => {
    journal.markLocalChange();
    clearTimeout(timer);
    timer = setTimeout(() => void syncCloud(), 3000);
  });
  window.addEventListener("online", () => void syncCloud());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncCloud();
  });
  void syncCloud();
}
