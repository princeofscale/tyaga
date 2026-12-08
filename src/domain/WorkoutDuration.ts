import { BackdatedWorkout } from "./BackdatedWorkout";
import { checkpointDraft, elapsedMs, workoutClockGapExceeded, type Draft } from "../lib/draft";

export type DurationReview = {
  kind: "review";
  source: "last-set" | "estimate" | "unknown";
  minutes: number | null;
  clockMinutes: number | null;
};

type FinishDuration = { kind: "ready"; minutes: number } | DurationReview;
const MINUTE = 60_000;

export class WorkoutDuration {
  static readonly MAX_MINUTES = 1440;
  private static readonly INACTIVITY_MS = 60 * MINUTE;
  private static readonly LEGACY_REVIEW_MS = 120 * MINUTE;

  static isValid(minutes: number | null | undefined): minutes is number {
    return typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0 && minutes <= this.MAX_MINUTES;
  }

  static isRetro(draft: Draft, zone: string | undefined, now = Date.now()) {
    return !draft.editing && (draft.retro === true || BackdatedWorkout.isBackdated(draft, zone, new Date(now)));
  }

  static estimateFromSets(draft: Draft): number | null {
    let minutes = 0;
    for (const { sets } of draft.workout.exercises) {
      for (const set of sets) if (set.done) minutes += set.warmup ? 1.5 : 3;
    }
    return minutes > 0 ? Math.max(10, Math.min(this.MAX_MINUTES, Math.round(minutes))) : null;
  }

  static markCompletedSet(draft: Draft, setId: string, now: number, exerciseId?: string): Draft {
    if (draft.editing || draft.retro || now < draft.startedAt) return draft;
    const timed = checkpointDraft(draft, now);
    return { ...timed, lastCompletedSet: { setId, ...(exerciseId ? { exerciseId } : {}), at: now, elapsedMs: timed.clock.elapsedMs } };
  }

  static resolve(draft: Draft, zone: string | undefined, now = Date.now()): FinishDuration {
    if (draft.manualDuration || draft.editing) {
      return this.isValid(draft.workout.duration)
        ? { kind: "ready", minutes: draft.workout.duration }
        : { kind: "review", source: "unknown", minutes: null, clockMinutes: null };
    }
    if (this.isRetro(draft, zone, now)) {
      const minutes = this.estimateFromSets(draft);
      return { kind: "review", source: minutes !== null ? "estimate" : "unknown", minutes, clockMinutes: null };
    }
    const elapsed = elapsedMs(draft, now);
    const clockMinutes = elapsed > 0 ? Math.max(1, Math.round(elapsed / MINUTE)) : null;
    const recorded = draft.lastCompletedSet;
    // Removing or unchecking a tracked set makes that timestamp unusable. Old drafts have no timestamp.
    const last = recorded && recorded.at >= draft.startedAt && recorded.at <= now &&
      recorded.elapsedMs >= 0 && recorded.elapsedMs <= elapsed && recorded.elapsedMs <= recorded.at - draft.startedAt &&
      draft.workout.exercises.some(({ sets }) => sets.some((s) => s.id === recorded.setId && s.done))
      ? recorded : null;
    const wasInterrupted = draft.clock.interrupted || workoutClockGapExceeded(draft, now);
    const restoredWithoutPause = draft.restored && !draft.clock.pausedByUser;
    const mayIncludeIdle = draft.clock.runningSince !== null || restoredWithoutPause || wasInterrupted;
    const needsReview = wasInterrupted || (mayIncludeIdle && (
      last ? now - last.at >= this.INACTIVITY_MS : now - draft.startedAt >= this.LEGACY_REVIEW_MS
    )) || (clockMinutes !== null && clockMinutes > this.MAX_MINUTES);
    if (!needsReview) return { kind: "ready", minutes: clockMinutes ?? 1 };
    const lastMinutes = last ? Math.max(1, Math.round(last.elapsedMs / MINUTE)) : null;
    const minutes = this.isValid(lastMinutes) ? lastMinutes : null;
    return { kind: "review", source: minutes !== null ? "last-set" : "unknown", minutes, clockMinutes };
  }
}
