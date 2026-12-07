import type {
  NutritionCheckinRecord,
  NutritionState,
  NutritionStore,
} from "../domain/AdaptiveNutritionEngine";
import type { ApiClient } from "./ApiClient";
import { cloudAwareClient } from "./CloudApiClient";

type SyncMeta = {
  pending: boolean;
  updatedAt: number | null;
};

export type NutritionSyncStatus = "syncing" | "synced" | "local";

export type NutritionPullResult = {
  status: NutritionSyncStatus;
  state: NutritionState | null;
  pushedLocal: boolean;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

/**
 * Coordinates account-scoped Nutrition v5 state between offline localStorage and D1 `/api/nutrition`.
 * Keeps a pending flag on local edits so offline logs are uploaded instead of overwritten on reconnect.
 */
export class NutritionSync {
  private readonly metaKey: string;
  private readonly checkinsKey: string;
  private static writeSeq = new Map<string, number>();

  constructor(
    private readonly accountId: string,
    private readonly client: Pick<ApiClient, "request"> = cloudAwareClient(),
    private readonly adapter?: StorageLike | null,
  ) {
    this.metaKey = `tyaga-nutrition-sync-v5:${accountId}`;
    this.checkinsKey = `tyaga-nutrition-checkins-v5:${accountId}`;
  }

  private get storage(): StorageLike | null {
    return this.adapter !== undefined ? this.adapter : defaultStorage();
  }

  private readMeta(): SyncMeta {
    const store = this.storage;
    if (!store) return { pending: false, updatedAt: null };
    try {
      const raw = store.getItem(this.metaKey);
      if (!raw) return { pending: false, updatedAt: null };
      const parsed = JSON.parse(raw) as Partial<SyncMeta>;
      return {
        pending: Boolean(parsed.pending),
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : null,
      };
    } catch {
      return { pending: false, updatedAt: null };
    }
  }

  private writeMeta(meta: SyncMeta): void {
    const store = this.storage;
    if (!store) return;
    try {
      store.setItem(this.metaKey, JSON.stringify(meta));
    } catch {
      // Ignore storage quota or private mode failures
    }
  }

  markPending(): void {
    const prev = this.readMeta();
    this.writeMeta({ ...prev, pending: true });
  }

  hasPending(): boolean {
    return this.readMeta().pending;
  }

  async push(state: NutritionState): Promise<{ ok: boolean; updatedAt: number | null }> {
    const seq = (NutritionSync.writeSeq.get(this.accountId) ?? 0) + 1;
    NutritionSync.writeSeq.set(this.accountId, seq);
    this.markPending();
    try {
      const res = await this.client.request<{
        accountId: string;
        state: NutritionState;
        updatedAt: number;
      }>("/api/nutrition", "PUT", {
        accountId: this.accountId,
        state,
      });
      if (
        res.accountId === this.accountId &&
        NutritionSync.writeSeq.get(this.accountId) === seq
      ) {
        this.writeMeta({ pending: false, updatedAt: res.updatedAt });
      }
      return { ok: true, updatedAt: res.updatedAt };
    } catch {
      return { ok: false, updatedAt: null };
    }
  }

  async pull(store: NutritionStore, fallbackTodayIso: string): Promise<NutritionPullResult> {
    const localRaw = store.readRaw(fallbackTodayIso);
    const meta = this.readMeta();
    try {
      const remote = await this.client.request<{
        accountId: string;
        state: NutritionState | null;
        updatedAt: number | null;
      }>("/api/nutrition");

      if (remote.accountId !== this.accountId) {
        return { status: "local", state: localRaw, pushedLocal: false };
      }

      if (meta.pending && localRaw) {
        const pushed = await this.push(localRaw);
        return {
          status: pushed.ok ? "synced" : "local",
          state: localRaw,
          pushedLocal: pushed.ok,
        };
      }

      if (remote.state) {
        const saved = store.save(remote.state);
        this.writeMeta({ pending: false, updatedAt: remote.updatedAt ?? Date.now() });
        return { status: "synced", state: saved, pushedLocal: false };
      }

      if (localRaw) {
        const pushed = await this.push(localRaw);
        return {
          status: pushed.ok ? "synced" : "local",
          state: localRaw,
          pushedLocal: pushed.ok,
        };
      }

      return { status: "synced", state: null, pushedLocal: false };
    } catch {
      return { status: "local", state: localRaw, pushedLocal: false };
    }
  }

  readLocalCheckins(): NutritionCheckinRecord[] {
    const store = this.storage;
    if (!store) return [];
    try {
      const raw = store.getItem(this.checkinsKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as NutritionCheckinRecord[]) : [];
    } catch {
      return [];
    }
  }

  private writeLocalCheckins(list: NutritionCheckinRecord[]): NutritionCheckinRecord[] {
    const trimmed = [...list]
      .sort((a, b) => b.checkinDate.localeCompare(a.checkinDate))
      .slice(0, 24);
    const store = this.storage;
    if (store) {
      try {
        store.setItem(this.checkinsKey, JSON.stringify(trimmed));
      } catch {
        // Ignore storage quota or private mode failures
      }
    }
    return trimmed;
  }

  async listCheckins(): Promise<NutritionCheckinRecord[]> {
    try {
      const res = await this.client.request<{
        accountId: string;
        checkins: NutritionCheckinRecord[];
      }>("/api/nutrition/checkins");
      if (res.accountId === this.accountId && Array.isArray(res.checkins)) {
        return this.writeLocalCheckins(res.checkins);
      }
    } catch {
      // Offline fallback uses local cache
    }
    return this.readLocalCheckins();
  }

  async saveCheckin(
    checkin: NutritionCheckinRecord,
    currentState: NutritionState,
  ): Promise<{ ok: boolean; checkins: NutritionCheckinRecord[] }> {
    const nextLocal = this.writeLocalCheckins([
      { ...checkin, createdAt: checkin.createdAt ?? Date.now() },
      ...this.readLocalCheckins().filter((c) => c.checkinDate !== checkin.checkinDate),
    ]);
    try {
      const res = await this.client.request<{
        accountId: string;
        checkin: NutritionCheckinRecord;
      }>("/api/nutrition/checkins", "POST", {
        accountId: this.accountId,
        checkin,
        state: currentState,
      });
      if (res.accountId === this.accountId) {
        this.writeMeta({ pending: false, updatedAt: res.checkin.createdAt ?? Date.now() });
        const synced = this.writeLocalCheckins([
          res.checkin,
          ...nextLocal.filter((c) => c.checkinDate !== res.checkin.checkinDate),
        ]);
        return { ok: true, checkins: synced };
      }
    } catch {
      // Keep cached locally
    }
    return { ok: false, checkins: nextLocal };
  }
}
