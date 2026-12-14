import { useEffect, useState } from "react";

// Only paints stop in the background. Elapsed time and rest deadlines are
// derived from absolute timestamps, never the number of callback invocations.
function visibleInterval(sync: () => void, step: number) {
  let id: number | undefined;
  const refresh = () => {
    window.clearInterval(id);
    if (document.visibilityState === "visible") {
      sync();
      id = window.setInterval(sync, step);
    }
  };
  refresh();
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("focus", refresh);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("focus", refresh);
  };
}

/**
 * Текущее время для интерфейса. Пока `active`, компонент перерисовывается каждые `step` мс
 * (обратный отсчёт отдыха); иначе — только вместе с остальными обновлениями, но время всегда свежее.
 */
export function useNow(active: boolean, step = 1000) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return;
    return visibleInterval(() => tick((n) => n + 1), step);
  }, [active, step]);
  return Date.now();
}

/**
 * Живой объект Date для расчёта недавней нагрузки и смены суток:
 * обновляется по интервалу и сразу при возврате вкладки в фокус.
 */
export function useLiveClock(stepMs = 60_000, enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    return visibleInterval(() => setNow(new Date()), stepMs);
  }, [stepMs, enabled]);
  return now;
}

/**
 * Счётчик ревизии для клиентских хранилищ (localStorage), обновляющийся при
 * custom window-событиях (например, смена профиля биомеханики или болей).
 */
export function useStorageRevision(events: readonly string[]): number {
  const [rev, setRev] = useState(0);
  const key = events.join("|");
  useEffect(() => {
    const list = key ? key.split("|") : [];
    if (!list.length) return;
    const bump = () => setRev((n) => n + 1);
    for (const ev of list) window.addEventListener(ev, bump);
    return () => {
      for (const ev of list) window.removeEventListener(ev, bump);
    };
  }, [key]);
  return rev;
}
