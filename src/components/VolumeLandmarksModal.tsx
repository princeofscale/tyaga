import { useMemo } from "react";
import { Activity, Info } from "lucide-react";
import { VolumeLandmarksCalculator } from "../domain/VolumeLandmarks";
import type { VolumeReferenceOverrides } from "../domain/VolumeReferences";
import { BiomechanicsEngine } from "../domain/BiomechanicsEngine";
import { dateWindowLabel } from "../lib/calendar";
import { fmt } from "../lib/model";
import type { Workout } from "../lib/types";
import { quantityWord } from "../lib/quantity";

export function VolumeLandmarksModal({ workouts, today, mapping, timeZone, now, volumeReferences }: {
  workouts: Workout[];
  today: string;
  mapping: "recorded" | "current";
  timeZone?: string;
  now?: Date;
  volumeReferences?: VolumeReferenceOverrides;
}) {
  const report = useMemo(() => VolumeLandmarksCalculator.assessWeek(workouts, today, { mapping, timeZone, now, volumeReferences }),
    [workouts, today, mapping, timeZone, now, volumeReferences]);
  const bio = useMemo(() => BiomechanicsEngine.analyzeWeek(workouts, today, { mapping, timeZone, now }), [workouts, today, mapping, timeZone, now]);
  const bioByMuscle = useMemo(() => new Map(bio.zones.map(z => [z.muscle, z])), [bio]);
  const overall = report.overall;
  const repSets = bio.workingSets - bio.timedSets;

  return <div className="volume-landmarks-modal-content">
    <div className="rp-hero-card">
      <div className="rp-hero-top"><Activity size={21} className="text-accent" aria-hidden="true" /><div>
        <h3>Объём по всем записям</h3>
        <p>Скользящее окно: последние 7 дней · <b>{dateWindowLabel(report.currentWindow)}</b>. Для сравнения — предыдущие 21 день · <b>{dateWindowLabel(report.baselineWindow)}</b>.</p>
        <p>Записано: <b>{overall.current} подх.</b> · тренировок с рабочими подходами: {overall.sessions}.
          {overall.maxSessionSets !== null ? ` Максимум за тренировку: ${fmt(overall.maxSessionSets)} подх.` : ""}</p>
        <p>{VolumeLandmarksCalculator.describeComparison(overall, "подх.")}</p>
      </div></div>
      <p className="tiny">Каждый выполненный рабочий подход посчитан один раз, независимо от числа мышц. Для среднего делим объём предыдущих 21 дня на три. Сравнение показываем при записях во всех трёх неделях и сумме не меньше 6 подходов (для мышц — эквивалентов). Полноту журнала проверить нельзя.</p>
      {repSets > 0 && <p>Без фильтра по усилию. Без RIR: {bio.unknownRirSets - bio.timedSets} из {repSets} {quantityWord(repSets, "рабочего подхода", "рабочих подходов", "рабочих подходов")}{bio.timedSets > 0 && " с повторами"}.</p>}
      {bio.workingSets > 0 && <div className="rp-bio-strip" aria-label="Записанные подходы за 7 дней">
        {bio.timedSets > 0 && <span>На время: <b>{bio.timedSets}</b> подх. Они входят в объём, но не в оценку по повторам и RIR.</span>}
        {repSets > 0 && <>
          <span>Указанный RIR: 0–2 — <b>{bio.rirBands.high}</b>, 3–4 — <b>{bio.rirBands.moderate}</b>, 5+ — <b>{bio.rirBands.light}</b>.</span>
          <span>Подходы по повторам: 1–5 — <b>{bio.repZones.strength}</b>, 6–15 — <b>{bio.repZones.hypertrophy}</b>, 16+ — <b>{bio.repZones.endurance}</b>.</span>
        </>}
        <span>Осевая нагрузка / стабилизация: <b>{bio.structuralLoadSets}</b> подх. Стабилизация не входит в объём мышц ниже.</span>
      </div>}
    </div>
    <div className="rp-muscle-list">
      {report.assessments.map(item => {
        const zone = bioByMuscle.get(item.muscle);
        const zoneRepSets = zone ? zone.directSets + zone.indirectSets - zone.timedSets : 0;
        const b = item.bracket;
        const c = item.comparison;
        return <article key={item.muscle} className="rp-muscle-item">
          <div className="rp-item-header"><div className="rp-item-title-group">
            <h4 className="rp-muscle-title">{item.muscleName}</h4>
            <span className="rp-status-tag" style={{ color: item.phaseColor, borderColor: `${item.phaseColor}44` }}>{item.phaseLabel}</span>
          </div><div className="rp-sets-counter"><b>{fmt(item.actualSets)}</b><span className="unit">экв. подх.</span></div></div>
          <p className="tiny">{fmt(item.directSets)} прям. + 0,5 × {fmt(item.indirectSets)} косв.{zoneRepSets > 0 && `; из них при RIR ≤ 3: ${fmt(item.knownHardSets)} экв. подх.`}
            {zone && zone.timedSets > 0 && ` На время: ${zone.timedSets} подх.`}</p>
          <p className="rp-recommendation-text">{VolumeLandmarksCalculator.describeComparison(c, "экв. подх.")}</p>
          {c.maxSessionSets !== null && <p className="tiny">Тренировок с нагрузкой на группу: {c.sessions}. Максимум за тренировку: <b>{fmt(c.maxSessionSets)} экв. подх.</b></p>}
          <p className="tiny">{volumeReferences?.[item.muscle] ? "Свои ориентиры" : "Справочные ориентиры"}: MV {fmt(b.mv)} · MEV {fmt(b.mev)} · MAV {fmt(b.mavLow)}–{fmt(b.mavHigh)} · MRV {fmt(b.mrv)}.</p>
          {zone && zoneRepSets > 0 && <p className="tiny">{zone.effectiveSets === null ? "RIR не указан — стимул не оценён." : `Оценка стимула по указанным RIR: ${fmt(zone.effectiveSets)} усл. ед.`} RIR в {zone.knownRirSets} из {zoneRepSets} подходов{zone.timedSets > 0 && " с повторами"}; без RIR: {zone.unknownRirSets - zone.timedSets}.</p>}
        </article>;
      })}
    </div>
    <div className="rp-footer-note"><Info size={14} className="text-accent" aria-hidden="true" /><span>MV–MRV — справочная или выбранная тобой шкала недельного объёма; это не личная цель и не измеренный предел восстановления. <a href="https://doi.org/10.1007/s40279-025-02344-w" target="_blank" rel="noreferrer">Обзор исследований объёма</a> описывает групповые результаты, а не индивидуальные пороги.</span></div>
  </div>;
}
