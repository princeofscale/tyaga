import { useCallback, useEffect, useRef, useState } from "react";
import { LockScreenWorkout, type LockScreenOptions } from "../domain/LockScreenWorkout";
import type { Draft } from "../lib/draft";
import { lockSetPreference, restTimerService, type RestTimerState } from "../services/RestTimerService";
import { receiveLockSets, type CommitWorkoutDraft } from "../services/receiveLockSets";

type Input = {
  accountId: string; draft: Draft | null; owner: boolean; loaded: boolean; durable: boolean;
  timer: RestTimerState | null; options: LockScreenOptions; commit: CommitWorkoutDraft;
  warn: (message: string) => void;
};

// Do not contact a worker on every keystroke or block saving for web users who never opted in.
function hasLockSession(timer: RestTimerState | null, accountId: string) {
  return lockSetPreference.enabled(accountId) || !!(timer?.lockSetsSupported &&
    (!timer.channel?.startsWith("web-") || timer.hasLockEvents || timer.lockActive));
}

/** A published plan is never authoritative: receive taps before replacing it or finishing the workout. */
export function useLockScreenSets(input: Input) {
  const { accountId, draft, owner, loaded, durable, timer, options, commit } = input;
  const latest = useRef(input);
  latest.current = input;
  const queue = useRef(Promise.resolve<unknown>(undefined));
  const frozen = useRef(false);
  const [revision, refresh] = useState(0);
  const [error, setError] = useState("");
  const enqueue = useCallback(<T,>(task: () => Promise<T>) => {
    const result = queue.current.then(task, task);
    queue.current = result.catch(() => undefined);
    return result;
  }, []);
  const reject = useCallback((count: number) => latest.current.warn(
    `Не применены отметки с экрана блокировки: ${count}. Данные подхода изменились. Проверь тренировку.`,
  ), []);

  // useRestNotifications refreshes timer on app resume, permission changes and native action callbacks.
  useEffect(() => {
    if (!timer?.lockSetsSupported || !loaded || !owner) return;
    if (!hasLockSession(timer, accountId)) return;
    let live = true;
    const current = () => live && !frozen.current && latest.current.owner && latest.current.loaded && latest.current.accountId === accountId;
    void enqueue(async () => {
      if (!current() || (draft && document.visibilityState === "hidden")) return;
      if (draft) {
        if (await receiveLockSets(restTimerService, accountId, commit, current, reject)) {
          // commitExternal triggers a render; only a plan built from that new draft may replace the native cursor.
          if (current()) setError("");
          return;
        }
      }
      if (!current()) return;
      const canPublish = timer.enabled && (timer.notificationsAllowed ?? timer.permission) && timer.lockChannelEnabled !== false;
      if (draft && lockSetPreference.enabled(accountId)) {
        const plan = durable && canPublish
          ? LockScreenWorkout.plan(draft, accountId, { ...options, includeWaiting: true }) : null;
        // Empty steps revoke only the button, not the running rest after the final prepared set.
        const snapshot = plan ?? { accountId, workoutId: draft.workout.id, startedAt: draft.startedAt, expiresAt: Date.now(), steps: [] };
        // A tap may have arrived after getLockSetEvents. Native never overwrites an unacknowledged cursor.
        const { blocked } = await restTimerService.publishLockSets(snapshot);
        if (blocked && current()) refresh((n) => n + 1);
      } else {
        await restTimerService.clearLockSets({ accountId, ...(draft ? { workoutId: draft.workout.id, startedAt: draft.startedAt, keepRest: true } : {}) });
      }
      if (current()) setError("");
    }).catch((e) => { if (current()) setError(e instanceof Error ? e.message : "Не удалось обновить подход на экране блокировки"); });
    return () => { live = false; };
  }, [accountId, draft, owner, loaded, durable, timer, options, commit, enqueue, reject, revision]);

  const finish = async (save: () => Promise<void>) => {
    if (frozen.current) return;
    if (!draft || !hasLockSession(timer, accountId)) return save();
    frozen.current = true;
    try {
      const unchanged = () => latest.current.owner && latest.current.accountId === accountId && latest.current.draft?.workout === draft.workout && latest.current.draft.startedAt === draft.startedAt;
      const safe = await enqueue(async () => {
        if (!unchanged()) return false;
        const capable = timer?.lockSetsSupported ?? (await restTimerService.read(accountId)).lockSetsSupported;
        if (!capable) return true;
        // Disarm first: a tap that wins the native race is now durably in the outbox; later taps are stale.
        await restTimerService.clearLockSets({ accountId, workoutId: draft.workout.id, startedAt: draft.startedAt });
        if (!unchanged()) return false;
        return !await receiveLockSets(restTimerService, accountId, commit, unchanged, reject) && unchanged();
      });
      if (safe && unchanged()) await save();
      else latest.current.warn("Черновик обновился. Проверь отмеченные подходы и нажми «Завершить» ещё раз.");
    } catch (e) {
      latest.current.warn(e instanceof Error ? e.message : "Не удалось проверить отметки с экрана блокировки");
    } finally {
      frozen.current = false;
      refresh((n) => n + 1);
    }
  };
  return { error, finish };
}
