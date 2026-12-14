import type {
  NutritionCheckinRecord,
  NutritionState,
  NutritionStore,
} from "../domain/AdaptiveNutritionEngine";
import type { ApiClient } from "./ApiClient";
import { cloudAwareClient } from "./CloudApiClient";

type SyncMeta = {
  pending: boolean;
  pendingCheckins?: NutritionCheckinRecord[];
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
    private readonly client: Pick<ApiClient, "request"> = cloudAwareClient(accountId),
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
        pendingCheckins: Array.isArray(parsed.pendingCheckins) ? parsed.pendingCheckins : [],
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
    const meta = this.readMeta();
    return meta.pending || !!meta.pendingCheckins?.length;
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
      if (res.accountId !== this.accountId || NutritionSync.writeSeq.get(this.accountId) !== seq)
        return { ok: false, updatedAt: null };
      this.writeMeta({ ...this.readMeta(), pending: false, updatedAt: res.updatedAt });
      // Repeat only unsent snapshots. Do not send an obsolete profile along with them.
      for (const checkin of this.readMeta().pendingCheckins ?? []) {
        if (NutritionSync.writeSeq.get(this.accountId) !== seq || !await this.sendCheckin(checkin, seq))
          return { ok: false, updatedAt: null };
      }
      return { ok: true, updatedAt: res.updatedAt };
    } catch {
      return { ok: false, updatedAt: null };
    }
  }

  async pull(store: NutritionStore, fallbackTodayIso: string): Promise<NutritionPullResult> {
    const localRaw = store.readRaw(fallbackTodayIso);
    const meta = this.readMeta();
    const seq = NutritionSync.writeSeq.get(this.accountId);
    try {
      const remote = await this.client.request<{
        accountId: string;
        state: NutritionState | null;
        updatedAt: number | null;
      }>("/api/nutrition");

      if (remote.accountId !== this.accountId || seq !== NutritionSync.writeSeq.get(this.accountId)) {
        return { status: "local", state: localRaw, pushedLocal: false };
      }

      if ((meta.pending || meta.pendingCheckins?.length) && localRaw) {
        const pushed = await this.push(localRaw);
        return {
          status: pushed.ok ? "synced" : "local",
          state: localRaw,
          pushedLocal: pushed.ok,
        };
      }

      if (remote.state) {
        const saved = store.save(remote.state);
        this.writeMeta({ ...meta, pending: false, updatedAt: remote.updatedAt ?? Date.now() });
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
    const seq = NutritionSync.writeSeq.get(this.accountId);
    try {
      const res = await this.client.request<{
        accountId: string;
        checkins: NutritionCheckinRecord[];
      }>("/api/nutrition/checkins");
      if (res.accountId === this.accountId && Array.isArray(res.checkins) && seq === NutritionSync.writeSeq.get(this.accountId)) {
        // A cloud list is paginated. An absent date is not a deletion of a local snapshot.
        const byDate = new Map(this.readLocalCheckins().map((entry) => [entry.checkinDate, entry]));
        for (const entry of [...res.checkins, ...(this.readMeta().pendingCheckins ?? [])]) byDate.set(entry.checkinDate, entry);
        return this.writeLocalCheckins([...byDate.values()]);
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
    const seq = (NutritionSync.writeSeq.get(this.accountId) ?? 0) + 1;
    NutritionSync.writeSeq.set(this.accountId, seq);
    const snapshot = { ...checkin, createdAt: checkin.createdAt ?? Date.now() };
    const add = (list: NutritionCheckinRecord[]) => [snapshot, ...list.filter((c) => c.checkinDate !== snapshot.checkinDate)];
    const meta = this.readMeta();
    this.writeMeta({ ...meta, pending: true, pendingCheckins: add(meta.pendingCheckins ?? []) });
    this.writeLocalCheckins(add(this.readLocalCheckins()));
    const ok = await this.sendCheckin(snapshot, seq, currentState);
    return { ok, checkins: this.readLocalCheckins() };
  }

  private async sendCheckin(checkin: NutritionCheckinRecord, seq: number, state?: NutritionState): Promise<boolean> {
    try {
      const res = await this.client.request<{ accountId: string; checkin: NutritionCheckinRecord }>(
        "/api/nutrition/checkins", "POST", { accountId: this.accountId, checkin, state },
      );
      if (res.accountId !== this.accountId || res.checkin.checkinDate !== checkin.checkinDate ||
          NutritionSync.writeSeq.get(this.accountId) !== seq) return false;
      const meta = this.readMeta();
      this.writeMeta({
        pending: state ? false : meta.pending,
        pendingCheckins: meta.pendingCheckins?.filter((c) => c.checkinDate !== checkin.checkinDate),
        updatedAt: res.checkin.createdAt ?? Date.now(),
      });
      this.writeLocalCheckins([res.checkin, ...this.readLocalCheckins().filter((c) => c.checkinDate !== checkin.checkinDate)]);
      return true;
    } catch { return false; }
  }
}
