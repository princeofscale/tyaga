import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import type { LiveFriends } from "../domain/FriendsService";
import { useNow } from "../lib/useNow";
import { friendsApi } from "../services/FriendsApi";

/** No feed, local cache or journal data. Expire each lease against the server clock. */
export default function TrainingFriends({
  onAthlete,
}: {
  onAthlete: (id: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<
    (LiveFriends & { received: number }) | null
  >(null);
  const reduced = useReducedMotion();
  const now = useNow(!!snapshot?.friends.length, 5000);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden || !navigator.onLine) return;
      pending = true;
      try {
        const data = await friendsApi.request<LiveFriends>(
          "/api/friends?presence=1",
          "GET",
          undefined,
          signal,
        );
        if (!signal.aborted && Array.isArray(data.friends))
          setSnapshot({ ...data, received: Date.now() });
      } catch {
        if (!signal.aborted) setSnapshot(null);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, []);
  if (!snapshot) return null;
  const current = snapshot.serverTime + Math.max(0, now - snapshot.received);
  const active = snapshot.friends.filter(
    (friend) => friend.activeUntil > current,
  );
  if (!active.length) return null;
  return (
    <m.section
      className="today-friends"
      aria-labelledby="training-friends-title"
      initial={reduced ? false : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <h2 id="training-friends-title">
        <i aria-hidden="true" />
        Сейчас в зале <span>{active.length}</span>
      </h2>
      <div>
        {active.map((friend) => (
          <button
            type="button"
            key={friend.id}
            onClick={() => onAthlete(friend.id)}
          >
            <span className="training-initial" aria-hidden="true">
              {Array.from(friend.displayName)[0]?.toUpperCase()}
            </span>
            <span>
              <b>{friend.displayName}</b>
              <small>
                {[friend.focus, friend.gym].filter(Boolean).join(" · ") ||
                  "Тренируется сейчас"}
              </small>
            </span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        ))}
      </div>
    </m.section>
  );
}
