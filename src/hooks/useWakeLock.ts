import { useEffect, useState } from "react";

type WakeLockSentinelLike = {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

/** Own a single screen lock, even when the OS resumes a tab during an outstanding request. */
export function startWakeLockSession(
  page: EventTarget & { readonly visibilityState: DocumentVisibilityState },
  request: () => Promise<WakeLockSentinelLike>,
  setActive: (active: boolean) => void,
) {
  let sentinel: WakeLockSentinelLike | null = null;
  let pending: Promise<WakeLockSentinelLike> | null = null;
  const release = () => {
    pending = null;
    const current = sentinel;
    sentinel = null;
    setActive(false);
    if (current && !current.released) void current.release().catch(() => {});
  };
  const acquire = async () => {
    if (pending || (sentinel && !sentinel.released)) return;
    let attempt: Promise<WakeLockSentinelLike> | null = null;
    try {
      attempt = pending = request();
      const lock = await attempt;
      if (pending !== attempt || page.visibilityState !== "visible" || lock.released) {
        if (!lock.released) void lock.release().catch(() => {});
        return;
      }
      sentinel = lock;
      setActive(true);
      lock.addEventListener?.("release", () => {
        if (sentinel === lock) {
          sentinel = null;
          setActive(false);
        }
      });
    } catch {
      if (pending === attempt) setActive(false);
    } finally {
      if (pending === attempt) pending = null;
    }
  };
  const onVisibility = () => {
    if (page.visibilityState === "visible") void acquire();
    else release();
  };
  page.addEventListener("visibilitychange", onVisibility);
  onVisibility();
  return () => {
    page.removeEventListener("visibilitychange", onVisibility);
    release();
  };
}

/**
 * Опциональный Screen Wake Lock для активной тренировки в PWA:
 * не превращает страницу в фоновый сервис, но удерживает экран включённым,
 * пока тренировка открыта на переднем плане, и переподключается при возврате вкладки.
 */
export function useWakeLock(enabled: boolean) {
  const supported =
    typeof navigator !== "undefined" &&
    typeof (navigator as NavigatorWithWakeLock).wakeLock?.request === "function";
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!supported || !enabled) return;
    return startWakeLockSession(document, () => navigator.wakeLock.request("screen"), setActive);
  }, [enabled, supported]);

  return { supported, active };
}
