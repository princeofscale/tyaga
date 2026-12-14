type JournalStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Preference and nutrition stores normally tolerate private mode. During a restore,
 * a swallowed quota error must not be reported or synced as a successful write. */
export function checkedJournalStorage<T>(work: (storage: JournalStorage) => T, target: JournalStorage = localStorage): T {
  let failed = false;
  const storage: JournalStorage = {
    getItem(key) {
      try { return target.getItem(key); }
      catch { failed = true; return null; }
    },
    setItem(key, value) {
      if (failed) return;
      try {
        target.setItem(key, value);
        if (target.getItem(key) !== value) failed = true;
      } catch { failed = true; }
    },
    removeItem(key) {
      if (failed) return;
      try {
        target.removeItem(key);
        if (target.getItem(key) !== null) failed = true;
      } catch { failed = true; }
    },
  };
  const result = work(storage);
  if (failed) throw new Error("Не удалось подтвердить сохранение локальных данных. Проверь свободное место и доступ к хранилищу.");
  return result;
}
