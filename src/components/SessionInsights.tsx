import { useMemo, useState } from "react";
import { Flame, Layers3, CheckCircle2, Trophy, Share2, Check, Sparkles, Camera, Activity } from "lucide-react";
import { DeloadEngine } from "../domain/DeloadEngine";
import { MuscleReadiness } from "../domain/MuscleReadiness";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import { DateText } from "../domain/DateText";
import { SessionComparison } from "../domain/SessionComparison";
import { SessionReport } from "../domain/SessionReport";
import { fmt, localDate, type Workout, type Settings } from "../lib/model";
import type { AccountProfile } from "../lib/account";
import { useStorageRevision } from "../lib/useNow";
import Modal from "./Modal";
import { setsSummaryLine, workingSets } from "../lib/quantity";
import { ShareStoryCardModal } from "./ShareStoryCardModal";

export default function SessionInsights({
  workout,
  settings,
  account,
  allWorkouts,
  compact = false,
}: {
  workout: Workout;
  settings: Settings;
  account?: AccountProfile;
  allWorkouts?: Workout[];
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [showStoryModal, setShowStoryModal] = useState(false);
  const bioRev = useStorageRevision(["tyaga:biomechanics-profile-change"]);
  const report = new SessionReport(workout, settings), sets = report.sets, volume = report.volume;
  const comparison = useMemo(
    () => SessionComparison.compare(workout, allWorkouts, settings.timeZone),
    [workout, allWorkouts, settings.timeZone],
  );

  const loadImpact = useMemo(() => {
    void bioRev;
    const priorPool = (allWorkouts ?? []).filter((w) => w.id !== workout.id);
    // История использует пояс самой записи, даже если настройки профиля сменились.
    const zone = workout.timeZone ?? settings.timeZone;
    const recorded = MuscleReadiness.recordedTime(workout, zone);
    const at = recorded === null ? undefined : new Date(recorded);
    const day = at ? localDate(at, zone) : workout.date;
    const pool = MuscleReadiness.journalThrough([...priorPool, workout], day, zone, at);
    const deloadV2 = DeloadEngine.evaluateV2(pool, {
      today: day,
      now: at ?? new Date(`${day}T12:00:00Z`),
      timeZone: zone,
      isLongLimbed: BiomechanicsProfileStore.read(undefined, account?.id).longLevers,
      currentBodyweightKg: account?.bodyMassKg ?? 75,
    });
    const touched = new Set(MuscleReadiness.fromWorkoutsV2([workout], day, zone, at)
      .filter((g) => g.hasRecentLoad).map((g) => g.id));
    const recent = MuscleReadiness.fromWorkoutsV2(pool, day, zone, at).filter((g) => touched.has(g.id));
    return { day, recent, axial: deloadV2.ewmaAxial, local: deloadV2.ewmaLocal, hasEwma: deloadV2.workouts35d > 0, unknownRir: deloadV2.unknownRirSets35d };
  }, [allWorkouts, workout, settings.timeZone, account?.bodyMassKg, account?.id, bioRev]);

  const shareSummary = async () => {
    const text = [
      `🏋️‍♂️ Тренировка «${workout.name}» в Тяге:`,
      `⏱️ Время: ${workout.duration} мин`,
      `⚡ Внешний тоннаж: ${fmt(volume.all.total)} кг (рабочий: ${fmt(volume.working.total)} кг)`,
      `📊 ${setsSummaryLine(sets.working, sets.warmup)}`,
      report.muscles.length ? `💪 Зоны: ${report.muscles.map((m) => m.short).join(" · ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      if (navigator.share) {
        await navigator.share({ title: `Тренировка ${workout.name}`, text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // sharing dismissed
    }
  };

  const analysis = (
    <>
      <section className="session-v2-impact" aria-label="Нагрузка по журналу на дату тренировки">
        <div className="session-v2-impact-head">
          <span>
            <Activity size={14} aria-hidden="true" />
            Нагрузка по журналу на {DateText.day(loadImpact.day)}
          </span>
        </div>
        {loadImpact.hasEwma ? (
          <p className="tiny">
            Сглаженная нагрузка (EWMA) за 35 календарных дат: осевая {fmt(loadImpact.axial)}, локальная {fmt(loadImpact.local)} усл. ед.
            {loadImpact.unknownRir > 0 ? ` Без RIR: ${loadImpact.unknownRir} подх. (множитель 1).` : ""}
          </p>
        ) : null}
        {loadImpact.recent.length > 0 ? (
          <details>
            <summary>Задействованные группы · индекс за последние 10 суток</summary>
            {loadImpact.recent.map((g) => (
              <p key={g.id} className="session-v2-impact-muscles">
                <b>{g.label}</b> · {MuscleReadiness.describeSets(g)} · {MuscleReadiness.describeExposure(g)}
                {g.residualLoadIndex !== null ? ` · индекс ${fmt(g.residualLoadIndex)} усл. ед.` : " · динамический индекс не рассчитан"}
                {g.imputedRirSets10d > 0 ? ` · без RIR: ${g.imputedRirSets10d} подх. (множитель 1)` : ""}
              </p>
            ))}
            <p className="tiny">
              Индекс включает историю на дату сессии. Стабилизация учитывается отдельно; это не измерение восстановления.
            </p>
          </details>
        ) : <p className="tiny">Нет данных по мышечным группам этой сессии.</p>}
      </section>

      {comparison ? (
        <section className="session-compare" aria-label="Сравнение с прошлой тренировкой">
          <div className="session-compare-head">
            <strong>Сегодня vs {DateText.day(comparison.previousDate)}</strong>
            <span className="session-compare-summary">
              {comparison.setsDelta !== 0
                ? `${comparison.setsDelta > 0 ? "+" : ""}${comparison.setsDelta} подх.`
                : "подходы без изменений"}
              {comparison.volumeDeltaPct !== null
                ? ` · тоннаж ${comparison.volumeDeltaPct > 0 ? "+" : ""}${comparison.volumeDeltaPct}%`
                : ""}
            </span>
          </div>
          <ul className="session-compare-list">
            {comparison.exercises.map((ex) => (
              <li key={ex.key} className="session-compare-row">
                <span className="session-compare-name">{ex.name}</span>
                <span className="session-compare-vals">
                  <span>
                    {ex.previousLabel} → <b>{ex.currentLabel}</b>
                  </span>
                  {ex.deltaLabel ? (
                    <em className={`session-compare-delta${ex.improved ? " is-up" : " is-down"}`}>
                      {ex.deltaLabel}
                    </em>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );

  return (
    <section className="session-insights" aria-label="Итоги тренировки">
      <div className="celebration-hero">
        <div className="celebration-trophy-badge">
          <Trophy size={26} className="trophy-icon" />
          <Sparkles size={16} className="sparkle-decor-1" />
          <Sparkles size={14} className="sparkle-decor-2" />
        </div>
        <div className="celebration-hero-copy">
          <div className="celebration-tag">ТРЕНИРОВКА ЗАВЕРШЕНА</div>
          <h3>Твоя работа за тренировку</h3>
        </div>
        <div className="celebration-actions-group">
          <button
            type="button"
            className="story-card-trigger-btn"
            onClick={() => setShowStoryModal(true)}
            title="Создать брендовую картинку тренировки для сторис или Telegram"
          >
            <Camera size={15} />
            <span>Карточка для сторис</span>
          </button>
          <button
            type="button"
            className={`share-summary-btn ${copied ? "copied" : ""}`}
            onClick={shareSummary}
            title="Поделиться результатом тренировки текстом"
          >
            {copied ? <Check size={15} /> : <Share2 size={15} />}
            <span>{copied ? "Скопировано!" : "Текст"}</span>
          </button>
        </div>
      </div>

      {showStoryModal && (
        <Modal
          title="Карточка для сторис"
          onClose={() => setShowStoryModal(false)}
        >
          <ShareStoryCardModal
            workout={workout}
            allWorkouts={allWorkouts}
            account={
              account || {
                displayName: "Атлет",
                id: "user",
                email: "",
                revision: 1,
                timeZone: "UTC",
                bodyMassKg: null,
                createdAt: "",
              }
            }
            onClose={() => setShowStoryModal(false)}
          />
        </Modal>
      )}

      <div className="insight-metrics">
        <div>
          <Layers3 size={17} />
          <span>Рабочие</span>
          <b>
            {sets.working}
            <small>подх.</small>
          </b>
        </div>
        <div>
          <Flame size={17} />
          <span>Разминка</span>
          <b>
            {sets.warmup}
            <small>подх.</small>
          </b>
        </div>
        <div>
          <CheckCircle2 size={17} />
          <span>Всего выполнено</span>
          <b>
            {sets.total}
            <small>подх.</small>
          </b>
        </div>
      </div>

      <div className="warmup-volume">
        <div>
          <span>Тоннаж свободных весов</span>
          <b>{fmt(volume.all.total)} кг</b>
        </div>
        <p>
          Рабочие: {fmt(volume.working.total)} кг · Разминка: {fmt(volume.warmup.total)} кг
        </p>
        {volume.all.omittedSets > 0 && (
          <p className="tiny">
            {volume.all.omittedSets} подх. на тренажёрах, с массой тела или неизвестным правилом веса записаны отдельно. Их значения не складываются с килограммами свободных весов.
          </p>
        )}
      </div>

      {!compact && analysis}
      {volume.all.invalidSets > 0 && <p role="status">Исключено повреждённых подходов: {volume.all.invalidSets}. Проверь значения в журнале.</p>}
      {/* R06-REQ05: итог не вытесняет список — мышцы, тренажёры и пояснения про разминку раскрываются по касанию. */}
      <details className="insights-more">
        <summary>{compact ? "Подробнее: нагрузка, сравнение и мышцы" : "Подробнее: мышцы, тренажёры, разминка"}</summary>
        {compact && analysis}
      {report.machineVolume.length > 0 && <section className="session-machine-volume"><h3>Тоннаж на отдельных тренажёрах</h3>
        {report.machineVolume.map((row)=><p key={row.key}>{row.label}: {fmt(row.volume)} кг·повт. · {row.sets} подх.{row.calibratedVolume !== undefined && row.calibrationFactor !== undefined ? ` (с коэф. ×${fmt(row.calibrationFactor)}: ${fmt(row.calibratedVolume)} кг·повт.)` : ""}</p>)}
        <p className="tiny">Значения стека сравниваются только на той же машине в том же варианте движения.</p></section>}
      {report.density.supersetGroups > 0 && <p className="tiny">Групп суперсетов: {report.density.supersetGroups} · {report.density.setsPerMinute === null ? "длительность не указана" : `${fmt(report.density.setsPerMinute)} рабочих подхода/мин`}. Плотность записи не измеряет усталость.</p>}
      {report.muscles.length > 0 && (
        <div className="session-muscle-table">
          <div className="muscle-table-head">
            <span>Прямое участие</span>
            <span>Рабочие</span>
            <span>Разминка</span>
          </div>
          {report.muscles.map((m) => (
            <div key={m.id}>
              <span>
                {m.short}
                {m.indirect > 0 && <small>Помощь: {workingSets(m.indirect)}</small>}
              </span>
              <b>{m.direct || "—"}</b>
              <b className="warmup-value">{m.warmup || "—"}</b>
            </div>
          ))}
        </div>
      )}

      {report.unmappedSets > 0 && (
        <p className="tiny">
          Для {report.unmappedSets} записанных подходов разметка мышц ещё не проверена. Они сохраняются в истории и общем количестве.
        </p>
      )}

      <details className="warmup-science">
        <summary>Как учитывается разминка</summary>
        <p>
          Разминка готовит движение и может улучшать последующие подходы. Все выполненные разминочные подходы входят в количество и внешний тоннаж. На карте выше её прямое участие показано отдельно.
        </p>
        <p>
          Недельный ориентир по умолчанию считает рабочие подходы. Нет доказанного универсального «процента роста» от разминки. Если подход стал полноценным тяжёлым рабочим, измени его тип и укажи реальный RIR.
        </p>
        <a href="https://pubmed.ncbi.nlm.nih.gov/39593476/" target="_blank" rel="noreferrer">
          Viveiros et al., 2024 — исследование разминки
        </a>
        <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7558980/" target="_blank" rel="noreferrer">
          Ribeiro et al., 2020 — жим и присед
        </a>
      </details>
      </details>
    </section>
  );
}
