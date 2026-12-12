import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Activity, ChevronDown, Info } from "lucide-react";
import { VolumeLandmarksCalculator, type VolumeStatusKind } from "../domain/VolumeLandmarks";
import type { VolumeReferenceOverrides } from "../domain/VolumeReferences";
import { dateWindowLabel, type DateWindow } from "../lib/calendar";
import { fmt, type Muscle, type MuscleLoad } from "../lib/model";
import Select from "./Select";
import "../styles/progress.css";

type Filter = "all" | VolumeStatusKind;
const filters: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "Все мышцы" }, { id: "no_sets", label: "Без подходов" },
  { id: "below_reference", label: "Ниже MEV" }, { id: "within_reference", label: "От MEV до MRV" },
  { id: "above_reference", label: "Выше MRV" },
];

export default function MuscleVolumePanel({
  loads, anatomy, selectedMuscle, onSelectMuscle, hardSetsOnly, onHardSetsChange,
  hasLegacy, mapping, onMappingChange, unmarkedNote, weekOffset = 0, dateWindow, unknownRirSets, volumeReferences,
}: {
  loads: MuscleLoad[];
  anatomy: Array<{ id: string; name: string; zone: Muscle; direct: number; assisting: number; stabilizing: number }>;
  selectedMuscle: Muscle | null;
  onSelectMuscle: (m: Muscle | null) => void;
  hardSetsOnly: boolean;
  onHardSetsChange: (value: boolean) => void;
  hasLegacy: boolean;
  mapping: "recorded" | "current";
  onMappingChange: (value: "recorded" | "current") => void;
  unmarkedNote?: ReactNode;
  weekOffset?: number;
  dateWindow: DateWindow;
  unknownRirSets: number;
  volumeReferences?: VolumeReferenceOverrides;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const rows = useMemo(() => VolumeLandmarksCalculator.assessWeeklyLoads(loads, volumeReferences)
    .map((assessment, i) => ({ load: loads[i], assessment })), [loads, volumeReferences]);
  const active = rows.filter(r => r.assessment.actualSets > 0).length;
  const visibleRows = filter === "all" ? rows : rows.filter(r => r.assessment.status === filter);

  return (
    <div className="tel-panel">
      <section className="coach-hero status-default" aria-labelledby="zones-title">
        <div className="coach-hero-copy">
          <span className="coach-status-pill"><Activity size={14} aria-hidden="true" />Календарная неделя · {dateWindowLabel(dateWindow)}</span>
          <h2 id="zones-title">Объём по мышцам</h2>
          <p>{active ? `С зачтёнными подходами: ${active} из ${rows.length} групп.` : hardSetsOnly ? "Нет зачтённых подходов с указанным RIR ≤ 3." : "Нет зачтённых подходов в записях за эту неделю."}
            {weekOffset === 0 ? " Текущая неделя показана по сегодняшний день." : ""}</p>
          <p className="tiny">Цель задаётся в прямых подходах. Для сравнения с ориентирами объёма прямой подход даёт 1, косвенный — 0,5 экв. подх. Стабилизация и разминка не входят.</p>
        </div>
      </section>

      <details className="progress-caption">
        <summary>Как считается нагрузка по твоим целям</summary>
        <p>
          Один подход засчитывается каждой зоне с прямой или косвенной работой: целиком для прямой,
          наполовину для косвенной. Поэтому сумма по зонам может быть больше, чем подходов в записи.
          В личную цель идут только прямые подходы. В общем счётчике целей вклад каждой зоны ограничен её целью.
        </p>
      </details>

      <div className="mv-controls">
        <div className="analysis-controls">
          <label className="chip-toggle"><input type="checkbox" checked={hardSetsOnly} onChange={(e) => onHardSetsChange(e.target.checked)} />Только RIR ≤ 3</label>
          {hasLegacy && <label>Разметка<Select value={mapping} onChange={(v) => onMappingChange(v as "recorded" | "current")} options={[
            { value: "recorded", label: "Сохранённые версии" }, { value: "current", label: "Пересчёт по каталогу 2" },
          ]} /></label>}
        </div>
        <p className="tiny" role="status">{hardSetsOnly
          ? `Показана только часть объёма: рабочие подходы с указанным RIR от 0 до 3. Без RIR исключено: ${unknownRirSets}. Ориентиры относятся к полному объёму.`
          : `Все выполненные рабочие подходы, в том числе без RIR: ${unknownRirSets}.`}</p>
        {unmarkedNote}
        <div className="tel-pill-row" role="tablist" aria-label="Диапазоны объёма">
          {filters.map(f => <button key={f.id} type="button" role="tab" aria-selected={filter === f.id}
            className={`tel-pill-btn${filter === f.id ? " active" : ""}`} onClick={() => setFilter(f.id)}>{f.label}</button>)}
        </div>
      </div>

      <div className="mv-list">
        {!visibleRows.length && <p className="tiny">В этом диапазоне нет групп.</p>}
        {visibleRows.map(({ load, assessment: a }) => {
          const b = a.bracket;
          const open = selectedMuscle === load.id;
          return <article key={load.id} className={`mv-row-card${open ? " is-open" : ""}`} style={{ "--mv-color": a.phaseColor } as CSSProperties}>
            <button type="button" className="mv-row-trigger" aria-expanded={open} onClick={() => onSelectMuscle(open ? null : load.id)}>
              <div className="mv-row-top">
                <div className="mv-row-title"><strong>{load.short}</strong><span className="mv-phase-pill">{a.phaseShort}</span></div>
                <div className="mv-row-nums"><b>{fmt(load.direct)}</b><small>{hardSetsOnly ? ` прям. с RIR ≤ 3 · цель ${load.goal} по всем прямым` : `/ цель ${load.goal} прямых`}</small><ChevronDown size={16} aria-hidden="true" /></div>
              </div>
              <div className="mv-scale-track" aria-hidden="true"><div className="mv-scale-fill" style={{ width: `${Math.min(100, a.progressPercent)}%` }} /></div>
              <p className="mv-effect-line"><b>{fmt(a.actualSets)} экв. подх.</b> · прямых {fmt(load.direct)} + 0,5 × косвенных {fmt(load.indirect)}. {volumeReferences?.[load.id] ? "Свои ориентиры" : "Справочные ориентиры"}: MAV {fmt(b.mavLow)}–{fmt(b.mavHigh)}, MRV {fmt(b.mrv)}.</p>
            </button>
            {open && <div className="mv-detail-body">
              <div className="mv-detail-chips">
                <span className="mv-detail-chip">Прямых: <b>{fmt(load.direct)}</b></span>
                <span className="mv-detail-chip">Косвенных (×0,5): <b>{fmt(load.indirect)}</b></span>
                <span className="mv-detail-chip">Стабилизация: <b>{fmt(load.stabilizing)}</b> · отдельно от объёма</span>
                <span className="mv-detail-chip">MV {fmt(b.mv)} · MEV {fmt(b.mev)} · MAV {fmt(b.mavLow)}–{fmt(b.mavHigh)} · MRV {fmt(b.mrv)}</span>
              </div>
              <p className="mv-detail-tip">{a.effectSummary} {hardSetsOnly ? "Сравнение здесь относится только к видимым подходам." : a.recommendation}</p>
              <p className="tiny">Ниже — анатомические роли, а не зачёт объёма. Например, трицепс разгибает локоть в обычном жиме лёжа, но в объёме рук жим считается косвенной работой (×0,5).</p>
              <div className="mv-anatomy-list">{anatomy.filter(p => p.zone === load.id).map(p => <div key={p.id} className="mv-anatomy-row"><span>{p.name}</span>
                <small>Основная роль: {p.direct} · помощь: {p.assisting} · стабилизация: {p.stabilizing}</small></div>)}</div>
              {hasLegacy && <p className="tiny">У записей каталога 1 может не быть разметки отдельных мышц.</p>}
            </div>}
          </article>;
        })}
      </div>
      <p className="tiny"><Info size={13} aria-hidden="true" /> MV, MEV, MAV и MRV — ориентиры для сравнения записей, а не измеренные пороги роста или восстановления.</p>
    </div>
  );
}
