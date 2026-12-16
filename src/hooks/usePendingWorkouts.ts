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
  const queuedHere = useRef(false);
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
      // Read storage *inside* the lock: another tab may already have sent this account’s queue.
      const send = () => queue.send(
        async (workout) => (await api<{ workout: Workout }>("/api/workouts", "PUT", workout)).workout,
        (workout) => callbacks.current.onSent(workout), manual,
      );
      const { sent, storageError } = navigator.locks
        ? await navigator.locks.request(PendingWorkouts.key(accountId), send)
        : await send();
      setStorageError(storageError);
      if (sent) callbacks.current.notify(sent === 1 ? "Тренировка отправлена" : `Отправлено тренировок: ${sent}`);
    } finally {
      busy.current = false;
      sync();
    }
  }, [accountId, queue, sync]);

  const count = items.filter((i) => !i.error && !i.conflict).length;
  useEffect(() => {
    if (!count) {
      queuedHere.current = false;
      return;
    }
    // Prefer the tab that just queued the workout. The rest can take over if it closed.
    let fallback: number | undefined;
    const retry = () => {
      window.clearTimeout(fallback);
      if (queuedHere.current) void flush();
      else fallback = window.setTimeout(() => void flush(), 500);
    };
    const visible = () => { if (!document.hidden) retry(); };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => { if (!document.hidden) retry(); }, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(timer);
      window.clearTimeout(fallback);
    };
  }, [count, flush]);

  const enqueue = useCallback((workout: Workout) => {
    const saved = queue.add(workout);
    if (saved) queuedHere.current = true;
    sync();
    return saved;
  }, [queue, sync]);

  return { items, storageError, ids: useMemo(() => new Set(items.map((i) => i.workout.id)), [items]), enqueue, flush, queue, sync };
}
