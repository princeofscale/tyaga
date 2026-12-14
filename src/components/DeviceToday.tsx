import { useId, useMemo } from "react";
import { ChevronRight, Cloud, CloudOff, History, Play, RotateCcw, Star, TriangleAlert } from "lucide-react";
import { cloudStatus } from "../device/cloudSync";
import { DateText } from "../domain/DateText";
import { quickStarts } from "../domain/quickStarts";
import { ExerciseAvoidStore } from "../domain/SubstitutionPolicy";
import type { Workout } from "../lib/types";
import { useStorageRevision } from "../lib/useNow";

export function DeviceJournalStatus({ empty, onOpen }: { empty: boolean; onOpen: () => void }) {
  useStorageRevision(["tyaga:cloud"]);
  const { kind, message } = cloudStatus();
  const description = useId();
  const Icon = kind === "offline" ? CloudOff : kind === "error" ? TriangleAlert : Cloud;
  return (
    <button
      type="button"
      className={`device-journal-status is-${kind}`}
      aria-label={empty ? "Восстановить журнал" : "Телефон и данные"}
      aria-describedby={description}
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      <Icon aria-hidden="true" size={18} />
      <span>
        {empty && <b>Восстановить журнал</b>}
        <span id={description} role="status">{message}</span>
      </span>
      <ChevronRight aria-hidden="true" size={16} />
    </button>
  );
}

type QuickProps = {
  accountId?: string;
  workouts: Workout[];
  favorites: readonly string[];
  today: string;
  now: Date;
  timeZone?: string;
  onRepeat: (workout: Workout) => void;
  onStartExercise: (exerciseId: string) => void;
};

export function DeviceQuickStarts({ accountId, workouts, favorites, today, timeZone, now, onRepeat, onStartExercise }: QuickProps) {
  const avoidRevision = useStorageRevision(["tyaga:avoid-exercises-change"]);
  const { previous, saved, recent } = useMemo(() => {
    void avoidRevision;
    const hidden = accountId ? new ExerciseAvoidStore(accountId).ids() : undefined;
    return quickStarts(workouts, favorites, { today, timeZone, now, hidden });
  }, [accountId, avoidRevision, workouts, favorites, today, timeZone, now]);
  if (!previous && !saved.length && !recent.length) return null;
  return (
    <div className="device-quick-starts">
      {previous && (
        <button type="button" className="device-repeat" onClick={() => onRepeat(previous)}>
          <RotateCcw aria-hidden="true" size={20} />
          <span>
            <b>Повторить прошлую тренировку</b>
            <small>{previous.name} · <time dateTime={previous.date}>{DateText.dayInYear(previous.date, today.slice(0, 4))}</time></small>
          </span>
          <ChevronRight aria-hidden="true" size={17} />
        </button>
      )}
      {[
        { title: "Избранные упражнения", Icon: Star, exercises: saved },
        { title: "Недавние упражнения", Icon: History, exercises: recent },
      ].map(({ title, Icon, exercises }) => exercises.length > 0 && (
        <section key={title} aria-label={title}>
          <h2><Icon size={16} aria-hidden="true" />{title}</h2>
          {exercises.map((exercise) => (
            <button
              type="button"
              key={exercise.id}
              aria-label={`Начать с упражнения: ${exercise.name}`}
              onClick={() => onStartExercise(exercise.id)}
            >
              <span>{exercise.name}</span>
              <Play size={16} aria-hidden="true" />
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
