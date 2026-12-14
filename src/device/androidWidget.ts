import type { Draft } from "../lib/draft";
import type { Workout } from "../lib/types";

export type WidgetInput = {
  accountId: string;
  ready: boolean;
  draft: Draft | null;
  todayPlan: Pick<Workout, "name"> | null;
  today: string;
  timeZone: string;
};

// Deliberately omit the exercise, loads, notes, draft title, etc. The native cache
// needs only the live session key, and either a deadline or today's plan label.
export function widgetSnapshot(input: WidgetInput) {
  const { accountId, ready, draft, todayPlan, today, timeZone } = input;
  const owner = { accountId, ready };
  if (!ready || !accountId) return owner;
  if (!draft) {
    if (!todayPlan) return owner;
    const planName = Array.from(todayPlan.name.replace(/\s+/gu, " ").trim()).slice(0, 72).join("");
    return { ...owner, planName, today, timeZone };
  }
  const session = { ...owner, workoutId: draft.workout.id, startedAt: draft.startedAt };
  if (draft.editing || draft.retro || draft.idleReview) return { ...session, editing: true };
  if (draft.pausedRest !== null) return { ...session, paused: true };
  // The host ticks Chronometer; no JS clocks, intervals or per-second bridge traffic.
  return draft.restUntil === null ? session : { ...session, until: draft.restUntil };
}

export type WidgetActions = {
  blocked?: boolean;
  onBlocked?: () => void;
  onToday: () => void;
  onWorkout: () => void;
  onWeight: () => void;
  onProgress: () => void;
};

type Launch = { id?: string; route?: string };
export interface WidgetBridge {
  sync(snapshot: ReturnType<typeof widgetSnapshot>): Promise<void>;
  addListener(event: "launch", wake: () => void): Promise<{ remove(): Promise<void> }>;
  readLaunch(): Promise<Launch>;
  acknowledgeLaunch(input: { id: string }): Promise<void>;
}

/** Subscribe before peeking: an intent can arrive while the cold WebView is loading.
 * Notifications only wake a serialized read. Acknowledgements are conditional on ID,
 * so a newer tap cannot be removed by completion of an older request. */
export function listenForWidgetLaunch(bridge: WidgetBridge, current: () => WidgetActions | null) {
  let alive = true;
  let reading = false;
  let requested = false;
  let handled: string | undefined;
  const wake = async () => {
    requested = true;
    if (reading || !alive) return;
    reading = true;
    try {
      while (alive && requested) {
        requested = false;
        const { id, route } = await bridge.readLaunch();
        const actions = alive && current();
        if (!actions || typeof id !== "string" || !id) continue;
        if (handled !== id) {
          handled = id;
          if (actions.blocked) actions.onBlocked?.();
          else switch (route) {
            case "today": actions.onToday(); break;
            case "workout": actions.onWorkout(); break;
            case "weight": actions.onWeight(); break;
            case "progress": actions.onProgress(); break;
          }
        }
        await bridge.acknowledgeLaunch({ id });
      }
    } catch { /* Optional bridge may go away on activity recreation. Never block the journal. */ }
    finally { reading = false; }
  };
  const subscription = bridge.addListener("launch", wake);
  void subscription.then(wake).catch(() => {});
  return () => {
    alive = false;
    void subscription.then((handle) => handle.remove()).catch(() => {});
  };
}
