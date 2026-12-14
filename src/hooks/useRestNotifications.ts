import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Draft } from "../lib/draft";
import { entryName } from "../lib/model";
import { restTimerService, type RestTimerState } from "../services/RestTimerService";
import { LockScreenWorkout } from "../domain/LockScreenWorkout";
import { RestTimerAction } from "../domain/RestTimerAction";
import { receiveLockSets, type CommitWorkoutDraft } from "../services/receiveLockSets";

export function useRestNotifications(
  accountId: string,
  draft: Draft | null,
  setDraft: Dispatch<SetStateAction<Draft | null>>,
  open: () => void,
  inWorkout: boolean,
  ownsDraft: boolean,
  commit: CommitWorkoutDraft,
  warn: (text: string) => void,
  loaded = true,
) {
  const session = loaded && ownsDraft ? JSON.stringify([accountId, draft?.workout.id, draft?.startedAt]) : null;
  const [readySession, setReadySession] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [timerState, setTimerState] = useState<RestTimerState | null>(null);
  const [focus, setFocus] = useState<{ exerciseId: string; setId: string; id: string } | null>(null);
  const latest = useRef({ open, warn, draft, session });
  latest.current = { open, warn, draft, session };
  useEffect(() => {
    if (!loaded) return;
    let alive = true, generation = 0;
    const read = async () => {
      const request = ++generation;
      const current = () => alive && request === generation && latest.current.session === session;
      setReadySession(null);
      try {
        const state = await restTimerService.read(ownsDraft ? accountId : undefined);
        if (!current()) return;
        const action = state.action?.accountId === accountId ? state.action : null;
        const card = state.cardOpen?.accountId === accountId ? state.cardOpen : null;
        // An empty transition render is not a request to cancel a still-unread native action.
        const pending = state.lockSetsSupported && state.hasLockEvents;
        if (state.lockSetsSupported && (action || card || pending) && (!latest.current.draft || document.visibilityState === "hidden")) return;
        // A worker can record multiple sets while the browser is suspended. Restore its deadline
        // before syncing a stale null timer, even if nobody tapped the body of the notification.
        if (state.lockSetsSupported && ownsDraft && latest.current.draft && (pending || action || card)) {
          await receiveLockSets(restTimerService, accountId, commit, current, () => latest.current.warn("Подход изменился — проверь отметку с экрана блокировки."));
          if (!current()) return;
        }
        if (ownsDraft && latest.current.draft && (action || card)) {
          const result: { matched: boolean; card: ReturnType<typeof LockScreenWorkout.cardTarget> } = { matched: false, card: null };
          if (state.lockSetsSupported) {
            const saved = commit((d) => {
              result.matched = !!action && RestTimerAction.matches(d, accountId, action);
              const next = action ? RestTimerAction.apply(d, accountId, action) ?? d : d;
              if (card) result.card = LockScreenWorkout.cardTarget(next, accountId, card);
              return next;
            });
            if (!saved) throw new Error("Не удалось записать действие таймера в черновик");
          } else if (action) {
            result.matched = RestTimerAction.matches(latest.current.draft, accountId, action);
            if (result.matched) setDraft((d) => RestTimerAction.apply(d, accountId, action));
          }
          if (result.card) {
            latest.current.open();
            setFocus(result.card.focus);
          } else if (result.matched && action?.type === "open") {
            latest.current.open();
            setFocus(action.exerciseId && action.setId ? { exerciseId: action.exerciseId, setId: action.setId, id: action.id } : null);
          }
          if (action) await restTimerService.acknowledge(action.id);
          if (card && current()) await restTimerService.acknowledge(card.id);
        }
        if (current()) { setTimerState(state); setError(""); setReadySession(session); }
      } catch (e) {
        // Never sync an unhydrated snapshot over a native action after a read or persistence failure.
        if (current()) setError(e instanceof Error ? e.message : "Не удалось прочитать таймер телефона");
      }
    };
    const visible = () => {
      if (document.visibilityState === "visible") void read();
    };
    void read();
    const listener = restTimerService.listen(() => void read());
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    window.addEventListener("tyaga:rest-settings", visible);
    navigator.serviceWorker?.addEventListener("controllerchange", visible);
    return () => {
      alive = false;
      ++generation;
      void listener.then((h) => h.remove()).catch(() => {});
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
      window.removeEventListener("tyaga:rest-settings", visible);
      navigator.serviceWorker?.removeEventListener("controllerchange", visible);
    };
  }, [accountId, ownsDraft, setDraft, commit, loaded, session]);
  const workoutId = draft?.workout.id ?? "";
  const startedAt = draft?.startedAt;
  const sourceSetId = draft?.restSourceSetId;
  const until = draft && !draft.editing && draft.pausedRest === null ? draft.restUntil : null;
  const exerciseId = draft?.restFocus?.exerciseId;
  const setId = draft?.restFocus?.setId;
  const focusExercise = exerciseId ? draft?.workout.exercises.find((e) => e.exerciseId === exerciseId) : undefined;
  const exerciseName = focusExercise ? entryName(focusExercise) : undefined;
  useEffect(() => {
    if (!session || readySession !== session || !timerState?.supported) return;
    void restTimerService.sync({ inWorkout, accountId, workoutId, startedAt, sourceSetId, until, exerciseId, setId, exerciseName })
      .then(() => setError(""))
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось включить уведомление отдыха"));
  }, [session, readySession, timerState, inWorkout, accountId, workoutId, startedAt, sourceSetId, until, exerciseId, setId, exerciseName]);
  return { focus: inWorkout ? focus : null, error, state: session && readySession !== session ? null : timerState };
}
