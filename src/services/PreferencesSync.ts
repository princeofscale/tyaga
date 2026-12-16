import { UserPreferences, type UserPreferencesPayload } from "../domain/UserPreferences";
import type { ApiClient } from "./ApiClient";
import { cloudAwareClient } from "./CloudApiClient";

type SyncMeta = {
  pending: boolean;
  updatedAt: number | null;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  return typeof localStorage === "undefined" ? null : localStorage;
}

function hasAnyLocalContent(p: UserPreferencesPayload): boolean {
  return (
    Object.keys(p.exerciseNotes).length > 0 ||
    p.supplements.stack.length > 0 ||
    Object.keys(p.supplements.logs).length > 0 ||
    Object.keys(p.liftTargets).length > 0 ||
    p.dotsSex !== "male" ||
    p.longLevers ||
    p.biacromialCm !== null ||
    p.avoidExercises.length > 0 ||
    p.jointPainLogs.length > 0 ||
    p.deloadPlan !== null ||
    p.bodyMeasurements.length > 0 ||
    p.gymInventory.barWeightKg !== 20 ||
    p.gymInventory.minPlateKg !== 1.25
  );
}

/**
 * Coordinates account-scoped UserPreferences between localStorage and D1 `/api/preferences`.
 * Preserves local offline edits until acknowledged by the active cloud or local API endpoint.
 */
export class PreferencesSync {
  private readonly metaKey: string;
  private static writeSeq = new Map<string, number>();

  constructor(
    private readonly accountId: string,
    private readonly client: Pick<ApiClient, "request"> = cloudAwareClient(),
    private readonly adapter?: StorageLike | null,
  ) {
    this.metaKey = `tyaga-prefs-sync-v1:${accountId}`;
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
      // ignore storage errors
    }
  }

  markPending(): void {
    this.writeMeta({ ...this.readMeta(), pending: true });
  }

  hasPending(): boolean {
    return this.readMeta().pending;
  }

  async push(preferences: UserPreferencesPayload): Promise<{ ok: boolean; updatedAt: number | null }> {
    const seq = (PreferencesSync.writeSeq.get(this.accountId) ?? 0) + 1;
    PreferencesSync.writeSeq.set(this.accountId, seq);
    this.markPending();
    try {
      const res = await this.client.request<{
        accountId: string;
        preferences: UserPreferencesPayload;
        updatedAt: number;
      }>("/api/preferences", "PUT", {
        accountId: this.accountId,
        preferences,
      });
      if (
        res.accountId === this.accountId &&
        PreferencesSync.writeSeq.get(this.accountId) === seq
      ) {
        this.writeMeta({ pending: false, updatedAt: res.updatedAt });
      }
      return { ok: true, updatedAt: res.updatedAt };
    } catch {
      return { ok: false, updatedAt: null };
    }
  }

  async pull(applyRemote: (apply: () => void) => void = (apply) => apply()): Promise<{
    synced: boolean;
    preferences: UserPreferencesPayload | null;
    pushedLocal: boolean;
  }> {
    const snapshot = () => UserPreferences.readLocal(this.accountId, this.storage);
    const before = JSON.stringify(snapshot());
    const seq = PreferencesSync.writeSeq.get(this.accountId);
    const newerPushStarted = () => PreferencesSync.writeSeq.get(this.accountId) !== seq;
    try {
      const remote = await this.client.request<{
        accountId: string;
        preferences: UserPreferencesPayload | null;
        updatedAt: number | null;
      }>("/api/preferences");

      const local = snapshot();
      if (newerPushStarted()) {
        return { synced: false, preferences: local, pushedLocal: false };
      }

      const changed = JSON.stringify(local) !== before;
      if (remote.accountId !== this.accountId) {
        if (changed) this.markPending();
        return { synced: false, preferences: local, pushedLocal: false };
      }

      if (changed || this.readMeta().pending) {
        const pushed = await this.push(local);
        return { synced: pushed.ok, preferences: local, pushedLocal: pushed.ok };
      }

      if (remote.preferences) {
        const preferences = remote.preferences;
        applyRemote(() => UserPreferences.writeLocal(this.accountId, preferences, this.storage));
        this.writeMeta({ pending: false, updatedAt: remote.updatedAt ?? Date.now() });
        return { synced: true, preferences: remote.preferences, pushedLocal: false };
      }

      if (hasAnyLocalContent(local)) {
        const pushed = await this.push(local);
        return { synced: pushed.ok, preferences: local, pushedLocal: pushed.ok };
      }

      return { synced: true, preferences: null, pushedLocal: false };
    } catch {
      const local = snapshot();
      if (!newerPushStarted() && JSON.stringify(local) !== before) this.markPending();
      return { synced: false, preferences: local, pushedLocal: false };
    }
  }
}
