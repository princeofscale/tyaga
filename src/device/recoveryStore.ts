import { openArchive } from "../domain/JournalArchive";

// Private Android-only restore points. They do not replace a copy outside the app.
const database = "tyaga-recovery";
const storeName = "backups";
const slots = 3;
export type RecoveryInfo = {
  id: string; at: number; day: string; count: number; parts: number; draft: boolean; beforeRestore: boolean;
};

function transaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, result: (value: T) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error("Закрой другое окно журнала и повтори.")); };
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      if (blocked) request.transaction?.abort();
      else request.result.createObjectStore(storeName);
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      try {
        const tx = db.transaction(storeName, mode, { durability: "strict" });
        let value: T;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error ?? new Error("Хранилище копий недоступно."));
        work(tx.objectStore(storeName), v => { value = v; });
      } catch (e) { reject(e); } finally { db.close(); }
    };
  });
}

/** Do not read another profile's documents when diagnosing a missing journal. */
export async function hasRecoveryCopies(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  if (indexedDB.databases && !(await indexedDB.databases()).some(db => db.name === database)) return false;
  return transaction<boolean>("readonly", (store, done) => {
    const n = store.count();
    n.onsuccess = () => done(n.result > 0);
  });
}

export function recoveryList(owner: string) {
  return transaction<RecoveryInfo[]>("readonly", (store, done) => {
    const rows = store.get(owner);
    rows.onsuccess = () => done(rows.result ?? []);
  });
}

export async function readRecovery(owner: string, id: string, index: number) {
  const text = await transaction<string>("readonly", (store, done) => {
    const file = store.get([owner, id, index]);
    file.onsuccess = () => done(file.result);
  });
  if (!text || !(await openArchive(text)).verified) throw new Error("Копия недоступна. Выбери другую дату.");
  return text;
}

export async function saveRecovery(owner: string, meta: Omit<RecoveryInfo, "id" | "parts">, files: string[]) {
  if (!owner || !files.length) throw new Error("Не указан журнал для сохранения копии.");
  for (const file of files) {
    if (!(await openArchive(file)).verified) throw new Error("Не удалось проверить копию.");
  }
  const info: RecoveryInfo = { ...meta, id: crypto.randomUUID(), parts: files.length };
  // The index, parts and eviction share a transaction. A quota error preserves every old point.
  await transaction<void>("readwrite", store => {
    const current = store.get(owner);
    current.onsuccess = () => {
      const prior: RecoveryInfo[] = current.result ?? [];
      if (!meta.beforeRestore && prior.some(p => !p.beforeRestore && p.at > meta.at)) return;
      const candidates = [info, ...prior.filter(p => !meta.beforeRestore || !p.beforeRestore)].sort((a, b) => b.at - a.at);
      const days = new Set<string>();
      const keep = candidates.filter(p => {
        const key = p.beforeRestore ? "restore" : p.day;
        if (days.has(key) || (!p.beforeRestore && days.size - Number(days.has("restore")) >= slots)) return false;
        days.add(key);
        return true;
      });
      for (const prev of prior) {
        if (!keep.includes(prev)) for (let i = 0; i < prev.parts; i++) store.delete([owner, prev.id, i]);
      }
      files.forEach((text, i) => store.put(text, [owner, info.id, i]));
      store.put(keep, owner);
    };
  });
  window.dispatchEvent(new Event("tyaga:recovery"));
}
