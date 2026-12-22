type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/**
 * Всё личное, что приложение держит в браузере (localStorage) и локальной базе устройства (IndexedDB):
 * черновик тренировки, кэш журнала веса, сведения о последнем импорте, ключи операций импорта,
 * офлайн-копия профиля и данных, а также `tyaga-cloud` (токен облачной синхронизации).
 * Настройки оформления, звука и режима зала (`tyaga_theme_accent`, `tyaga_sound_muted`,
 * `tyaga_workout_view_mode`, `tyaga_wake_lock`) личными не считаются и сохраняются при выходе.
 * Карточку подходов и её очередь в Cache Storage очищает сервис уведомлений
 * через CLEAR_REST_SESSION. Это не часть общего кэша оболочки.
 */
export class DeviceAccountData {
  /** Ключи, у которых после префикса стоит id аккаунта. */
  private static readonly perAccount = [
    "tyaga-lock-sets:", "tyaga-draft-account:", "tyaga-bodyweight-sync:", "tyaga-bodyweight-bound:", "tyaga-bodyweight-goal:",
    "tyaga-bodyweight:", "tyaga-last-import:", "tyaga-offline:data:", "tyaga-offline-mutations:", "tyaga-pending-workouts:", "tyaga-deload:", "tyaga-live-finished:",
    "tyaga-nutrition-v5:", "tyaga-nutrition-sync-v5:", "tyaga-nutrition-checkins-v5:", "tyaga-avoid-exercises:", "tyaga-joint-pain-logs-v3:", "tyaga-biomechanics-profile-v1:",
    "tyaga-dots-sex-v1:", "tyaga-lift-targets-v1:", "tyaga-series-goals-v1:", "tyaga-supplements:", "tyaga-exercise-notes-v1:",
    "tyaga-gym-inventory-v1:", "tyaga-prefs-sync-v1:", "tyaga-body-measurements-v1:", "tyaga-muted-friend-feed:",
  ];
  private static readonly legacyUnscoped = [
    "tyaga-gym-inventory-v1",
    "tyaga-joint-pain-logs-v3",
    "tyaga-biomechanics-profile-v1",
    "tyaga-dots-sex-v1",
    "tyaga-lift-targets-v1",
  ];

  /** Strict boot scan: an unreadable store is not an empty installation. */
  static installation(store: Pick<Storage, "length" | "key">) {
    const shared: string[] = [];
    const owners = new Set<string>();
    const count = store.length;
    for (let i = 0; i < count; i++) {
      const key = store.key(i);
      if (key === null) throw new Error("Хранилище изменилось во время запуска");
      const prefix = this.perAccount.find(p => key.startsWith(p));
      if (prefix) owners.add(key.slice(prefix.length).split(":")[0]);
      else if (this.legacyUnscoped.includes(key) || key === "tyaga-draft-v1" || key === "tyaga-offline:session" ||
        key === "tyaga-cloud" || key === "tyaga-cloud-owner-v1" || key.startsWith("tyaga-import-run:")) shared.push(key);
    }
    if (store.length !== count) throw new Error("Хранилище изменилось во время запуска");
    return { shared, owners };
  }

  constructor(private storage: () => Store | null = () => (typeof localStorage === "undefined" ? null : localStorage)) {}

  private keys(): string[] {
    try {
      const store = this.storage();
      if (!store) return [];
      return Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => !!k);
    } catch { return []; }
  }
  private remove(keys: string[]) {
    try { const store = this.storage(); for (const key of keys) store?.removeItem(key); } catch { /* хранилище недоступно */ }
    return keys;
  }

  /** Выход из аккаунта: стирает всё личное в localStorage (включая tyaga-cloud) и базу IndexedDB tyaga-device. */
  wipe() {
    const removed = this.remove(this.keys().filter((k) => k.startsWith("tyaga-")));
    try {
      if (typeof indexedDB !== "undefined" && typeof indexedDB.deleteDatabase === "function") {
        indexedDB.deleteDatabase("tyaga-device");
      }
    } catch {
      /* IndexedDB недоступна в приватном режиме или тестовом окружении */
    }
    return removed;
  }

  /**
   * Сессия истекла: стираются копии, которые сервер отдаст заново (офлайн-копия, кэш журнала веса,
   * сведения об импорте). Начатая тренировка и очередь отправки остаются: это ещё не сохранённая работа,
   * её стирает только выход из аккаунта (с предупреждением) или вход под другим аккаунтом.
   */
  wipeCaches() {
    const caches = ["tyaga-offline:", "tyaga-bodyweight", "tyaga-last-import:", "tyaga-import-run:"];
    return this.remove(this.keys().filter((k) => caches.some((p) => k.startsWith(p))));
  }

  /** Вошёл другой аккаунт: данные прежних аккаунтов на этом устройстве стираются, свои остаются. */
  purgeOthers(accountId: string) {
    return this.remove(this.keys().filter((k) => {
      if (DeviceAccountData.legacyUnscoped.includes(k)) return true;
      const prefix = DeviceAccountData.perAccount.find((p) => k.startsWith(p));
      return !!prefix && k.slice(prefix.length).split(":")[0] !== accountId;
    }));
  }
}
export const deviceAccountData = new DeviceAccountData();
