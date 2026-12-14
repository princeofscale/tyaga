import type { Database } from "sql.js";
import { DeviceAccountData } from "../lib/deviceAccountData";

type Store = Pick<Storage, "getItem" | "removeItem" | "key" | "length">;
export type IsolatedValues = [string, string][];
export type RecoveryPlan = {
  keepDatabase: boolean;
  continue: () => Promise<void>;
};

const changed = "Хранилище изменилось. Повтори запуск.";

/** A local account in SQLite is the authority. Neither an email nor a draft key
 * proves who owns an orphaned journal. Never return their contents to the UI. */
export async function planDeviceStart(
  bytes: Uint8Array | undefined,
  open: (bytes: Uint8Array) => Database,
  store: Store,
  hasCopies: () => Promise<boolean>,
) {
  const { owners, shared } = DeviceAccountData.installation(store);
  if (bytes === undefined) {
    if (!owners.size && !shared.length && !await hasCopies()) return { kind: "new" } as const;
    return { kind: "isolate" } as const;
  }
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength) return { kind: "isolate" } as const;
  let db: Database | undefined;
  let accountId: unknown;
  try {
    db = open(bytes);
    accountId = db.exec("SELECT id FROM accounts WHERE platform_id = 'device'")[0]?.values[0]?.[0];
  } catch {
    // Distinct from an IndexedDB read failure: the bytes were read, but are not a usable journal.
  }
  if (!db || typeof accountId !== "string" || !accountId) {
    db?.close();
    return { kind: "isolate" } as const;
  }
  const conflict = shared.some(key => {
    if (key === "tyaga-offline:session" || key === "tyaga-cloud-owner-v1" || key === "tyaga-cloud") {
      const raw = store.getItem(key);
      if (raw === null) throw new Error(changed);
      try {
        const record = JSON.parse(raw);
        if (key === "tyaga-offline:session") return record?.id !== accountId;
        if (record?.accountId) return record.accountId !== accountId;
      } catch { return true; }
    }
    // Unscoped legacy data must not be shown to another journal by a fallback reader.
    return [...owners].some(id => id !== accountId);
  });
  return { kind: conflict ? "separate-shared" as const : "existing" as const, db };
}

/** Only after explicit confirmation. Per-account keys stay in place, inaccessible
 * to the new random ID. Shared keys move into a private, durable IndexedDB record
 * before any removal; an interrupted handoff can be retried without data loss. */
export async function isolateSharedValues(store: Store, archive: (values: IsolatedValues) => Promise<void>) {
  const { shared } = DeviceAccountData.installation(store);
  const values: IsolatedValues = shared.map(key => {
    const value = store.getItem(key);
    if (value === null) throw new Error(changed);
    return [key, value];
  });
  await archive(values);
  for (const [key, value] of values) {
    if (store.getItem(key) !== value) throw new Error(changed);
    store.removeItem(key);
  }
  if (DeviceAccountData.installation(store).shared.length) throw new Error(changed);
}
