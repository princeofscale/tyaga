import { LockScreenWorkout, type LockScreenCompletion } from "../domain/LockScreenWorkout";
import type { Draft } from "../lib/draft";

export type CommitWorkoutDraft = (change: (current: Draft) => Draft) => boolean;
type Outbox = {
  lockEvents(accountId: string): Promise<{ events: LockScreenCompletion[] }>;
  acknowledgeLockSets(accountId: string, ids: string[]): Promise<void>;
};

/** Android can be killed between any two awaits. Never acknowledge before a durable owner write. */
export async function receiveLockSets(outbox: Outbox, accountId: string, commit: CommitWorkoutDraft,
  stillOwner: () => boolean, reportRejected: (count: number) => void): Promise<boolean> {
  const { events } = await outbox.lockEvents(accountId);
  const mine = events.filter((event) => event.accountId === accountId);
  if (!mine.length || !stillOwner()) return false;
  let rejected = 0;
  const saved = commit((current) => {
    const result = LockScreenWorkout.applyResult(current, accountId, mine);
    rejected = result.rejectedIds.length;
    return result.draft ?? current;
  });
  if (!saved) throw new Error("Не удалось записать подходы в черновик. Отметки остались на телефоне; открой тренировку снова.");
  if (rejected) reportRejected(rejected);
  await outbox.acknowledgeLockSets(accountId, mine.map((event) => event.id));
  return true;
}
