import { useState } from "react";
import Modal from "./Modal";
import { entryName, exerciseForEntry, fmt, recordedLoad, recordingLabel, type Workout } from "../lib/model";
import type { PendingDecision, PendingItem, QueueChange } from "../domain/PendingWorkouts";
import { WorkoutDigest } from "../domain/WorkoutConflict";

function Version({ label, workout }: { label: string; workout: Workout | null }) {
  return (
    <section aria-label={label}>
      <h3>{label}</h3>
      {workout ? <>
        <p><b>{workout.name}</b> · {workout.date} · {workout.duration} мин</p>
        <p>{WorkoutDigest.line(workout)}</p>
        {workout.notes && <p>{workout.notes}</p>}
        <details>
          <summary>Упражнения и подходы</summary>
          {workout.exercises.map((entry) => <p key={entry.exerciseId}>
            <b>{entryName(entry)}</b><br />
            {entry.sets.map((set) => {
              const spec = exerciseForEntry(entry)?.recording;
              const value = spec?.type === "duration" ? `${set.durationSeconds ?? "—"} с`
                : spec?.loadMode === "bodyweight" ? `${set.reps} повт.`
                : `${fmt(recordedLoad(entry, set))} ${recordingLabel(entry)} × ${set.reps}`;
              return <span key={set.id}>{set.warmup ? "Разминка · " : ""}{value}{set.rir != null && ` · RIR ${set.rir}`}{!set.done && " · не выполнен"}<br /></span>;
            })}
          </p>)}
        </details>
      </> : <p>Запись удалена на сервере.</p>}
    </section>
  );
}

export default function PendingConflictModal({ item, onDecide, onClose }: {
  item: PendingItem;
  onDecide: (choice: PendingDecision) => QueueChange;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  if (!item.conflict) return null;
  const decide = (choice: PendingDecision) => {
    if (onDecide(choice) === "failed") setFailed(true);
    else onClose();
  };
  return <Modal title="Сравнить версии тренировки" onClose={onClose} wide>
    <Version label="Моя офлайн-правка" workout={item.workout} />
    <Version label="На сервере при отправке" workout={item.conflict.current} />
    <p>Отдельная копия сохранит твои подходы, не меняя запись на сервере. Если закрыть окно, выбор можно сделать позже.</p>
    {failed && <p className="error-banner" role="alert">Не удалось записать выбор на устройстве. Правка не удалена. Освободи место и попробуй снова.</p>}
    <div className="modal-actions">
      <button type="button" className="button primary" onClick={() => decide("copy")}>Сохранить мою отдельной копией</button>
      <button type="button" className="button secondary" onClick={() => decide("server")}>
        {item.conflict.current ? "Оставить серверную, отказаться от моей правки" : "Оставить запись удалённой, отказаться от моей правки"}
      </button>
    </div>
  </Modal>;
}
