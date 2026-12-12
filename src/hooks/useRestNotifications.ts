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
) {
  const [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [timerState, setTimerState] = useState<RestTimerState | null>(null);
  const [focus, setFocus] = useState<{
    exerciseId: string;
    setId: string;
    id: string;
  } | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const warnRef = useRef(warn);
  warnRef.current = warn;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    let alive = true,
      generation = 0;
    const read = async () => {
      const request = ++generation;
      setReady(false);
      try {
        const state = await restTimerService.read(ownsDraft ? accountId : undefined);
        if (!alive || request !== generation) return;
        const action = state.action;
        if (ownsDraft && action?.accountId === accountId) {
          let matched = RestTimerAction.matches(draftRef.current, accountId, action);
          if (state.lockSetsSupported && draftRef.current) {
            // A native set can have created this alarm while the WebView was dead. Replay the set first.
            const current = () => alive && request === generation;
            await receiveLockSets(restTimerService, accountId, commit, current, () => warnRef.current("Подход изменился — проверь отметку с экрана блокировки."));
            if (!current()) return;
            const saved = commit((d) => {
              matched = RestTimerAction.matches(d, accountId, action);
              return RestTimerAction.apply(d, accountId, action) ?? d;
            });
            if (!saved) throw new Error("Не удалось записать действие таймера в черновик");
          } else if (matched) setDraft((d) => RestTimerAction.apply(d, accountId, action));
          if (matched && action.type === "open") {
            openRef.current();
            if (action.exerciseId && action.setId) setFocus({ exerciseId: action.exerciseId, setId: action.setId, id: action.id });
          }
          await restTimerService.acknowledge(action.id);
        }
        if (alive && request === generation) { setTimerState(state); setError(""); }
      } catch (e) {
        if (alive)
          setError(
            e instanceof Error
              ? e.message
              : "Не удалось прочитать таймер телефона",
          );
      } finally {
        if (alive && request === generation) setReady(true);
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
  }, [accountId, ownsDraft, setDraft, commit]);
  const workoutId = draft?.workout.id ?? "";
  const until = draft && !draft.editing && draft.pausedRest === null ? draft.restUntil : null;
  const exerciseId = draft?.restFocus?.exerciseId;
  const setId = draft?.restFocus?.setId;
  const focusExercise = exerciseId ? draft?.workout.exercises.find((e) => e.exerciseId === exerciseId) : undefined;
  const exerciseName = focusExercise ? entryName(focusExercise) : undefined;
  useEffect(() => {
    if (!ready || !timerState?.supported || !ownsDraft) return;
    void restTimerService.sync({ inWorkout, accountId, workoutId, until, exerciseId, setId, exerciseName })
      .then(() => setError(""))
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось включить уведомление отдыха"));
  }, [ready, timerState, ownsDraft, inWorkout, accountId, workoutId, until, exerciseId, setId, exerciseName]);
  return { focus, error, state: timerState };
}
