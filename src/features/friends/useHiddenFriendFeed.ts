import { useCallback, useMemo, useSyncExternalStore } from "react";

const prefix = "tyaga-muted-friend-feed:";
const changed = "tyaga:muted-friend-feed-change";

function read(key: string | null): string | null {
  try {
    return key ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function decode(raw: string | null): Set<string> {
  try {
    const ids: unknown = raw && JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id.length > 0) : []);
  } catch {
    return new Set();
  }
}

/** Local display preference only. Scope by both owner of this journal and cloud Friends account. */
export function useHiddenFriendFeed(accountId: string, friendsAccountId?: string) {
  // DeviceAccountData recognizes the journal ID immediately after the prefix.
  const key = friendsAccountId ? `${prefix}${accountId}:${encodeURIComponent(friendsAccountId)}` : null;
  const subscribe = useCallback((notify: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) notify();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(changed, notify);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(changed, notify);
    };
  }, [key]);
  const snapshot = useSyncExternalStore(subscribe, () => read(key), () => null);
  const hidden = useMemo(() => decode(snapshot), [snapshot]);

  const setHidden = (athleteId: string, hide: boolean) => {
    if (!key) return false;
    try {
      // Read the latest write, including changes in another open tab.
      const ids = decode(localStorage.getItem(key));
      if (hide) ids.add(athleteId);
      else ids.delete(athleteId);
      if (ids.size) localStorage.setItem(key, JSON.stringify([...ids]));
      else localStorage.removeItem(key);
      window.dispatchEvent(new Event(changed));
      return true;
    } catch {
      return false;
    }
  };

  return { hidden, setHidden };
}
