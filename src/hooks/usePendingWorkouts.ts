import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PendingWorkouts, type PendingItem } from "../domain/PendingWorkouts";
import { offlineSnapshot } from "../lib/offlineSnapshot";
import { api, ApiError } from "../services/ApiClient";
import type { Workout } from "../lib/types";

const RETRY_MS = 30000;
const OTHER_TAB_GRACE_MS = 1000;

/**
 * Очередь отправки завершённых тренировок: уходит при возвращении связи (`online`), при возврате в
 * приложение, после успешной загрузки данных и раз в полминуты, пока очередь не пуста.
 */
export function usePendingWorkouts(
  accountId: string,
  onSent: (workout: Workout) => void,
  notify: (text: string) => void,
) {
  const queue = useMemo(() => new PendingWorkouts(undefined, accountId), [accountId]);
  const [items, setItems] = useState<PendingItem[]>(() => queue.list());
  const sync = useCallback(() => setItems(queue.list()), [queue]);
  const activeQueue = useRef<PendingWorkouts | null>(null);
  const busy = useRef(false);
  const queuedElsewhere = useRef(false);
  const callbacks = useRef({ onSent, notify });
  callbacks.current = { onSent, notify };

  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    activeQueue.current = queue;
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === PendingWorkouts.key(accountId)) {
        queuedElsewhere.current = event.newValue !== null;
        sync();
      }
    };
    window.addEventListener("storage", changed);
    return () => {
      activeQueue.current = null;
      window.removeEventListener("storage", changed);
    };
  }, [accountId, queue, sync]);

  const flush = useCallback(async (manual = false) => {
    if (busy.current || activeQueue.current !== queue) return;
    busy.current = true;
    try {
      // busy защищает только эту вкладку. Читаем общую очередь уже под блокировкой,
      // чтобы две вкладки не отправили один и тот же PUT при восстановлении связи.
      const current = () => activeQueue.current === queue && offlineSnapshot.session()?.id === accountId;
      const send = () => queue.send(
        async (workout) => {
          // Пока отправляли предыдущую запись, в другом окне могли сменить аккаунт.
          if (!current()) throw new ApiError("Войди снова", 401, {});
          return (await api<{ workout: Workout }>("/api/workouts", "PUT", workout)).workout;
        },
        (workout) => { if (current()) callbacks.current.onSent(workout); }, manual,
      );
      const result = navigator.locks
        ? await navigator.locks.request(PendingWorkouts.key(accountId), { ifAvailable: true }, (lock) => lock ? send() : null)
        : await send();
      if (!result || !current()) return;
      const { sent, storageError } = result;
      setStorageError(storageError);
      if (sent) callbacks.current.notify(sent === 1 ? "Тренировка отправлена" : `Отправлено тренировок: ${sent}`);
    } finally {
      busy.current = false;
      if (activeQueue.current === queue) sync();
    }
  }, [accountId, queue, sync]);

  const count = items.filter((i) => !i.error && !i.conflict).length;
  useEffect(() => {
    if (!count) return;
    const retry = () => void flush();
    // Первой повторяет отправку вкладка, завершившая тренировку. Если её уже
    // закрыли, другая подхватит запись, не дожидаясь очередного интервала.
    let fallback: number | undefined;
    const online = () => {
      window.clearTimeout(fallback);
      if (queuedElsewhere.current) fallback = window.setTimeout(retry, OTHER_TAB_GRACE_MS);
      else retry();
    };
    const visible = () => { if (!document.hidden) retry(); };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => { if (!document.hidden) retry(); }, RETRY_MS);
    return () => {
      window.removeEventListener("online", online);
      window.clearTimeout(fallback);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
    };
  }, [count, flush]);

  const enqueue = useCallback((workout: Workout) => {
    const saved = queue.add(workout);
    if (saved) queuedElsewhere.current = false;
    sync();
    return saved;
  }, [queue, sync]);

  return { items, storageError, ids: useMemo(() => new Set(items.map((i) => i.workout.id)), [items]), enqueue, flush, queue, sync };
}
