import { v2RecoveryReview } from "../domain/LaidV2Recovery";
import { LaidV2Review } from "../domain/LaidV2Review";
import { useMemo, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  ArrowLeftRight,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  Eye,
  Pencil,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  LaidDupPlan,
  LAID_WEEKS,
  type LaidCalibrationGraduation,
} from "../domain/LaidDupPlan";
import type { EnergyStatus } from "../domain/LaidDupV3";
import { DAY_NAMES } from "../domain/TrainingProgram";
import { dateLabel } from "../lib/calendar";
import type { Routine, Workout } from "../lib/types";
import { LaidTmReview } from "./LaidTmReview";
import { LaidStatus } from "./LaidStatus";

type CardProps = {
  cycle: Routine[];
  workouts: Workout[];
  today: string;
  accountId?: string;
  busy: boolean;
  onSchedule: () => void;
  onEditDays: () => void;
  onEditSubstitutions?: (focusOriginalId?: string) => void;
  onUpdate: () => void;
  /** Подсказка «Можно обновить максимум»: пересчитать план с текущей недели. */
  onRecalc: () => void;
  /** Быстрый старт конкретного дня цикла прямо из карточки. */
  onStartDay?: (routine: Routine) => void;
  /** Превью конкретного дня цикла (силуэт мышц, недельный объём и EWMA). */
  onPreviewDay?: (routine: Routine) => void;
  /** Быстрое редактирование конкретного дня цикла прямо из карточки. */
  onEditDay?: (routine: Routine) => void;
  /** Автовыпуск из «Калибровки по RIR»: применить ТМ 92,5 % и включить проценты DUP. */
  onGraduateCalibration?: (graduations: LaidCalibrationGraduation[], fromWeek: number) => void;
  /** Вставить или отменить разгрузочную неделю цикла. */
  onToggleDeloadWeek?: (rawWeek: number, enable: boolean) => void;
  /** В один клик улучшить существующий классический цикл до «Умного DUP v2». */
  onUpgradeToV2?: () => void;
  /** В один клик обновить существующий цикл (v1 или v2) до 5-дневного «DUP v3 · Hypertrophy Max». */
  onUpgradeToV3?: () => void;
  /** Текущий энергостатус (из Тяга v5) для демпфирования авторегуляции TM в v2/v3. */
  energyStatus?: EnergyStatus;
  /** Активна ли ручная разгрузка в текущей дате (чтобы не дублировать detraining). */
  manualDeload?: boolean;
  /** Сдвинуть старт цикла после долгой паузы на целевую неделю. */
  onRewindStart?: (newStartMonday: string, targetWeekNumber: number) => void;
  /** Применить автокоррекцию TM (DUP v2/v3) для будущей недели. */
  onApplyTmUpdates?: (updates: Array<{ lift: "squat" | "bench" | "deadlift" | "ohp"; toMax: number }>) => void;
  /** Удалить весь 6-дневный цикл разом. */
  onDeleteCycle?: () => void;
};

/** Карточка программы Лейда на экране «Программы»: спокойная иерархия, волна, RIR, состав дня с весами и быстрые действия. */
export function LaidDupCard({
  cycle,
  workouts,
  today,
  accountId,
  busy,
  onSchedule,
  onEditDays,
  onEditSubstitutions,
  onUpdate,
  onRecalc,
  onStartDay,
  onPreviewDay,
  onEditDay,
  onGraduateCalibration,
  onToggleDeloadWeek,
  onUpgradeToV2,
  onUpgradeToV3,
  energyStatus,
  manualDeload,
  onRewindStart,
  onApplyTmUpdates,
  onDeleteCycle,
}: CardProps) {
  const reduced = useReducedMotion();
  const [expandedDayId, setExpandedDayId] = useState<string | null>(null);
  const state = useMemo(() => LaidDupPlan.cycleState(cycle, workouts, today), [cycle, workouts, today]);
  const { first, rawWeek, totalWeeks, isCurrentDeload, position, activeMaxes, statusWeek, weekGuide } = state;
  const subs = first.substitutions;
  const subCount = subs ? Object.keys(subs).length : 0;
  const suggestion = useMemo(() => LaidDupPlan.suggestion(first, workouts, today), [first, workouts, today]);
  const tmReview = useMemo(() => {
    if (manualDeload) return null;
    if (first.version !== "v2") return null;
    if (LaidDupPlan.cycleReturnState(cycle, workouts, today).plan.active) return null;
    return LaidDupPlan.v2TmChanges(first, workouts, today, { energyStatus, accountId });
  }, [first, cycle, workouts, today, energyStatus, accountId, manualDeload]);
  const tmAutoreg = useMemo(() => first.version === "v3" && !manualDeload
    ? LaidDupPlan.tmAutoregSuggestions(first, workouts, today, { energyStatus, accountId }) : [],
    [first, workouts, today, energyStatus, accountId, manualDeload]);
  const calibrationReady = useMemo(
    () => LaidDupPlan.calibrationReady(first, workouts, today),
    [first, workouts, today],
  );
  const cycleSummary = useMemo(
    () => (position.finished ? LaidDupPlan.cycleSummary(cycle, workouts, today) : null),
    [position.finished, cycle, workouts, today],
  );
  const review = useMemo(() => first.version === "v2" ? LaidV2Review.summarize(workouts, first.cycleId) : null, [first.version, first.cycleId, workouts]);
  const waveMeta = LaidDupPlan.WAVE_META[position.wave];
  const restDay = useMemo(() => LaidDupPlan.restWeekday(LaidDupPlan.slotsFromCycle(cycle)), [cycle]);
  const v2Return = useMemo(() => {
    if (first.version !== "v2" || isCurrentDeload || position.beforeStart || position.finished) return null;
    const state = LaidDupPlan.cycleReturnState(cycle, workouts, today, { manualDeload });
    return state.plan.active || state.rewind ? state : null;
  }, [first.version, isCurrentDeload, position.beforeStart, position.finished, cycle, workouts, today, manualDeload]);

  const reviewWeek = useMemo(() => manualDeload || v2Return ? null : v2RecoveryReview(state, workouts, today),
    [manualDeload, v2Return, state, workouts, today]);
  const nextIsDeload = first.version === "v2" && !position.beforeStart && !position.finished &&
    LaidDupPlan.isDeloadWeek(first, rawWeek + 1);

  const statuses = useMemo(
    () => cycle.map((r) => LaidDupPlan.dayStatus(r, workouts, statusWeek, today)),
    [cycle, workouts, statusWeek, today],
  );
  const doneCount = statuses.filter((s) => s.state === "done").length;

  const expandedRoutine = expandedDayId ? cycle.find((r) => r.id === expandedDayId) ?? null : null;
  const expandedPreview = useMemo(
    () =>
      expandedRoutine
        ? LaidDupPlan.dayExercisesPreview(expandedRoutine, statusWeek, workouts, today, {
            accountId,
            cycle,
            manualDeload,
          })
        : [],
    [expandedRoutine, statusWeek, workouts, today, accountId, cycle, manualDeload],
  );

  return (
    <m.section
      className="laid-card panel"
      aria-label="Программа Дэвида Лейда"
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <header className="laid-card-head">
        <div className="laid-card-title-group">
          <div className="laid-card-title-row">
            <h3>
              {first.version === "v3"
                ? "Дэвид Лейд · DUP v3 (Hypertrophy Max)"
                : first.version === "v2"
                  ? "Умный DUP v2 · Три волны"
                  : "Дэвид Лейд · DUP"}
            </h3>
            {first.version === "v3" ? (
              <span className="laid-v2-pill">DUP v3 · 5+1</span>
            ) : first.version === "v2" ? (
              <span className="laid-v2-pill">DUP v2</span>
            ) : null}
          </div>
          <p className="laid-week" aria-live="polite">
            {position.beforeStart
              ? `Старт ${dateLabel(first.startMonday)} · неделя 1 из ${totalWeeks}${first.version === "v3" ? " · 5+1" : " · волна 1"}`
              : LaidDupPlan.weekLabel(position, { isDeload: isCurrentDeload, totalWeeks, version: first.version })}
            {LaidDupPlan.usesRollingWeek(first) ? " · плавающая" : ""}
          </p>
        </div>
        <span className={`laid-phase-badge${isCurrentDeload || position.finished ? " is-deload" : ""}`}>
          {position.finished
            ? "Цикл закончен"
            : isCurrentDeload
              ? `Неделя ${rawWeek + 1} · Разгрузка`
              : first.version === "v3"
                ? weekGuide.badge
                : `Волна ${position.wave} · ${waveMeta.title}`}
        </span>
      </header>

      {first.version !== "v3" && onUpgradeToV3 ? (
        <div className="laid-v2-upgrade-bar">
          <div className="laid-v2-upgrade-copy">
            <b>Обновить до «DUP v3 · Hypertrophy Max»</b>
            <span>Пять тренировок в неделю. Выходные в четверг и воскресенье. Разгрузка на шестой неделе.</span>
          </div>
          <button
            type="button"
            className="button primary laid-v3-upgrade-btn"
            disabled={busy}
            onClick={onUpgradeToV3}
          >
            <Sparkles size={14} aria-hidden="true" />
            На v3
          </button>
        </div>
      ) : null}

      {first.version !== "v2" && first.version !== "v3" && onUpgradeToV2 ? (
        <div className="laid-v2-upgrade-bar">
          <div className="laid-v2-upgrade-copy">
            <b>Улучшить до «Умного DUP v2»</b>
            <span>Шесть тренировок в неделю. Трэп-гриф и тяга с упором грудью вместо двух становых с пола.</span>
          </div>
          <button
            type="button"
            className="button secondary laid-v2-upgrade-btn"
            disabled={busy}
            onClick={onUpgradeToV2}
          >
            <Sparkles size={14} aria-hidden="true" />
            Улучшить
          </button>
        </div>
      ) : null}

      <div className={`laid-overview-block${weekGuide.isDeloadWindow ? " is-deload" : ""}`}>
        <div className="laid-progress-segments" aria-hidden="true">
          {Array.from({ length: totalWeeks }, (_, idx) => {
            const segDeload = LaidDupPlan.isDeloadWeek(first, idx);
            const stateSeg = position.beforeStart
              ? "upcoming"
              : position.finished || idx < rawWeek
                ? "past"
                : idx === rawWeek
                  ? "active"
                  : "upcoming";
            const deloadsUpTo = (first.deloadWeeks ?? []).filter((w) => w <= idx).length;
            const waveEnd = !segDeload && (idx - deloadsUpTo === 2 || idx - deloadsUpTo === 5);
            return (
              <span
                key={idx}
                className={`laid-seg ${stateSeg}${waveEnd ? " wave-end" : ""}${segDeload ? " is-deload" : ""}`}
              >
                {stateSeg === "past" || stateSeg === "active" ? (
                  <m.span
                    className="laid-seg-fill"
                    initial={reduced ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.26, delay: reduced ? 0 : idx * 0.025 }}
                  />
                ) : null}
              </span>
            );
          })}
        </div>

        <div className="laid-progress-meta">
          <span>
            {first.version === "v3"
              ? "5+1 нед. (PPL + Upper/Lower) · отдых Чт и Вс"
              : totalWeeks > LAID_WEEKS
                ? `3 волны + разгрузка (${totalWeeks} нед.)`
                : "В1 (1–3) · В2 (4–6) · В3 (7–9)"}
            {first.version !== "v3" && restDay !== null ? ` · выходной ${DAY_NAMES[restDay]}` : ""}
          </span>
          <span className="laid-progress-count">
            {doneCount}/{cycle.length} на неделе
          </span>
        </div>

        <details className="laid-week-guide-disclosure">
          <summary className="laid-week-guide-summary">
            <span className="laid-week-guide-headline">
              <strong>{weekGuide.focusTitle}</strong>
              <span className="laid-guide-inline-meta">
                {weekGuide.baseRir} · {weekGuide.auxRir.replace("Подсобка и тренажёры: ", "Подсобка: ")}
              </span>
            </span>
            <ChevronDown size={16} className="laid-disclosure-chevron" aria-hidden="true" />
          </summary>
          <div className="laid-week-guide-details">
            <p className="laid-week-guide-copy">{weekGuide.summary}</p>
            <div className="laid-guide-rules" aria-label="Ориентиры RIR и отдыха">
              <span className="laid-guide-chip is-accent">{weekGuide.baseRir}</span>
              <span className="laid-guide-chip">{weekGuide.auxRir}</span>
              <span className="laid-guide-chip">{weekGuide.restSummary}</span>
            </div>
          </div>
        </details>
      </div>

      {v2Return ? (
        <div className="laid-suggest" role="status">
          <p>
            {v2Return.plan.active ? (
              <>
                <b>Возврат · тренировка {v2Return.sessionIndex} из {v2Return.plan.rampSessions}</b><br />
                После паузы {v2Return.plan.gapDays} дн. — около −{Math.round((1 - v2Return.plan.weightMultiplier) * 100)} % к весу,
                запас от {v2Return.plan.rirFloor} повт. ТМ не меняется. На карточках — план, если начать сейчас.
              </>
            ) : v2Return.rewind ? (
              <>
                <b>Долгий перерыв:</b> календарь уже на неделе {v2Return.rewind.fromRawWeek + 1} — можно вернуть план на неделю {v2Return.rewind.toRawWeek + 1}, чтобы не прыгать сразу на пик.
              </>
            ) : null}
          </p>
          {v2Return.rewind && onRewindStart ? (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => onRewindStart(v2Return.rewind!.newStartMonday, v2Return.rewind!.toRawWeek + 1)}
            >
              Сдвинуть старт на неделю&nbsp;{v2Return.rewind.toRawWeek + 1}
            </button>
          ) : null}
        </div>
      ) : null}

      {reviewWeek && onToggleDeloadWeek ? (
        <m.div className="laid-suggest laid-recovery-review" initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <p><b>Облегчить неделю с {dateLabel(reviewWeek.starts)}?</b><br />
            За 14 дней в каждом из этих движений два последних сопоставимых топ-сета оказались тяжелее плана:</p>
          <ul>
            {reviewWeek.pairs.map(({ lift, dates }) => (
              <li key={lift}>{LaidDupPlan.liftLabel(lift, subs, "v2")} · {dates.map(d => dateLabel(d)).join(" и ")}</li>
            ))}
          </ul>
          <p>Если добавить разгрузку, цикл продлится на неделю. Там, где вес задан в процентах, — два подхода по 75 % ТМ. Без подтверждения календарь не изменится.</p>
          <button type="button" className="button secondary" disabled={busy} onClick={() => onToggleDeloadWeek(reviewWeek.next, true)}>
            Добавить разгрузку на неделю&nbsp;{reviewWeek.next + 1}
          </button>
        </m.div>
      ) : nextIsDeload && onToggleDeloadWeek ? (
        <div className="laid-suggest" role="status">
          <p><b>Неделя {rawWeek + 2} · разгрузка</b><br />Там, где вес задан в процентах, — два подхода по 75 % ТМ. Текущая неделя без изменений.</p>
          <button type="button" className="button secondary" disabled={busy} onClick={() => onToggleDeloadWeek(rawWeek + 1, false)}>
            Отменить разгрузку на неделе&nbsp;{rawWeek + 2}
          </button>
        </div>
      ) : null}

      <div className="laid-card-maxes" aria-label="Рабочие максимумы цикла">
        {(["squat", "bench", "deadlift", "ohp"] as const).map((lift) => {
          const liftMode = LaidDupPlan.liftModeOf(first, lift);
          return (
            <button
              key={lift}
              type="button"
              className={`laid-mini-max${LaidDupPlan.isLiftSubstituted(lift, subs, first.version) ? " is-replaced" : ""}${liftMode !== "percent_1rm" ? " is-mode" : ""}`}
              onClick={onUpdate}
              title="Нажми, чтобы обновить максимумы"
            >
              <small>{LaidDupPlan.liftLabel(lift, subs, first.version)}</small>
              <strong>
                {liftMode === "calibration"
                  ? "Калибровка"
                  : liftMode === "pain"
                    ? "Щадяще"
                    : liftMode === "rir_range"
                      ? "По RIR"
                      : `${LaidDupPlan.kg(activeMaxes[lift])} кг`}
              </strong>
            </button>
          );
        })}
      </div>

      <ul className="laid-days">
        {cycle.map((r, idx) => {
          const p = r.periodization!;
          const status = statuses[idx];
          const originalDay = LaidDupPlan.day(p.day, rawWeek, activeMaxes, {
            version: p.version,
            light: p.light,
            substitutions: p.substitutions,
            calibrationLifts: p.calibrationLifts,
            painFlags: p.painFlags,
            deloadWeeks: p.deloadWeeks,
            accountId,
          });
          const dayPlan = LaidDupPlan.returnDay(originalDay, status.state === "done" ? null : v2Return?.plan, accountId);
          const waveAux = dayPlan.isDeload
            ? null
            : LaidDupPlan.waveAuxSummary(p.day, position.inWave, p.substitutions, p.version);
          const isExpanded = expandedDayId === r.id;

          return (
            <m.li
              key={r.id}
              className={`laid-day-tile ${status.state}${dayPlan.isDeload ? " is-deload" : ""}${isExpanded ? " is-expanded" : ""}`}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: reduced ? 0 : idx * 0.025 }}
            >
              <div className="laid-day-top">
                <span className="laid-day-title">
                  <b>{LaidDupPlan.dayShort(p.day, p.version)}</b>
                  <span className="laid-day-name">{r.days.length ? r.days.map((d) => DAY_NAMES[d]).join("·") : "—"}</span>
                </span>
                <LaidStatus status={status} />
              </div>

              <span className="laid-day-plan">{dayPlan !== originalDay ? "Возврат · " : ""}{LaidDupPlan.compactLine(dayPlan)}</span>
              {waveAux ? <small className="laid-day-sub">{waveAux}</small> : null}

              <div className="laid-day-tile-actions">
                {onStartDay ? (
                  <button
                    type="button"
                    className="laid-tile-btn is-start"
                    disabled={busy}
                    onClick={() => onStartDay(r)}
                  >
                    <Play size={14} aria-hidden="true" />
                    <span>Начать</span>
                  </button>
                ) : null}
                {onPreviewDay ? (
                  <button
                    type="button"
                    className="laid-tile-btn is-icon"
                    disabled={busy}
                    aria-label={`Превью дня: ${LaidDupPlan.dayShort(p.day, p.version)}`}
                    title="Превью мышц и недельного объёма"
                    onClick={() => onPreviewDay(r)}
                  >
                    <Eye size={15} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`laid-tile-btn is-icon${isExpanded ? " is-active" : ""}`}
                  aria-expanded={isExpanded}
                  aria-label={`Состав и веса: ${LaidDupPlan.dayShort(p.day, p.version)}`}
                  title="Состав дня, веса и RIR"
                  onClick={() => setExpandedDayId(isExpanded ? null : r.id)}
                >
                  <ChevronDown size={16} className={isExpanded ? "is-rotated" : ""} aria-hidden="true" />
                </button>
                {onEditDay ? (
                  <button
                    type="button"
                    className="laid-tile-btn is-icon"
                    disabled={busy}
                    aria-label={`Править ${LaidDupPlan.dayShort(p.day, p.version)}`}
                    title={`Править ${LaidDupPlan.dayShort(p.day, p.version)}`}
                    onClick={() => onEditDay(r)}
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {isExpanded ? (
                <div className="laid-day-exercises" role="region" aria-label={`Упражнения: ${LaidDupPlan.dayShort(p.day, p.version)}`}>
                  <ul className="laid-day-ex-list">
                    {expandedPreview.map((item) => (
                      <li key={item.exerciseId} className={`laid-day-ex-row${item.role === "lift" ? " is-lift" : ""}`}>
                        <div className="laid-day-ex-main">
                          <span className="laid-day-ex-name">
                            {item.name}
                            {item.supersetTag ? (
                              <span className="laid-v2-pill" style={{ marginInlineStart: 6 }}>
                                {item.supersetTag}
                              </span>
                            ) : null}
                            {item.lengthenedPartials ? (
                              <span className="laid-v2-pill" style={{ marginInlineStart: 4 }}>
                                LP
                              </span>
                            ) : null}
                          </span>
                          <span className="laid-day-ex-meta">
                            <span>{item.setsRepsLabel}</span>
                            <span className={`laid-day-ex-weight source-${item.weightSource}`}>{item.weightLabel}</span>
                            <span className="laid-day-ex-rir">{item.rirLabel}</span>
                          </span>
                        </div>
                        {onEditSubstitutions ? (
                          <button
                            type="button"
                            className="laid-day-ex-swap"
                            aria-label={`Заменить ${item.name}`}
                            title="Заменить упражнение в цикле"
                            onClick={() => onEditSubstitutions(item.originalId)}
                          >
                            <ArrowLeftRight size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </m.li>
          );
        })}
      </ul>

      {review && review.sets > 0 && (
        <details className="laid-disclosure">
          <summary>Фактические паузы и прогрессия</summary>
          <p className="tiny">Подходы: {review.sets} · RIR указан: {review.explicit} · RIR 0: {review.zeroRir} · Пауза измерена: {review.measured} · Сопоставима: {review.comparable}.</p>
          <p className="tiny">ТМ меняется только по двум сопоставимым тяжёлым подходам за 28 дней. Отметь окончание разминки и старт подхода, затем укажи RIR. Дополнительные повторы не обязательны.</p>
          <p className="tiny">Теневой расчёт: прежняя двойная прогрессия допустила бы прибавку в {review.legacyBumps} сетах; в {review.withheldBumps} из них новая проверка не засчитывает сигнал. Это сравнение правил, не результаты новых назначений.</p>
        </details>
      )}
      {cycleSummary ? (
        <div className="laid-cycle-summary" role="status">
          <div className="laid-cycle-summary-head">
            <strong>Итоги цикла · {totalWeeks} нед.</strong>
            <span>
              {cycleSummary.completedSessions} / {cycleSummary.plannedSessions} трен. ({cycleSummary.adherencePct} %)
              {cycleSummary.totalTonnageKg > 0
                ? ` · ${LaidDupPlan.kg(Math.round(cycleSummary.totalTonnageKg / 100) / 10)} т`
                : ""}
            </span>
          </div>
          <ul className="laid-summary-lifts">
            {cycleSummary.lifts.map((item) => (
              <li key={item.lift}>
                <small>{item.name}</small>
                <strong>
                  {item.bestE1rm !== null
                    ? `${first.version === "v2" ? "e1RM ≈ " : ""}${LaidDupPlan.kg(item.bestE1rm)} кг`
                    : `${first.version === "v2" ? "Стартовый ТМ " : ""}${LaidDupPlan.kg(item.startMax)} кг`}
                </strong>
                <span>
                  {first.version === "v2" && item.suggestedNextTm !== null ? `Новый цикл: ТМ ≈ ${LaidDupPlan.kg(item.suggestedNextTm)} кг`
                    : item.deltaKg !== null && item.deltaKg !== 0
                    ? `${item.deltaKg > 0 ? "+" : ""}${LaidDupPlan.kg(item.deltaKg)} кг`
                    : item.suggestedNextTm !== null
                      ? `ТМ ≈ ${LaidDupPlan.kg(item.suggestedNextTm)} кг`
                      : "нет записей"}
                </span>
              </li>
            ))}
          </ul>
          {first.version !== "v2" && first.version !== "v3" && <p className="tiny laid-deload-hint">{LaidDupPlan.DELOAD_NOTICE}</p>}
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {calibrationReady.length > 0 && onGraduateCalibration ? (
          <m.div
            key="cal-grad"
            className="laid-suggest laid-calibration-banner"
            role="status"
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            <p>
              <b>Калибровка по RIR завершена:</b>{" "}
              {calibrationReady
                .map(
                  (g) =>
                    `${g.exerciseName} → ТМ ${LaidDupPlan.kg(g.suggestedTm)} кг (1ПМ ${LaidDupPlan.kg(g.estimated1Rm)} кг)`,
                )
                .join("; ")}
              .
            </p>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => {
                const calWeek = position.beforeStart
                  ? 0
                  : Math.min(LAID_WEEKS - 1, position.week + (isCurrentDeload ? 1 : 0));
                onGraduateCalibration(calibrationReady, calWeek);
              }}
            >
              <Sparkles size={15} aria-hidden="true" />
              Включить % DUP с недели {position.beforeStart ? 1 : LaidDupPlan.rawWeekStart(first, Math.min(LAID_WEEKS - 1, position.week + (isCurrentDeload ? 1 : 0))) + 1}
            </button>
          </m.div>
        ) : null}

        {tmReview && (tmReview.scheduled.length > 0 || (tmReview.updates.length > 0 && onApplyTmUpdates)) ? (
          <LaidTmReview
            key="v2-tm-review"
            updates={tmReview.updates}
            scheduled={tmReview.scheduled}
            week={LaidDupPlan.rawWeekStart(first, tmReview.fromWeek) + 1}
            plan={first}
            accountId={accountId}
            busy={busy}
            onApply={onApplyTmUpdates}
          />
        ) : tmAutoreg.length > 0 && onApplyTmUpdates ? (
          <m.div
            key="tm-autoreg"
            className="laid-suggest"
            role="status"
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            <p>
              <b>Авторегуляция TM (DUP v3):</b>{" "}
              {tmAutoreg
                .map(
                  (u) =>
                    `${LaidDupPlan.liftLabel(u.lift, subs, first.version)} ${LaidDupPlan.kg(u.fromMax)} → ${LaidDupPlan.kg(u.toMax)} кг (${u.changePct > 0 ? "+" : ""}${Math.round(u.changePct * 1000) / 10} %)${u.triggerDeloadFlag ? " · нужна разгрузка" : ""}`,
                )
                .join("; ")}
              .
            </p>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() =>
                onApplyTmUpdates(tmAutoreg.map((u) => ({ lift: u.lift, toMax: u.toMax })))
              }
            >
              Применить ТМ с недели {Math.min(totalWeeks, position.week + 2)}
            </button>
          </m.div>
        ) : suggestion.length ? (
          <m.div
            key="suggest"
            className="laid-suggest"
            role="status"
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            <p>
              <b>Можно обновить максимум:</b>{" "}
              {suggestion.map((s) => `${LaidDupPlan.liftLabel(s.lift, subs, first.version)} ${LaidDupPlan.kg(s.from)} → ${LaidDupPlan.kg(s.to)} кг`).join("; ")}.
            </p>
            <button type="button" className="button secondary" disabled={busy} onClick={onRecalc}>
              Пересчитать с недели {position.beforeStart ? 1 : position.week + 1}
            </button>
            <p className="tiny laid-window">Оценка — по подходам {LaidDupPlan.windowText(LaidDupPlan.SUGGEST_DAYS)}.</p>
          </m.div>
        ) : null}
      </AnimatePresence>

      <div className="laid-card-toolbar">
        <div className="laid-actions-main">
          <m.button
            type="button"
            className="button secondary laid-btn-schedule"
            whileTap={reduced ? undefined : { scale: 0.985 }}
            onClick={onSchedule}
          >
            <CalendarDays size={16} aria-hidden="true" />
            <span>Расписание ({totalWeeks} нед.)</span>
          </m.button>
          <m.button
            type="button"
            className="button secondary laid-btn-tool"
            whileTap={reduced ? undefined : { scale: 0.985 }}
            onClick={onEditDays}
          >
            <ArrowUpDown size={15} aria-hidden="true" />
            <span>Дни недели</span>
          </m.button>
          {onEditSubstitutions ? (
            <m.button
              type="button"
              className="button secondary laid-btn-tool"
              whileTap={reduced ? undefined : { scale: 0.985 }}
              onClick={() => onEditSubstitutions()}
            >
              <ArrowLeftRight size={15} aria-hidden="true" />
              <span>{subCount > 0 ? `Замены (${subCount})` : "Замены"}</span>
            </m.button>
          ) : null}
          <m.button
            type="button"
            className="button secondary laid-btn-tool"
            whileTap={reduced ? undefined : { scale: 0.985 }}
            onClick={onUpdate}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>{position.finished ? "Начать новый цикл" : "Обновить максимумы"}</span>
          </m.button>
        </div>

        {(onToggleDeloadWeek && !position.beforeStart && rawWeek <= 12) || onDeleteCycle ? (
          <div className="laid-card-utilities">
            {onToggleDeloadWeek && !position.beforeStart && rawWeek <= 12 ? (
              <button
                type="button"
                className="laid-utility-btn"
                disabled={busy || (!isCurrentDeload && (first.deloadWeeks?.length ?? 0) >= 3)}
                onClick={() => onToggleDeloadWeek(rawWeek, !isCurrentDeload)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>
                  {isCurrentDeload
                    ? `Убрать разгрузку нед. ${rawWeek + 1}`
                    : position.finished
                      ? `Разгрузка (нед. ${rawWeek + 1})`
                      : `Вставить разгрузку (нед. ${rawWeek + 1})`}
                </span>
              </button>
            ) : null}
            {onDeleteCycle ? (
              <button
                type="button"
                className="laid-utility-btn is-danger"
                disabled={busy}
                onClick={onDeleteCycle}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Удалить цикл</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </m.section>
  );
}
