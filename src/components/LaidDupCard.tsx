import { useId, useMemo, useState } from "react";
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
  type LaidCycleState,
} from "../domain/LaidDupPlan";
import type { EnergyStatus } from "../domain/LaidDupV3";
import { LaidV2Review } from "../domain/LaidV2Review";
import { buildWeekGuide } from "../domain/laidDupGuidance";
import { DAY_NAMES } from "../domain/TrainingProgram";
import type { ScheduledTraining } from "../domain/TrainingCalendar";
import { dateLabel } from "../lib/calendar";
import type { Routine, Workout } from "../lib/types";
import { LaidDayCalendarNote, LaidStatus } from "./LaidStatus";

type CardProps = {
  cycle: Routine[];
  workouts: Workout[];
  today: string;
  accountId?: string;
  busy: boolean;
  todaySlots?: ReadonlyMap<string, ScheduledTraining>;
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
  /** Применить автокоррекцию TM (DUP v2/v3) с текущей недели. */
  onApplyTmUpdates?: (updates: Array<{ lift: "squat" | "bench" | "deadlift" | "ohp"; toMax: number }>) => void;
  /** Удалить весь 6-дневный цикл разом. */
  onDeleteCycle?: () => void;
};

type CycleOverviewProps = {
  state: LaidCycleState;
  restDays: string[];
  doneCount: number;
  missedCount: number;
  dayCount: number;
};

function CycleOverview({ state, restDays, doneCount, missedCount, dayCount }: CycleOverviewProps) {
  const { first, position, totalWeeks, rawWeek, isCurrentDeload } = state;
  const before = position.beforeStart;
  const finished = position.finished && !isCurrentDeload;
  const rolling = LaidDupPlan.usesRollingWeek(first);
  const v3 = first.version === "v3";
  // With the week-six deload explicitly removed, the v3 prescription uses week five.
  const repeatsWeekFive = v3 && rawWeek === 5 && !isCurrentDeload;
  const guide = before
    ? buildWeekGuide(LaidDupPlan.weekPosition(first, 0), {
        version: first.version, light: first.light, totalWeeks, deload: LaidDupPlan.isDeloadWeek(first, 0),
      })
    : repeatsWeekFive
      ? buildWeekGuide({ ...position, raw: 4 }, { version: "v3", totalWeeks })
      : state.weekGuide;
  const week = before
    ? `Старт ${dateLabel(first.startMonday)} · неделя 1 из ${totalWeeks}${v3 ? "" : " · волна 1"}`
    : finished
      ? `Плановый цикл: ${totalWeeks} нед.`
      : rawWeek >= totalWeeks
        ? `Неделя ${rawWeek + 1} · вне плана цикла`
        : v3 || isCurrentDeload
          ? `Неделя ${rawWeek + 1} из ${totalWeeks}`
          : LaidDupPlan.weekLabel(position, { isDeload: isCurrentDeload, totalWeeks, version: first.version });
  const phase = before
    ? "До старта"
    : finished
      ? "Цикл завершён"
      : isCurrentDeload
        ? "Разгрузка"
        : v3
          ? guide.waveTitle
          : LaidDupPlan.WAVE_META[position.wave].title;
  const detail = before
    ? "Ниже — состав и ориентиры первой недели."
    : finished
      ? "В карточках дней — схема последней недели."
      : isCurrentDeload
        ? "Меньше подходов и ниже нагрузка, чтобы восстановиться."
        : repeatsWeekFive
          ? "Разгрузка убрана: действует схема пятой недели."
          : rolling
            ? "Недели меняются по записям тренировок, не по датам."
            : null;
  const guideCopy = finished && v3
    ? "Проверь тренировочные максимумы перед новым циклом."
    : !finished && guide.isDeloadWindow && first.version === "v2"
      ? "В базе — 2×5 (трэп-тяга 2×3) при 75 % ТМ, если вес задан в процентах. В подсобке — половина подходов и на 15 % легче."
      : guide.summary;
  const timeline = Array.from({ length: totalWeeks }, (_, idx) => LaidDupPlan.isDeloadWeek(first, idx));
  const deloadWeeks = timeline.flatMap((deload, idx) => deload ? [`${idx + 1}-я`] : []);

  return (
    <div className={`laid-overview-block${isCurrentDeload && !before ? " is-deload" : ""}`}>
      <div className="laid-cycle-main">
        <div className="laid-cycle-state" aria-live="polite">
          <p className="laid-week">{week}</p>
          <span className={`laid-phase-badge${isCurrentDeload && !before ? " is-deload" : ""}`}>{phase}</span>
        </div>
        {detail ? <p className="laid-cycle-explainer">{detail}</p> : null}
        <div className="laid-cycle-track">
          <div className="laid-progress-meta">
            <span>{rolling ? "Плавающие недели" : "Недели по календарю"}</span>
            {deloadWeeks.length > 0 ? <span className="laid-cycle-deload-key">Разгрузка · {deloadWeeks.join(", ")} нед.</span> : null}
          </div>
          <div className="laid-progress-segments" aria-hidden="true">
            {timeline.map((deload, idx) => {
              const placement = before ? "upcoming" : idx < rawWeek ? "past" : idx === rawWeek ? "active" : "upcoming";
              return <span key={idx} className={`laid-seg ${placement}${deload ? " is-deload" : ""}`} />;
            })}
          </div>
        </div>
        <div className="laid-cycle-readings">
          {!before && !finished ? (
            <div className="laid-progress-meta laid-cycle-tally" role="group" aria-label="Тренировки текущей недели">
              <span className="laid-progress-count">Выполнено: {doneCount} из {dayCount}</span>
              {missedCount > 0 ? <span>Пропущено: {missedCount}</span> : null}
            </div>
          ) : null}
          {restDays.length ? (
            <p className="laid-cycle-rest">
              {restDays.length === 1 ? `В шаблоне выходной ${restDays[0]}` : `Выходные в шаблоне: ${restDays.join(", ")}`}
            </p>
          ) : null}
        </div>
      </div>
      <details className="laid-week-guide-disclosure">
        <summary className="laid-week-guide-summary">
          <span className="laid-week-guide-headline">
            <strong>{finished ? "Ориентиры после цикла" : before ? "Ориентиры первой недели" : "Ориентиры недели"}</strong>
            {!finished ? <span className="laid-guide-inline-meta">{guide.focusTitle}</span> : null}
          </span>
          <ChevronDown size={16} className="laid-disclosure-chevron" aria-hidden="true" />
        </summary>
        <div className="laid-week-guide-details">
          <p className="laid-week-guide-copy">{guideCopy}</p>
          {!finished ? (
            <div className="laid-guide-rules" aria-label="Ориентиры RIR и отдыха">
              <span className="laid-guide-chip is-accent">{guide.baseRir}</span>
              <span className="laid-guide-chip">{guide.auxRir}</span>
              <span className="laid-guide-chip">{guide.restSummary}</span>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}

/** Карточка программы Лейда на экране «Программы»: спокойная иерархия, волна, RIR, состав дня с весами и быстрые действия. */
export function LaidDupCard({
  cycle,
  workouts,
  today,
  accountId,
  busy,
  todaySlots,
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
  const detailsId = useId();
  const [expandedDayId, setExpandedDayId] = useState<string | null>(null);
  const state = useMemo(() => LaidDupPlan.cycleState(cycle, workouts, today), [cycle, workouts, today]);
  const { first, rawWeek, totalWeeks, isCurrentDeload, position, activeMaxes } = state;
  const finished = position.finished && !isCurrentDeload;
  const previewWeek = finished ? state.statusWeek : Math.max(0, rawWeek);
  const previewPosition = LaidDupPlan.weekPosition(first, previewWeek);
  const canToggleDeload = !!onToggleDeloadWeek && !position.beforeStart &&
    rawWeek <= 12 && (first.version !== "v3" || rawWeek < totalWeeks);
  const subs = first.substitutions;
  const subCount = subs ? Object.keys(subs).length : 0;
  const suggestion = useMemo(() => LaidDupPlan.suggestion(first, workouts, today), [first, workouts, today]);
  const tmAutoreg = useMemo(
    () => manualDeload || first.version === "v2" && LaidDupPlan.cycleReturnState(cycle, workouts, today).plan.active
      ? [] : LaidDupPlan.tmAutoregSuggestions(first, workouts, today, { energyStatus, accountId }),
    [first, cycle, workouts, today, energyStatus, accountId, manualDeload],
  );
  const calibrationReady = useMemo(
    () => LaidDupPlan.calibrationReady(first, workouts, today),
    [first, workouts, today],
  );
  const cycleSummary = useMemo(
    () => (finished ? LaidDupPlan.cycleSummary(cycle, workouts, today) : null),
    [finished, cycle, workouts, today],
  );
  const review = useMemo(() => first.version === "v2" ? LaidV2Review.summarize(workouts, first.cycleId) : null, [first.version, first.cycleId, workouts]);
  const restDays = useMemo(() => {
    const scheduled = new Set(cycle.flatMap((r) => r.days));
    return DAY_NAMES.filter((_, weekday) => !scheduled.has(weekday));
  }, [cycle]);
  const v2Return = useMemo(() => {
    if (first.version !== "v2" || isCurrentDeload || position.beforeStart || position.finished) return null;
    const state = LaidDupPlan.cycleReturnState(cycle, workouts, today, { manualDeload });
    return state.plan.active || state.rewind ? state : null;
  }, [first.version, isCurrentDeload, position.beforeStart, position.finished, cycle, workouts, today, manualDeload]);

  const statuses = useMemo(
    () => cycle.map((r) => LaidDupPlan.dayStatus(r, workouts, previewWeek, today)),
    [cycle, workouts, previewWeek, today],
  );
  const doneCount = statuses.filter((s) => s.state === "done").length;
  const missedCount = statuses.filter((s) => s.state === "missed").length;

  const expandedRoutine = expandedDayId ? cycle.find((r) => r.id === expandedDayId) ?? null : null;
  const expandedPreview = useMemo(
    () =>
      expandedRoutine
        ? LaidDupPlan.dayExercisesPreview(expandedRoutine, previewWeek, workouts, today, {
            accountId,
            cycle,
            manualDeload,
          })
        : [],
    [expandedRoutine, previewWeek, workouts, today, accountId, cycle, manualDeload],
  );

  return (
    <m.section
      className="laid-card laid-active-cycle panel"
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
                  ? "Умный DUP v2 · Баланс и защита"
                  : "Дэвид Лейд · DUP"}
            </h3>
            {first.version === "v3" ? (
              <span className="laid-v2-pill">DUP v3 · 5+1</span>
            ) : first.version === "v2" ? (
              <span className="laid-v2-pill">DUP v2</span>
            ) : null}
          </div>
        </div>
      </header>

      <CycleOverview state={state} restDays={restDays} doneCount={doneCount} missedCount={missedCount} dayCount={cycle.length} />

      <div className="laid-actions-main" role="group" aria-label="Управление циклом">
        <m.button
          type="button"
          className={`button secondary ${finished ? "laid-btn-tool" : "laid-btn-schedule"}`}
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
          className={`button secondary ${finished ? "laid-btn-schedule" : "laid-btn-tool"}`}
          whileTap={reduced ? undefined : { scale: 0.985 }}
          onClick={onUpdate}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{finished ? "Начать новый цикл" : "Обновить максимумы"}</span>
        </m.button>
      </div>

      {v2Return ? (
        <div className="laid-suggest" role="status">
          <p>
            {v2Return.plan.active ? (
              <>
                <b>{v2Return.plan.label}:</b> пауза {v2Return.plan.gapDays} дн. — на старте следующей тренировки вес мягче на{" "}
                {Math.round((1 - v2Return.plan.weightMultiplier) * 100)} %, объём снижен (RIR ≥ {v2Return.plan.rirFloor}), чтобы войти в ритм без перегруза.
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
              Сдвинуть старт на неделю {v2Return.rewind.toRawWeek + 1}
            </button>
          ) : null}
        </div>
      ) : null}

      <ul className="laid-days" aria-label={finished ? "Дни последней недели" : position.beforeStart ? "Дни первой недели" : "Тренировки по плану недели"}>
        {cycle.map((r, idx) => {
          const p = r.periodization!;
          const status = statuses[idx];
          const dayPlan = LaidDupPlan.day(p.day, previewWeek, activeMaxes, {
            version: p.version,
            light: p.light,
            substitutions: p.substitutions,
            calibrationLifts: p.calibrationLifts,
            painFlags: p.painFlags,
            deloadWeeks: p.deloadWeeks,
            accountId,
          });
          const waveAux = dayPlan.isDeload
            ? null
            : LaidDupPlan.waveAuxSummary(p.day, previewPosition.inWave, p.substitutions, p.version);
          const isExpanded = expandedDayId === r.id;
          const isToday = status.state === "ahead" && !position.beforeStart && !finished && todaySlots?.has(r.id);
          const exercisePanelId = `${detailsId}-${idx}`;
          const dayTitleId = `${exercisePanelId}-title`;

          return (
            <m.li
              key={r.id}
              className={`laid-day-tile ${status.state}${dayPlan.isDeload ? " is-deload" : ""}${isExpanded ? " is-expanded" : ""}${isToday ? " is-today" : ""}`}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: reduced ? 0 : idx * 0.025 }}
            >
              <div className="laid-day-top">
                <span className="laid-day-title">
                  <b id={dayTitleId}>{LaidDupPlan.dayShort(p.day, p.version)}</b>
                  <span className="laid-day-name">{r.days.length ? r.days.map((d) => DAY_NAMES[d]).join("·") : "—"}</span>
                </span>
                <LaidStatus status={status} isToday={isToday} />
              </div>

              {!finished ? <LaidDayCalendarNote routine={r} status={status} week={previewWeek} today={today} /> : null}
              <span className="laid-day-plan">{LaidDupPlan.compactLine(dayPlan)}</span>
              {waveAux ? <small className="laid-day-sub">{waveAux}</small> : null}

              <div className="laid-day-tile-actions">
                {onStartDay ? (
                  <m.button
                    type="button"
                    className="laid-tile-btn is-start"
                    aria-describedby={dayTitleId}
                    disabled={busy}
                    whileTap={reduced ? undefined : { scale: 0.985 }}
                    onClick={() => onStartDay(r)}
                  >
                    <Play size={14} aria-hidden="true" />
                    <span>Начать</span>
                  </m.button>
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
                  aria-controls={isExpanded ? exercisePanelId : undefined}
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
                <div id={exercisePanelId} className="laid-day-exercises" role="region" aria-label={`Упражнения: ${LaidDupPlan.dayShort(p.day, p.version)}`}>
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

      <div className="laid-cycle-maxes">
        <p className="laid-cycle-maxes-heading">Рабочие максимумы цикла</p>
        <div className="laid-card-maxes" role="group" aria-label="Рабочие максимумы цикла">
          {(["squat", "bench", "deadlift", "ohp"] as const).map((lift) => {
            const liftMode = LaidDupPlan.liftModeOf(first, lift);
            return (
              <button
                key={lift}
                type="button"
                className={`laid-mini-max${LaidDupPlan.isLiftSubstituted(lift, subs, first.version) ? " is-replaced" : ""}${liftMode !== "percent_1rm" ? " is-mode" : ""}`}
                onClick={onUpdate}
                title={finished ? "Начать новый цикл" : "Обновить максимумы"}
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
      </div>

      {review && review.sets > 0 && (
        <details className="laid-disclosure">
          <summary>Фактические паузы и прогрессия</summary>
          <p className="tiny">Подходы: {review.sets} · RIR указан: {review.explicit} · RIR 0: {review.zeroRir} · Пауза измерена: {review.measured} · Сопоставима: {review.comparable}.</p>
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
          <p className="tiny laid-deload-hint">{LaidDupPlan.DELOAD_NOTICE}</p>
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

        {tmAutoreg.length > 0 && onApplyTmUpdates ? (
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
              <b>{first.version === "v3" ? "Авторегуляция TM (DUP v3):" : "Автокоррекция TM (DUP v2):"}</b>{" "}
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
              Применить ТМ с недели {first.version === "v2" ? LaidDupPlan.rawWeekStart(first, position.week + 1) + 1 : Math.min(totalWeeks, position.week + 2)}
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

      {first.version !== "v3" && onUpgradeToV3 ? (
        <div className="laid-v2-upgrade-bar">
          <div className="laid-v2-upgrade-copy">
            <b>Обновить до «DUP v3 · Hypertrophy Max»</b>
            <span>5 дн. PPL+UL (55–60 мин), 8 сетов на сред. дельту, авторегуляция топ-сета + RIR Ramp 3→0, −29 % на поясницу.</span>
          </div>
          <button
            type="button"
            className="button secondary laid-v3-upgrade-btn"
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
            <span>−68 % на поясницу, икры/пресс/задняя дельта, без синглов 1ПМ, разгрузка на 7-й нед.</span>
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

      {canToggleDeload || onDeleteCycle ? (
        <div className="laid-card-toolbar">
          <div className="laid-card-utilities">
            {onToggleDeloadWeek && canToggleDeload ? (
              <button
                type="button"
                className="laid-utility-btn"
                disabled={busy}
                onClick={() => onToggleDeloadWeek(rawWeek, !isCurrentDeload)}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>
                  {isCurrentDeload
                    ? `Убрать разгрузку нед. ${rawWeek + 1}`
                    : finished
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
        </div>
      ) : null}
    </m.section>
  );
}
