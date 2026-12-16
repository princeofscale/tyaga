import { LaidDupPlan, type LaidVolumeSummary } from "../domain/LaidDupPlan";

/** Each exercise counts once per muscle, even when it appears in both lists. */
export default function LaidVolumeChips({ volume, baseline }: { volume: LaidVolumeSummary; baseline: LaidVolumeSummary }) {
  const current = new Map(volume.muscles.map((m) => [m.id, m]));
  const previous = new Map(baseline.muscles.map((m) => [m.id, m.sets]));
  const removed = baseline.muscles.filter((m) => !current.has(m.id));
  return (
    <>
      <p className="tiny">Прямой подход считаем за 1, косвенный — за 0,5. Изменение — относительно плана до замен. Число осевых подходов не измеряет нагрузку на поясницу.</p>
      <div className="laid-volume-chips">
        {[...volume.muscles, ...removed].map(({ id, name }) => {
          const { sets, direct, indirect } = current.get(id) ?? { sets: 0, direct: 0, indirect: 0 };
          const delta = sets - (previous.get(id) ?? 0);
          return (
            <span key={id} className={`laid-vol-chip${delta !== 0 ? " changed" : ""}`}>
              <span>{name}</span>
              <b>{LaidDupPlan.kg(sets)}</b>
              {delta !== 0 && <small>{delta > 0 ? "+" : ""}{LaidDupPlan.kg(delta)}</small>}
              <span className="laid-volume-counts">Прямые: {direct} · косвенные: {indirect}</span>
            </span>
          );
        })}
      </div>
    </>
  );
}
