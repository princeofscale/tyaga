import { useMemo } from "react";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { sessionMuscleLoad, withSetRom, type MuscleContribution, type SessionZone } from "../../domain/SessionMuscleLoad";
import { entryName, fmt } from "../../lib/model";
import type { ExecutionProfile, Settings, Workout, WorkoutExercise } from "../../lib/types";
import Modal from "../Modal";

const romLabels = {
  full: "Полная",
  lengthened_partial: "Частичная в растяжении",
  shortened_partial: "Частичная в сокращении",
  custom: "Другая амплитуда",
};

function ExerciseContribution({ source: s }: { source: MuscleContribution }) {
  const { recorded, catalog } = s;
  const unknown = s.count - recorded.lengthened - recorded.shortened - catalog.lengthened - catalog.shortened - catalog.mid - catalog.flat;
  const noted = [recorded.lengthened && `в растяжении: ${recorded.lengthened}`, recorded.shortened && `в сокращении: ${recorded.shortened}`].filter(Boolean);
  const typical = [catalog.lengthened && `в растяжении: ${catalog.lengthened}`, catalog.shortened && `в сокращении: ${catalog.shortened}`,
    catalog.mid && `в середине: ${catalog.mid}`, catalog.flat && `равномерно: ${catalog.flat}`].filter(Boolean);
  return (
    <li>
      <div className="session-load-pair">
        <span>{s.name}</span>
        <b>{s.direct ? `Прямые: ${s.count}` : `Помощь: ${s.count} × 0,5 = ${fmt(s.count * 0.5)}`}</b>
      </div>
      {noted.length > 0 && <small>Частичная амплитуда по записи · {noted.join(" · ")}</small>}
      {typical.length > 0 && <small>Акцент по каталогу · {typical.join(" · ")}</small>}
      {s.direct && unknown > 0 && <small>Без оценки акцента: {unknown}</small>}
      {s.count < s.planned && <small>Осталось по списку: {s.planned - s.count}</small>}
    </li>
  );
}

function MuscleRow({ zone: z }: { zone: SessionZone }) {
  const total = z.directPlan + z.indirectPlan;
  const completed = z.direct + z.indirect;
  const reached = z.goal > 0 && z.weeklyDirect >= z.goal;
  return (
    <details className="session-load-row">
      <summary>
        <span className="session-load-pair">
          <strong>{z.name}</strong>
          <span className="session-load-count">{completed === total && <CheckCircle2 size={16} aria-hidden="true" />}{completed} из {total}</span>
        </span>
        <span className="session-load-meter" aria-hidden="true">
          <span style={{ width: `${100 * z.direct / total}%` }} />
          <span style={{ width: `${100 * z.indirect / total}%` }} />
        </span>
        <span className="session-load-meta">
          {z.directPlan > 0 && <span>Прямые: {z.direct} из {z.directPlan}</span>}
          {z.indirectPlan > 0 && <span>Помощь: {z.indirect} из {z.indirectPlan}</span>}
        </span>
        {completed === total && <small className="session-load-done">{z.directPlan ? "Всё по списку выполнено" : "Только помощь · всё по списку выполнено"}</small>}
        {reached && <small className="session-load-done">Цель недели достигнута · {z.weeklyDirect} из {z.goal} прямых</small>}
        {z.overlap.length > 0 && <small>Пересечение: {z.overlap.join(", ")}</small>}
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="session-load-breakdown">
        <p><b>{fmt(z.equivalents)} экв. подх.</b> за тренировку: {z.direct} прямых + {z.indirect} × 0,5 косвенных.</p>
        <ul>{z.sources.map((s, i) => <ExerciseContribution key={i} source={s} />)}</ul>
        {completed > 0 && <p>С запасом 0–2 повтора: {z.close}{z.missingRir > 0 && ` · Без RIR: ${z.missingRir}`}{z.timed > 0 && ` · На время: ${z.timed}`}</p>}
        {z.goal > 0 && !reached && <p>С понедельника: {z.weeklyDirect} из {z.goal} прямых. Это цель на всю неделю.</p>}
      </div>
    </details>
  );
}

export function WorkoutMuscleModal({ workout, history, settings, onClose, onEdit }: {
  workout: Workout;
  history: Workout[];
  settings: Settings;
  onClose: () => void;
  onEdit: (entry: WorkoutExercise, sets: WorkoutExercise["sets"]) => void;
}) {
  const load = useMemo(() => sessionMuscleLoad(workout, history, settings), [workout, history, settings]);
  return (
    <Modal title="Нагрузка по мышцам" onClose={onClose}>
      <div className="session-load">
        {!load.eligible ? <p>Проверь дату тренировки. Будущие записи не входят в нагрузку.</p> : <>
          <p>Рабочие подходы: <b>{load.done} из {load.planned}</b>. {load.zones.length > 0 && "Нажми на группу, чтобы увидеть вклад упражнений."}</p>
          {!load.planned && <p>Добавь упражнение с рабочими подходами. Разминка сюда не входит.</p>}
          {load.invalid > 0 && <p role="status">Проверь данные: не учтено отмеченных подходов — {load.invalid}.</p>}
          {load.unmapped > 0 && <p>Без разметки мышц: {load.unmapped}. Эти подходы входят только в общее число.</p>}
          {load.editable.length > 0 && <details className="session-load-rom">
            <summary>Амплитуда по подходам <ChevronDown size={18} aria-hidden="true" /></summary>
            <p>Выбери амплитуду выполненного подхода. Частичные повторы не участвуют в расчёте 1ПМ.</p>
            {load.editable.map(({ entry, set, number }) => (
              <label key={set.id}>
                {entryName(entry)} · подход {number}
                <select value={set.execution?.rom ?? ""} onChange={event => {
                  const rom = (event.target.value || undefined) as ExecutionProfile["rom"];
                  onEdit(entry, entry.sets.map(row => row === set ? withSetRom(row, rom) : row));
                }}>
                  <option value="">{entry.execution?.rom ? `Как в упражнении: ${romLabels[entry.execution.rom]}` : "Не указана"}</option>
                  {Object.entries(romLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
            ))}
          </details>}
          {load.zones.map(zone => <MuscleRow key={zone.id} zone={zone} />)}
          {load.stabilization.length > 0 && <p>Стабилизация отдельно: {load.stabilization.map(m => `${m.name} — ${m.count}`).join(" · ")}. В объём не входит.</p>}
          {load.zones.length > 0 && <details className="session-load-info">
            <summary>Как читать расчёт <ChevronDown size={18} aria-hidden="true" /></summary>
            <p>Один подход может затронуть несколько групп, но в каждой даёт максимум один зачёт. Полоса показывает выполненные подходы из текущего списка. При оценке нагрузки помощь даёт половину подхода, в цель недели идут только прямые.</p>
            <p>Частичная амплитуда берётся из твоей записи. Акцент по каталогу — примерное положение наибольшего сопротивления для основной цели упражнения, а не измерение твоей техники. Это не оценка восстановления.</p>
          </details>}
        </>}
      </div>
    </Modal>
  );
}
