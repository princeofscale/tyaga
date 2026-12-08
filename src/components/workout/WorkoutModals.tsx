import { Suspense } from "react";
import { Pin, RotateCcw, Trash2 } from "lucide-react";
import { DateText } from "../../domain/DateText";
import { DeloadEngine } from "../../domain/DeloadEngine";
import { ExecutionIdentity } from "../../domain/ExecutionIdentity";
import { ExerciseHistoryLookup } from "../../domain/ExerciseHistoryLookup";
import { ExerciseNotesStore } from "../../domain/ExerciseNotesStore";
import { ExerciseSwap } from "../../domain/ExerciseSwap";
import { PlateApplication } from "../../domain/PlateApplication";
import { PreviousSets } from "../../domain/PreviousSets";
import type { AvoidReason, SwapScope } from "../../domain/SubstitutionPolicy";
import type { Draft } from "../../lib/draft";
import { entryName, exerciseForEntry, fmt, lastEntry, type Workout, type WorkoutExercise } from "../../lib/model";
import type { Exercise, Settings } from "../../lib/types";
import { PlateCalculator } from "../chunks";
import ExerciseSwapModal from "../ExerciseSwapModal";
import Modal from "../Modal";

type Props = {
  readOnly: boolean;
  draft: Draft;
  workout: Workout;
  workoutId: string | undefined;
  settings: Settings;
  history: Workout[];
  accountId: string;
  avoidedIds: Set<string>;
  notesRevision: number;
  plateCalcTarget: { weight: number; ei: number } | null;
  swapTarget: { ei: number; exercise: Exercise } | null;
  historyTarget: { ei: number; entry: WorkoutExercise } | null;
  noteEditor?: {
    name: string;
    value: string;
    onChange: (value: string) => void;
    onSave: () => void;
    onClose: () => void;
  };
  showCancelConfirm: boolean;
  onClosePlateCalc: () => void;
  onCloseSwap: () => void;
  onCloseHistory: () => void;
  onCloseCancelConfirm: () => void;
  onSetWorkout: (next: Workout) => void;
  onPatchExercise: (ei: number, patch: Partial<WorkoutExercise>) => void;
  onAvoidExercise: (exerciseId: string, reason: AvoidReason) => void;
  onSwapInProgram?: (
    routineId: string,
    oldExerciseId: string,
    newExercise: Exercise,
    scope: SwapScope,
    avoidReason?: AvoidReason,
  ) => void;
  onDiscard: () => void;
  onToast?: (text: string) => void;
};

/**
 * Renders interactive workout overlays: plate calculator, biomechanical exercise swap,
 * exercise history sheet with weight reuse, and discard confirmation dialog.
 */
export function WorkoutModals({
  readOnly,
  draft,
  workout: w,
  workoutId,
  settings,
  history,
  accountId,
  avoidedIds,
  notesRevision,
  plateCalcTarget,
  swapTarget,
  historyTarget,
  noteEditor,
  showCancelConfirm,
  onClosePlateCalc,
  onCloseSwap,
  onCloseHistory,
  onCloseCancelConfirm,
  onSetWorkout,
  onPatchExercise,
  onAvoidExercise,
  onSwapInProgram,
  onDiscard,
  onToast,
}: Props) {
  return (
    <>
      {!readOnly && plateCalcTarget && (
        <Modal title="Калькулятор блинов" onClose={onClosePlateCalc} wide>
          <Suspense fallback={<div className="empty">Загружаем…</div>}>
            <PlateCalculator
              initialWeight={plateCalcTarget.weight}
              onClose={onClosePlateCalc}
              applyScope={PlateApplication.scope(w.exercises[plateCalcTarget.ei]?.sets ?? [], plateCalcTarget.weight)}
              onApplyWeight={(appliedWeight) => {
                const targetEi = plateCalcTarget.ei;
                onSetWorkout({
                  ...w,
                  exercises: w.exercises.map((e, i) =>
                    i === targetEi ? { ...e, sets: PlateApplication.apply(e.sets, plateCalcTarget.weight, appliedWeight) } : e,
                  ),
                });
              }}
            />
          </Suspense>
        </Modal>
      )}

      {!readOnly && swapTarget && (
        <ExerciseSwapModal
          currentExercise={swapTarget.exercise}
          workouts={history}
          today={w.date}
          avoidedIds={avoidedIds}
          excludeIds={w.exercises.filter((_, i) => i !== swapTarget.ei).map((e) => e.exerciseId)}
          showScopePicker
          defaultScope="today"
          onClose={onCloseSwap}
          onSwap={() => {}}
          onSwapWithScope={(newEx, scope, avoidReason) => {
            const targetEi = swapTarget.ei;
            const target = w.exercises[targetEi];
            const oldExerciseId = target.exerciseId;
            const oldEx = exerciseForEntry(target);
            const oldSpec = oldEx?.recording;
            const renamed: WorkoutExercise = {
              ...target,
              exerciseId: newEx.id,
              displayNameSnapshot: newEx.name,
              catalogRevision: newEx.catalogRevision,
              recordingSpecRevision: newEx.catalogRevision,
              muscleMappingRevision: newEx.catalogRevision,
              ...(newEx.source || newEx.custom ? { externalDefinition: newEx } : { externalDefinition: undefined }),
            };
            const find = (pool: Workout[]) =>
              lastEntry(pool, { ...renamed, sets: [] }, workoutId, w.date, { timeZone: settings.timeZone });
            const last = DeloadEngine.isDeloadName(w.name)
              ? find(history)
              : (find(DeloadEngine.regular(history)) ?? find(history));
            const previousWorking = last?.sets.filter((s) => s.done && !s.warmup) ?? [];
            const swapped = ExerciseSwap.sets(target.sets, oldSpec?.loadMode, oldSpec?.type, newEx, previousWorking, oldEx);
            const unstarted =
              swapped.carried &&
              previousWorking.length > 0 &&
              target.sets.every((s) => s.warmup || (!s.done && s.weight === 0));
            const finalSets = unstarted
              ? target.sets.map((s) => {
                  if (s.warmup) return s;
                  const idx = ExecutionIdentity.setIndex(target, s);
                  const prior = PreviousSets.pick(previousWorking, idx);
                  return prior
                    ? {
                        ...s,
                        ...PreviousSets.patch(prior, {
                          timed: newEx.recording.type === "duration",
                          assistance: newEx.recording.loadMode === "assisted_bodyweight",
                        }),
                      }
                    : s;
                })
              : swapped.sets;
            onSetWorkout({
              ...w,
              exercises: w.exercises.map((e, i) =>
                i === targetEi ? { ...ExerciseSwap.entry(renamed, swapped.carried), sets: finalSets } : e,
              ),
            });
            if (scope === "avoid") {
              onAvoidExercise(oldExerciseId, avoidReason ?? "pain");
            }
            if ((scope === "block" || scope === "program" || scope === "avoid") && w.routineId && onSwapInProgram) {
              onSwapInProgram(w.routineId, oldExerciseId, newEx, scope, avoidReason);
            } else if (!swapped.carried) {
              onToast?.(
                scope === "avoid"
                  ? "Заменено и скрыто из рекомендаций (до пересмотра)"
                  : "Заменено: вес и отметки не перенесены — другое упражнение",
              );
            } else if (scope === "avoid") {
              onToast?.("Заменено: прежнее упражнение скрыто из рекомендаций");
            }
            onCloseSwap();
          }}
        />
      )}

      {!readOnly && noteEditor && (
        <Modal title={`Заметка · ${noteEditor.name}`} onClose={noteEditor.onClose}>
          <form className="product-form" onSubmit={(event) => { event.preventDefault(); noteEditor.onSave(); }}>
            <label>
              Закреплённая заметка
              <textarea
                rows={3}
                maxLength={300}
                placeholder="Сиденье, высота блока, хват…"
                aria-label={`Закреплённая заметка: ${noteEditor.name}`}
                value={noteEditor.value}
                data-autofocus
                onChange={(event) => noteEditor.onChange(event.currentTarget.value)}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={noteEditor.onClose}>Отмена</button>
              <button type="submit" className="button primary">Сохранить</button>
            </div>
          </form>
        </Modal>
      )}

      {historyTarget ? (() => {
        const entry = historyTarget.entry;
        const targetEx = exerciseForEntry(entry);
        const sessions = ExerciseHistoryLookup.sessions(history, entry, {
          excludeWorkoutId: w.id,
          timeZone: settings.timeZone,
          limit: 6,
        });
        const modalPinnedNote = (() => {
          void notesRevision;
          return ExerciseNotesStore.get(entry.exerciseId, accountId, entry.machineInstanceId);
        })();
        return (
          <Modal title={`История · ${entryName(entry)}`} onClose={onCloseHistory} wide>
            <div className="wv-history-sheet">
              {modalPinnedNote ? (
                <div className="exercise-pinned-note is-static">
                  <Pin size={13} aria-hidden="true" />
                  <span>{modalPinnedNote}</span>
                </div>
              ) : null}
              {!sessions.length ? (
                <p className="empty">По этому упражнению ещё нет выполненных тренировок в журнале.</p>
              ) : (
                <ul className="wv-history-list">
                  {sessions.map((session) => (
                    <li key={`${session.workoutId}-${session.date}`} className="wv-history-item">
                      <div className="wv-history-head">
                        <div>
                          <strong>{DateText.day(session.date)}</strong>
                          <span className="wv-history-workout"> · {session.workoutName}</span>
                          {session.isDeload ? <span className="wv-history-tag is-deload">Разгрузка</span> : null}
                          {session.machineLabel ? <span className="wv-history-tag">{session.machineLabel}</span> : null}
                        </div>
                        <div className="wv-history-metrics">
                          {session.bestE1rm !== null ? <span>1ПМ ≈ {fmt(session.bestE1rm)} кг</span> : null}
                          {session.tonnage > 0 ? <span>Тоннаж {fmt(Math.round(session.tonnage))} кг</span> : null}
                        </div>
                      </div>
                      <div className="wv-history-sets">
                        {session.warmupCount > 0 ? (
                          <span className="wv-history-set is-warmup">Разминка × {session.warmupCount}</span>
                        ) : null}
                        {session.workingSets.map((item, idx) => (
                          <span key={item.set.id || idx} className="wv-history-set">
                            {item.kind === "dropset" ? <b>D</b> : item.kind === "myorep" ? <b>M</b> : null}
                            <span>{item.label}</span>
                            {item.rir !== null ? <small>RIR {item.rir}</small> : null}
                          </span>
                        ))}
                      </div>
                      {session.workoutNotes.trim() ? (
                        <p className="wv-history-note">{session.workoutNotes.trim()}</p>
                      ) : null}
                      {!readOnly && session.workingSets.length > 0 && targetEx ? (
                        <button
                          type="button"
                          className="button secondary wv-history-apply"
                          onClick={() => {
                            const sourceSets = session.workingSets.map((s) => s.set);
                            const timedEx = targetEx.recording.type === "duration";
                            const assistEx = targetEx.recording.loadMode === "assisted_bodyweight";
                            const nextSets = w.exercises[historyTarget.ei]?.sets.map((s) => {
                              if (s.warmup || s.done) return s;
                              const idx = ExecutionIdentity.setIndex(entry, s);
                              const prior = PreviousSets.pick(sourceSets, idx);
                              return prior
                                ? { ...s, ...PreviousSets.patch(prior, { timed: timedEx, assistance: assistEx }) }
                                : s;
                            });
                            if (nextSets) {
                              onPatchExercise(historyTarget.ei, { sets: nextSets });
                              onToast?.(`Подставили веса от ${DateText.day(session.date)}`);
                            }
                            onCloseHistory();
                          }}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          <span>Подставить эти веса</span>
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Modal>
        );
      })() : null}

      {!readOnly && showCancelConfirm && (
        <Modal title={draft.editing ? "Отменить изменения?" : "Отменить тренировку?"} onClose={onCloseCancelConfirm}>
          <div className="cancel-workout-dialog">
            <div className="cancel-warning-badge">
              <Trash2 size={28} className="text-danger" />
            </div>
            <p className="cancel-dialog-text">
              {draft.editing
                ? "Сохранённая тренировка останется в истории. Изменения в черновике будут потеряны."
                : "Выполненные подходы не попадут в историю. Черновик удалится с этого устройства."}
            </p>
            <div className="cancel-dialog-buttons">
              <button
                type="button"
                className="button danger-btn full-width"
                onClick={() => {
                  onCloseCancelConfirm();
                  onDiscard();
                }}
              >
                {draft.editing ? "Да, отменить изменения" : "Да, отменить тренировку"}
              </button>
              <button type="button" className="button secondary full-width" onClick={onCloseCancelConfirm}>
                Продолжить
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
