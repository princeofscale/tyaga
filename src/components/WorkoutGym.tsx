import { ArrowRight, Check, CheckCircle2, ChevronDown, Ellipsis, Flame, History, List, Plus, RotateCcw, StickyNote, Trash2 } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import type { WorkoutFlow, WorkoutSetPosition } from "../domain/WorkoutFlow";
import { entryName } from "../lib/model";
import Modal from "./Modal";

type Props = {
  flow: WorkoutFlow;
  selected: string | null;
  onSelect: (setId: string) => void;
  editor: (position: WorkoutSetPosition) => ReactNode;
  headerExtra?: (position: WorkoutSetPosition, close?: () => void) => ReactNode;
  phone?: boolean;
  onOpenHistory?: (position: WorkoutSetPosition) => void;
  onOpenNote?: (position: WorkoutSetPosition) => void;
  onUnmark?: (position: WorkoutSetPosition) => void;
  onAddSet: (exerciseIndex: number, warmup: boolean) => void;
  onRemoveSet: (position: WorkoutSetPosition) => void;
  onRemoveExercise: (exerciseIndex: number) => void;
  onAddExercise: () => void;
  onCycleSetKind?: (position: WorkoutSetPosition) => void;
};

const resolvedKind = (set: WorkoutSetPosition["set"]) =>
  set.kind || (set.warmup ? "warmup" : "normal");

const setKindBadge = (set: WorkoutSetPosition["set"]) => {
  const kind = resolvedKind(set);
  if (kind === "dropset") return "D";
  if (kind === "myorep") return "M";
  return null;
};

const setKindTitle = (set: WorkoutSetPosition["set"]) => {
  const kind = resolvedKind(set);
  if (kind === "dropset") return "Дропсет (D)";
  if (kind === "myorep") return "Мио-повторы (M)";
  if (kind === "warmup") return "Разминка (Р)";
  return "Рабочий";
};

const setLabel = ({ set, number, count }: WorkoutSetPosition) => {
  const kind = resolvedKind(set);
  const name =
    kind === "warmup"
      ? "Разминка"
      : kind === "dropset"
        ? "Дропсет"
        : kind === "myorep"
          ? "Мио-повторы"
          : "Рабочий";
  return `${name} ${number} из ${count}`;
};

function SetGroup({ positions, warmup, selected, onSelect }: {
  positions: WorkoutSetPosition[];
  warmup: boolean;
  selected: string;
  onSelect: Props["onSelect"];
}) {
  if (!positions.length) return null;
  return (
    <div className="gym-set-group" data-warmup={warmup} role="group" aria-label={warmup ? "Разминочные подходы" : "Рабочие подходы"}>
      <span className="gym-set-group-label" aria-hidden="true">{warmup ? "Разминка" : "Рабочие"}</span>
      <div className="gym-set-pills">
        {positions.map((position) => {
          const { set, number } = position;
          const kind = resolvedKind(set);
          const badge = setKindBadge(set);
          return (
            <button
              key={set.id}
              type="button"
              className="gym-set-pill"
              data-done={set.done}
              data-kind={kind}
              aria-pressed={selected === set.id}
              aria-label={setLabel(position) + (set.done ? ", выполнен" : "")}
              onClick={() => onSelect(set.id)}
            >
              {badge ? <span className={`gym-pill-kind is-${kind}`} aria-hidden="true">{badge}</span> : null}
              {number}{set.done && <Check size={14} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function WorkoutGym({ flow, selected, onSelect, editor, headerExtra, phone = false, onOpenHistory, onOpenNote, onUnmark, onAddSet, onRemoveSet, onRemoveExercise, onAddExercise, onCycleSetKind }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [actionFor, setActionFor] = useState<string | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const exerciseHeading = useRef<HTMLHeadingElement>(null);
  const disclosure = useRef<HTMLButtonElement>(null);
  const addWorking = useRef<HTMLButtonElement>(null);
  const current = flow.current(selected);
  if (!current) return null;

  const { exerciseIndex, entry, set } = current;
  const group = flow.groups[exerciseIndex];
  const next = flow.after(set.id);
  const canAdd = group.positions.length < 30;
  const canRemove = group.positions.length > 1;
  const selectExercise = (index: number) => {
    const position = flow.forExercise(index);
    if (!position) return;
    if (!phone && disclosure.current?.getClientRects().length) disclosure.current.focus();
    setExpanded(false);
    if (index !== exerciseIndex) onSelect(position.set.id);
    if (phone) requestAnimationFrame(() => {
      const heading = exerciseHeading.current;
      if (!heading) return;
      heading.focus({ preventScroll: true });
      const top = heading.getBoundingClientRect().top;
      const barBottom = heading.closest(".workout-screen")?.querySelector(".workout-bar")?.getBoundingClientRect().bottom ?? 0;
      if (top < barBottom || top > window.innerHeight * 0.6) heading.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };

  const closeActions = () => {
    setActionFor(null);
    requestAnimationFrame(() => menuButton.current?.focus({ preventScroll: true }));
  };
  const exerciseName = entryName(entry);
  const exerciseList = (
      <nav className="gym-exercises" aria-label="Упражнения тренировки">
        <h2 className="gym-exercises-heading">Упражнения <span>{flow.groups.length}</span></h2>
        <button
          ref={disclosure}
          type="button"
          className="gym-exercises-toggle"
          aria-label="Упражнения"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
        >
          <List size={18} aria-hidden="true" />
          <span>Упражнения</span>
          <span className="gym-exercise-count" aria-hidden="true">{exerciseIndex + 1} / {flow.groups.length}</span>
          <ChevronDown size={16} className="gym-exercises-chevron" aria-hidden="true" />
        </button>
        <ol id={listId} className="gym-exercise-list" data-expanded={expanded}>
          {flow.groups.map(({ entry: exercise, positions }, index) => {
            const name = entryName(exercise);
            const count = positions.filter(({ set }) => set.done).length;
            const description = listId + "-" + index;
            return (
              <li key={exercise.exerciseId + "-" + index}>
                <button
                  type="button"
                  className="gym-exercise-button"
                  aria-label={name}
                  aria-describedby={description}
                  aria-pressed={index === exerciseIndex}
                  disabled={!positions.length}
                  onClick={() => selectExercise(index)}
                >
                  <span className="gym-exercise-order" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <span className="gym-exercise-name">{name}</span>
                  <span id={description} className="sr-only">Отмечено {count} из {positions.length}</span>
                  <span className="gym-exercise-count" data-done={count > 0 && count === positions.length} aria-hidden="true">
                    {count} / {positions.length}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
  );
  const setNavigation = (
    <div className="gym-set-nav">
      <SetGroup positions={group.positions.filter(({ set }) => set.warmup)} warmup selected={set.id} onSelect={onSelect} />
      <SetGroup positions={group.positions.filter(({ set }) => !set.warmup)} warmup={false} selected={set.id} onSelect={onSelect} />
    </div>
  );

  return (
    <div className="workout-gym-layout">
      {!phone && exerciseList}
      <section className="workout-gym-card" aria-label="Текущий подход">
        <div className="gym-set-heading">
          <div className="gym-set-heading-top">
            <h2 ref={exerciseHeading} tabIndex={phone ? -1 : undefined}>{exerciseName}</h2>
            {phone ? (
              <button
                ref={menuButton}
                type="button"
                className="icon-button gym-set-menu-trigger"
                aria-label={`Действия упражнения: ${exerciseName}`}
                aria-haspopup="dialog"
                onClick={() => setActionFor(entry.exerciseId)}
              ><Ellipsis size={22} aria-hidden="true" /></button>
            ) : (
              <button
                type="button"
                className="gym-remove-exercise"
                aria-label={`Убрать упражнение: ${exerciseName}`}
                title="Убрать упражнение из тренировки"
                onClick={() => onRemoveExercise(exerciseIndex)}
              >
                <Trash2 size={16} aria-hidden="true" />
                <span>Убрать</span>
              </button>
            )}
          </div>
          <div className="gym-active-set" aria-live="polite" aria-atomic="true" data-warmup={set.warmup} data-kind={resolvedKind(set)}>
            <span className="sr-only">{exerciseName}</span>
            {set.warmup && <Flame size={15} aria-hidden="true" />}
            <span>{phone && resolvedKind(set) === "normal" ? `Подход ${current.number} из ${current.count}` : setLabel(current)}</span>
            {set.done && <span className="gym-set-done"><Check size={14} aria-hidden="true" /> Выполнен</span>}
            {onCycleSetKind && !phone ? (
              <button
                type="button"
                className="gym-kind-switch"
                data-kind={resolvedKind(set)}
                aria-label={`Сменить тип подхода (${setKindTitle(set)})`}
                title="Переключить тип подхода: Рабочий → Разминка → Дропсет → Мио-повторы"
                onClick={() => onCycleSetKind(current)}
              >
                {setKindTitle(set)}
              </button>
            ) : null}
          </div>
        </div>
        {!phone && setNavigation}
        {!phone && headerExtra?.(current)}
        {editor(current)}
        {phone && setNavigation}
        {!phone && <div className="gym-next-set" data-state={next?.wrapped ? "skipped" : next ? "next" : set.done ? "complete" : "last"}>
          {next ? (
            <>
              {next.wrapped ? <RotateCcw size={16} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
              <div className="gym-next-copy">
                <span>{next.wrapped ? "Пропущенный подход" : "Дальше"}</span>
                <strong>{entryName(next.position.entry)}</strong>
              </div>
              <span className="gym-next-number">{setLabel(next.position)}</span>
            </>
          ) : (
            <>
              {set.done ? <CheckCircle2 size={18} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
              <strong>{set.done ? "Все подходы отмечены" : "Последний подход"}</strong>
            </>
          )}
        </div>}
        {!phone && <div className="gym-set-actions" role="group" aria-label="Изменить подходы">
          <button
            ref={addWorking}
            type="button"
            className="gym-set-action"
            disabled={!canAdd}
            aria-label="Добавить рабочий подход"
            title={canAdd ? undefined : "Не больше 30 подходов в упражнении"}
            onClick={() => onAddSet(exerciseIndex, false)}
          >
            <Plus size={16} aria-hidden="true" /> Рабочий
          </button>
          <button
            type="button"
            className="gym-set-action gym-add-warmup"
            disabled={!canAdd}
            aria-label="Добавить разминочный подход"
            title={canAdd ? undefined : "Не больше 30 подходов в упражнении"}
            onClick={() => onAddSet(exerciseIndex, true)}
          >
            <Plus size={16} aria-hidden="true" /> Разминка
          </button>
          <button
            type="button"
            className="gym-set-action gym-remove-set"
            disabled={!canRemove}
            aria-label="Удалить выбранный подход"
            title={canRemove ? "Удалить выбранный подход" : "В упражнении должен остаться хотя бы один подход"}
            onClick={(event) => {
              if (event.detail === 0 && group.positions.length === 2) addWorking.current?.focus();
              onRemoveSet(current);
            }}
          >
            <Trash2 size={16} aria-hidden="true" /> Удалить
          </button>
        </div>}
      </section>
      {phone && exerciseList}
      {phone && actionFor === entry.exerciseId ? (
        <Modal title={`Действия · ${exerciseName}`} onClose={closeActions}>
          <div className="gym-phone-actions">
            {onOpenHistory ? <button type="button" className="button secondary" onClick={() => { setActionFor(null); onOpenHistory(current); }}>
              <History size={17} aria-hidden="true" /> История
            </button> : null}
            {onOpenNote ? <button type="button" className="button secondary" onClick={() => { setActionFor(null); onOpenNote(current); }}>
              <StickyNote size={17} aria-hidden="true" /> Заметка
            </button> : null}
            {onCycleSetKind ? <button type="button" className="button secondary" aria-label={`Сменить тип подхода (${setKindTitle(set)})`} onClick={() => onCycleSetKind(current)}>
              <RotateCcw size={17} aria-hidden="true" /> Тип подхода: {setKindTitle(set)}
            </button> : null}
            <button type="button" className="button secondary" disabled={!canAdd} onClick={() => { closeActions(); onAddSet(exerciseIndex, false); }}>
              <Plus size={17} aria-hidden="true" /> Добавить рабочий подход
            </button>
            <button type="button" className="button secondary" disabled={!canAdd} onClick={() => { closeActions(); onAddSet(exerciseIndex, true); }}>
              <Flame size={17} aria-hidden="true" /> Добавить разминочный подход
            </button>
            {onUnmark && set.done ? <button type="button" className="button secondary" onClick={() => { closeActions(); onUnmark(current); }}>
              <RotateCcw size={17} aria-hidden="true" /> Снять отметку выбранного подхода
            </button> : null}
            {headerExtra?.(current, closeActions)}
            <button type="button" className="button secondary" disabled={!canRemove} onClick={() => { closeActions(); onRemoveSet(current); }}>
              <Trash2 size={17} aria-hidden="true" /> Удалить выбранный подход
            </button>
            <button type="button" className="button secondary gym-phone-remove" aria-label={`Убрать упражнение: ${exerciseName}`} onClick={() => { closeActions(); onRemoveExercise(exerciseIndex); }}>
              <Trash2 size={17} aria-hidden="true" /> Убрать упражнение
            </button>
          </div>
        </Modal>
      ) : null}

      <button type="button" className="button secondary gym-add-exercise" disabled={flow.groups.length >= 30} onClick={onAddExercise}>
        <Plus size={18} aria-hidden="true" /> Добавить упражнение
      </button>
    </div>
  );
}
