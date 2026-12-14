import { useEffect, useEffectEvent } from "react";

/** Recheck access after returning to a profile and while it stays on screen. */
export function useProfileRefresh(
  id: string | null,
  load: (signal: AbortSignal) => Promise<void>,
  revision = 0,
) {
  const fetchLatest = useEffectEvent(load);
  useEffect(() => {
    if (!id) return;
    let controller: AbortController | undefined;
    function refresh() {
      if (document.hidden) return;
      controller?.abort();
      controller = new AbortController();
      void fetchLatest(controller.signal);
    }
    refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [id, revision]);
}
