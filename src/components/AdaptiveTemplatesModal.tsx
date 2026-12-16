import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { ADAPTIVE, adaptiveDays, adaptiveRoutine, type AdaptiveVariant } from "../domain/AdaptiveTemplates";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { addCalendarDays, dateLabel, isCalendarDate } from "../lib/calendar";
import { exerciseById } from "../lib/catalog";
import { workingSets } from "../lib/quantity";
import type { Routine } from "../lib/types";
import Modal from "./Modal";

const variants: Record<AdaptiveVariant, string> = {
  Balanced: "Два жима лёжа: 4 × 4–6 в понедельник и 3 × 8–10 в четверг. Трэп-гриф — в субботу, в день ног.",
  Express: "Верх и низ дважды в неделю. Чередуй упражнения с одинаковой буквой, отдыхай между кругами.",
  Classic: "Два блока по три тренировки. Отдых на 4-й и 8-й день. Дни недели сдвигаются на один день за цикл.",
};

type Props = {
  today: string;
  routines: Routine[];
  onClose: () => void;
  onAdd: (routines: Routine[]) => Promise<void>;
};

export default function AdaptiveTemplatesModal({ today, routines, onClose, onAdd }: Props) {
  const [variant, setVariant] = useState<AdaptiveVariant>("Balanced");
  const [extras, setExtras] = useState(true);
  const scheduled = routines.some((r) => r.days.length || r.eightDayCycle);
  const [schedule, setSchedule] = useState(!scheduled);
  const [start, setStart] = useState(today);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const rolling = variant === "Classic";
  const days = adaptiveDays(variant, extras);
  const names = new Set(routines.map((r) => r.name));
  const missing = days.flatMap((day) => day && !names.has(day.name) ? [day] : []);
  const count = days.filter(Boolean).length;
  const total = days.reduce((sum, day) => sum + (day?.sets ?? 0), 0);
  const invalidDate = schedule && rolling && (!isCalendarDate(start) || start < "1900-01-01" || start > "2100-12-31");
  const overLimit = routines.length + missing.length > 50;

  async function add() {
    if (saving || !missing.length || invalidDate || overLimit) return;
    setSaving(true);
    setError("");
    try {
      await onAdd(missing.map((day) => adaptiveRoutine(variant, day, schedule, start)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить тренировки");
      setSaving(false);
    }
  }

  return (
    <Modal title="Тяга · Adaptive" onClose={() => saving ? false : onClose()}>
      <div className="adaptive-picker">
        <div className="adaptive-switch" role="group" aria-label="Шаблон программы">
          {(Object.keys(ADAPTIVE) as AdaptiveVariant[]).map((id) => (
            <button type="button" key={id} disabled={saving} aria-pressed={variant === id} onClick={() => {
              setVariant(id);
              setError("");
            }}>{id}</button>
          ))}
        </div>
        <div aria-live="polite">
          <b>{workingSets(total)} {rolling ? "за 8 дней" : "в неделю"}</b>
          <p>{variants[variant]}</p>
        </div>
        <label><input type="checkbox" checked={extras} disabled={saving} onChange={(e) => setExtras(e.target.checked)} />Икры и пресс</label>
        <div className="adaptive-days" key={variant}>
          {days.map((day, i) => {
            const label = rolling ? `${i + 1}` : DAY_NAMES[i];
            const stamp = rolling && schedule && !invalidDate ? ` · ${dateLabel(addCalendarDays(start, i))}` : "";
            if (!day) return <p key={i}><span>{label}</span>Отдых{stamp}</p>;
            return (
              <details key={i}>
                <summary>
                  <span>{label}</span>
                  <b>{ADAPTIVE[variant][i]?.name}{stamp}{names.has(day.name) && <small>Уже добавлено</small>}</b>
                  <span>{day.sets} подх.</span><ChevronRight size={16} aria-hidden="true" />
                </summary>
                {day.movements.map((item) => (
                  <div key={item.id}>
                    <span>{item.pair && <strong>{item.pair} · </strong>}{exerciseById(item.id)?.name}{item.grip && <small>{item.grip}</small>}</span>
                    <b>{item.sets} × {item.min}–{item.max}</b>
                  </div>
                ))}
              </details>
            );
          })}
        </div>
        <p>Двойная прогрессия. Для каждого дня вес подбираешь отдельно, без переноса максимумов. Когда достигнешь верха диапазона во всех подходах, проверь, готов ли прибавить вес.</p>
        {missing.length > 0 && <>
          <label><input type="checkbox" disabled={saving} checked={schedule} onChange={(e) => setSchedule(e.target.checked)} />Добавить в календарь</label>
          {rolling && schedule && <label>Начало цикла<input type="date" min="1900-01-01" max="2100-12-31" disabled={saving} value={start} onChange={(e) => setStart(e.target.value)} /></label>}
          {invalidDate && <p role="alert">Укажи дату начала с 1900 по 2100 год.</p>}
          {schedule && scheduled && <p className="progression-note">В календаре уже есть план. Тренировки могут совпасть. Старые дни останутся на месте.</p>}
          {!schedule && <p>Дни сохранятся без расписания. Их можно запускать вручную.</p>}
        </>}
        {count !== missing.length && <p>Дни с совпадающими названиями не изменятся.</p>}
        {overLimit && <p role="alert">Не хватает места для всех дней. Лимит — 50 тренировок.</p>}
        {error && <p role="alert">{error}</p>}
        <button className="button primary" type="button" disabled={saving || !missing.length || invalidDate || overLimit} onClick={() => void add()}>
          {saving ? "Сохранение…" : missing.length ? `Добавить тренировки · ${missing.length}` : "Все дни уже добавлены"}
        </button>
      </div>
    </Modal>
  );
}
