import { useEffect, useMemo, useRef, useState } from "react";
import { CLOUD_URL, cloudState } from "../device/cloudSync";
import { BackdatedWorkout } from "../domain/BackdatedWorkout";
import { FriendsService } from "../domain/FriendsService";
import type { Draft } from "../lib/draft";
import { friendsApi } from "../services/FriendsApi";

const FOCUS_DEBOUNCE_MS = 1500;
const HEARTBEAT_MS = 2 * 60 * 1000;
const isDevice = () => import.meta.env.MODE === "device";
const cloudTokenFor = (accountId: string) => {
  const state = isDevice() ? cloudState() : null;
  return state && (!state.accountId || state.accountId === accountId) ? state.token : null;
};

/** Publishes a short-lived workout status from the tab controlling the live journal. */
export function useFriendPresence(
  accountId: string,
  draft: Draft | null,
  timeZone: string | undefined,
  releasedId: string | null,
  demo: boolean,
  ownsDraft = true,
) {
  const [cloudToken, setCloudToken] = useState(() => cloudTokenFor(accountId));
  useEffect(() => {
    if (!isDevice()) return;
    const update = () => setCloudToken(cloudTokenFor(accountId));
    update();
    window.addEventListener("tyaga:cloud", update);
    return () => window.removeEventListener("tyaga:cloud", update);
  }, [accountId]);

  const canPublish = ownsDraft && !demo && (!isDevice() || !!(CLOUD_URL && cloudToken));
  const focus = canPublish && draft && !draft.editing && !draft.retro && !draft.restored &&
    draft.workout.id !== releasedId && !BackdatedWorkout.isBackdated(draft, timeZone)
    ? FriendsService.liveMovement(draft.workout, draft.restFocus)
    : null;
  const sender = useMemo(() => ({
    accountId,
    cloudToken,
    queue: Promise.resolve(),
    focus: null as string | null,
    needsClear: false,
  }), [accountId, cloudToken]);
  const current = useRef({ sender, canPublish, focus });
  current.current = { sender, canPublish, focus };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!canPublish) {
      // A follower must not clear the new owner's status during a tab handoff.
      sender.focus = null;
      sender.needsClear = false;
      return;
    }

    const publish = () => {
      // Queue finish/abort behind any in-flight heartbeat and drop obsolete work.
      sender.queue = sender.queue.then(async () => {
        if (!mounted.current || current.current.sender !== sender || !current.current.canPublish ||
            current.current.focus !== focus || navigator.onLine === false ||
            (isDevice() && cloudTokenFor(sender.accountId) !== sender.cloudToken)) return;
        if (focus === null && !sender.needsClear) return;
        if (focus !== null) sender.needsClear = true;
        await friendsApi.request("/api/friends/status", "PUT", {
          inGym: focus !== null,
          focus: focus ?? "",
          source: "workout",
        });
        if (focus === null) sender.needsClear = false;
      }).catch(() => {
        // Network errors must not block a workout; retry on visibility/online.
      });
    };
    const previous = sender.focus;
    sender.focus = focus;
    let debounce: number | undefined;
    if (previous === null || focus === null) publish();
    else if (previous !== focus) debounce = window.setTimeout(publish, FOCUS_DEBOUNCE_MS);

    const publishVisible = () => {
      if (document.visibilityState === "visible") publish();
    };
    const heartbeat = focus !== null ? window.setInterval(publishVisible, HEARTBEAT_MS) : undefined;
    document.addEventListener("visibilitychange", publishVisible);
    window.addEventListener("online", publishVisible);
    return () => {
      window.clearTimeout(debounce);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", publishVisible);
      window.removeEventListener("online", publishVisible);
    };
  }, [canPublish, focus, sender]);
}
