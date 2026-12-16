import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { AUDITED_REGIONS, REGION_META } from "../domain/BiomechanicsCatalogV3";
import type { HypertrophyAuditReport } from "../domain/HypertrophyAuditEngine";
import type { RegionVolume } from "../domain/RegionalVolume";
import { exerciseById, fmt } from "../lib/model";

function RegionRow({ row, maximum }: { row: RegionVolume; maximum: number }) {
  const { direct, indirect, volume, sources, region } = row;
  const meta = REGION_META[region];
  const label = <><span>{meta.label}</span><b>{fmt(volume)}</b></>;
  if (!sources.length) return <div className="ha-region is-empty">{label}</div>;
  return (
    <details className="ha-region" data-region={region}>
      <summary>
        {label}
        <ChevronDown size={16} aria-hidden="true" />
        <span className="ha-volume-track" aria-hidden="true">
          <i style={{ width: `${direct / maximum * 100}%` }} />
          <i style={{ width: `${indirect / 2 / maximum * 100}%` }} />
        </span>
        <small>Прямые: {fmt(direct)} · Косвенные: {fmt(indirect)}</small>
      </summary>
      <div className="ha-sources">
        <span>{meta.audited ? `Ориентир модели: ${fmt(meta.minSets)}` : "Не входит в оценку покрытия"}</span>
        {sources.map(item => (
          <div className="ha-source" key={`${item.exerciseId}:${item.grip ?? ""}`}>
            <span>{exerciseById(item.exerciseId)?.name ?? item.exerciseId}{item.grip && <small>{item.grip}</small>}</span>
            <b>{fmt(item.sets)} × {fmt(item.weight)} = {fmt(item.sets * item.weight)}</b>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Each working set counts once for coverage of the journal, but may contribute to several regions. */
export default function RegionalVolumeList({ report }: { report: HypertrophyAuditReport }) {
  const [expanded, setExpanded] = useState(false);
  const { regions, unmapped, totalSets } = report;
  const skipped = unmapped.reduce((sum, item) => sum + item.sets, 0);
  const ordered = [...regions].sort((a, b) => b.volume - a.volume);
  const maximum = ordered[0].volume;
  const visible = expanded ? ordered : ordered.filter(row => row.volume > 0).slice(0, 5);
  return (
    <div className="ha-volumes">
      <strong>Учтено {fmt(totalSets)} из {fmt(totalSets + skipped)} рабочих подходов</strong>
      {skipped > 0 && (
        <details className="ha-omitted">
          <summary>Без разметки: {fmt(skipped)} <ChevronDown size={16} aria-hidden="true" /></summary>
          <p>Эти упражнения не входят в расчёт по зонам. Общий объём в журнале сохранён.</p>
          {unmapped.map(item => (
            <div className="ha-source" key={item.exerciseId}>
              <span>{item.name || exerciseById(item.exerciseId)?.name || item.exerciseId}</span><b>{fmt(item.sets)}</b>
            </div>
          ))}
        </details>
      )}
      {totalSets > 0 && (
        <>
          <p>Прямой подход даёт 1, косвенный — 0,5. Один подход может работать на несколько зон. Открой зону, чтобы увидеть упражнения.</p>
          {visible.map(row => <RegionRow key={row.region} row={row} maximum={maximum} />)}
          <button type="button" className="ha-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Свернуть список" : `Все зоны (${regions.length})`}
          </button>
          {expanded && <p>Ориентиры заданы для {AUDITED_REGIONS.length} зон. Передняя дельта, пресс и разгибатели спины показаны отдельно от оценки покрытия. Ноль означает, что в выбранном периоде нет подходов с такой разметкой.</p>}
        </>
      )}
    </div>
  );
}
