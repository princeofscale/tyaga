import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PendingWorkouts, type PendingItem } from "../domain/PendingWorkouts";
import { api } from "../services/ApiClient";
import type { Workout } from "../lib/types";

const RETRY_MS = 30000;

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
  const busy = useRef(false);
  const callbacks = useRef({ onSent, notify });
  callbacks.current = { onSent, notify };

  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === PendingWorkouts.key(accountId)) sync();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [accountId, sync]);

  const flush = useCallback(async (manual = false) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { sent, storageError } = await queue.send(
        async (workout) => (await api<{ workout: Workout }>("/api/workouts", "PUT", workout)).workout,
        (workout) => callbacks.current.onSent(workout), manual,
      );
      setStorageError(storageError);
      if (sent) callbacks.current.notify(sent === 1 ? "Тренировка отправлена" : `Отправлено тренировок: ${sent}`);
    } finally {
      busy.current = false;
      sync();
    }
  }, [queue, sync]);

  const count = items.filter((i) => !i.error && !i.conflict).length;
  useEffect(() => {
    if (!count) return;
    const retry = () => void flush();
    const visible = () => { if (!document.hidden) retry(); };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => { if (!document.hidden) retry(); }, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
    };
  }, [count, flush]);

  const enqueue = useCallback((workout: Workout) => {
    const saved = queue.add(workout);
    sync();
    return saved;
  }, [queue, sync]);

  return { items, storageError, ids: useMemo(() => new Set(items.map((i) => i.workout.id)), [items]), enqueue, flush, queue, sync };
}
