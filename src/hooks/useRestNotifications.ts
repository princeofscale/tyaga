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
export function useRestNotifications(
  accountId: string,
  draft: Draft | null,
  setDraft: Dispatch<SetStateAction<Draft | null>>,
  open: () => void,
  inWorkout: boolean,
  ownsDraft: boolean,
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
        setTimerState(state);
        const action = state.action;
        if (ownsDraft && action?.accountId === accountId) {
          if (RestTimerAction.matches(draftRef.current, accountId, action)) {
            setDraft((d) => RestTimerAction.apply(d, accountId, action));
            if (action.type === "open") {
              openRef.current();
              if (action.exerciseId && action.setId) {
                setFocus({ exerciseId: action.exerciseId, setId: action.setId, id: action.id });
              }
            }
          }
          await restTimerService.acknowledge(action.id);
        }
        if (alive && request === generation) setError("");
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
  }, [accountId, ownsDraft, setDraft]);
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
