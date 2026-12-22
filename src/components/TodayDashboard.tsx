import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Brain,
  Play,
  Plus,
  ClipboardCheck,
  LayoutList,
  Layers3,
  Dumbbell,
  CalendarDays,
  Pill,
  Flame,
  Trophy,
  Clock,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { SmartCoach } from "../domain/SmartCoach";
import { useSeriesGoals } from "../hooks/useSeriesGoals";
import { StrengthTotal } from "../domain/StrengthTotal";
import { PersonalRecordsCalculator } from "../domain/PersonalRecords";
import type { DeloadPlanRecord } from "../domain/DeloadPlan";
import { MuscleReadiness } from "../domain/MuscleReadiness";
import { PlanLine } from "../domain/PlanLine";
import { DateText } from "../domain/DateText";
import { BackdatedWorkout } from "../domain/BackdatedWorkout";
import { WorkoutFlow } from "../domain/WorkoutFlow";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import { SupplementsStore, type SupplementsState } from "../domain/Supplements";
import { elapsedMs, type Draft } from "../lib/draft";
import { calendarWeek, dateWindowLabel, entryName, exerciseForEntry, fmt, localDate, workingSets, type Muscle, type Routine, type Settings, type Workout } from "../lib/model";
import { useLiveClock, useNow, useStorageRevision } from "../lib/useNow";
import { deviceJournal } from "../features/navigation/journalNavigation";
import { quantity, quantityWord } from "../lib/quantity";
import plate from "../assets/tyaga-plate.webp";
import WeeklyActivityBar from "./WeeklyActivityBar";
import WorkoutPreviewCard from "./WorkoutPreviewCard";
import JointGuardCard from "./JointGuardCard";
import { DeviceJournalStatus, DeviceQuickStarts } from "./DeviceToday";

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/** Изолированный живой таймер на карточке «В работе», чтобы не перерисовывать весь экран каждую секунду. */
function LiveDraftChip({ draft, timeZone }: { draft: Draft; timeZone?: string }) {
  const manual = BackdatedWorkout.manualDuration(draft, timeZone);
  const running = !manual && draft.clock.runningSince !== null;
  const now = useNow(running);

  const text = manual
    ? BackdatedWorkout.durationText(draft)
    : formatClock(Math.floor(elapsedMs(draft, now) / 1000));

  return (
    <span className={`hero-live-timer${running ? " is-running" : ""}`}>
      <Clock size={13} aria-hidden="true" />
      <span>{draft.idleReview ? `Автопауза · ${text}` : text}</span>
    </span>
  );
}

type Props = {
  demo?: boolean;
  timeZone?: string;
  accountId?: string;
  bodyMassKg?: number | null;
  volumeReferences?: Settings["volumeReferences"];
  workouts: Workout[];
  routines?: Routine[];
  supplements?: SupplementsState;
  today?: string;
  now?: Date;
  recent: ReactNode;
  hasRecent: boolean;
  draft?: Workout;
  draftObj?: Draft | null;
  plan: Workout | null;
  completed?: Workout;
  sources: Array<"history" | "plan">;
  hasPrograms: boolean;
  nextProgram?: { label: string; date: string };
  deloadLine?: string | null;
  deload?: DeloadPlanRecord | null;
  load: { done: number; goal: number; totalZones?: number };
  onStart: () => void;
  favorites: readonly string[];
  onRepeat: (workout: Workout) => void;
  onStartExercise: (exerciseId: string) => void;
  onRestoreJournal: () => void;
  onOpenWorkout: (workout: Workout) => void;
  onEmpty: () => void;
  onPrograms: () => void;
  onProgress: () => void;
  onProgressOverview?: () => void;
  onOpenCoach?: () => void;
  onOpenSupplements?: () => void;
  onHistory: () => void;
};

export default function TodayDashboard({
  demo,
  timeZone,
  accountId,
  bodyMassKg,
  volumeReferences,
  workouts,
  routines = [],
  supplements,
  today: todayProp,
  now: nowProp,
  recent,
  hasRecent,
  draft,
  draftObj,
  plan,
  completed,
  sources,
  hasPrograms,
  nextProgram,
  deloadLine,
  deload,
  load,
  onStart,
  favorites,
  onRepeat,
  onStartExercise,
  onRestoreJournal,
  onOpenWorkout,
  onEmpty,
  onPrograms,
  onProgress,
  onProgressOverview,
  onOpenCoach,
  onOpenSupplements,
  onHistory,
}: Props) {
  const reduceMotion = useReducedMotion();
  const [showAllPreview, setShowAllPreview] = useState(false);
  // Выбор при первом открытии. После этого поворот телефона не сбрасывает раскрытый прогноз.
  const [forecastOpen, setForecastOpen] = useState(
    () => typeof window === "undefined" || !window.matchMedia?.("(max-width: 690px)").matches,
  );
  const [selectedPreviewMuscle, setSelectedPreviewMuscle] = useState<Muscle | null>(null);
  const active = draft ?? plan;
  const finished = active ? undefined : completed;
  const status = draft ? "В работе" : plan ? "По программе" : finished ? "Выполнено" : hasPrograms ? "День отдыха" : "Без программы";
  const title = active?.name ?? finished?.name ?? (deviceJournal ? "Быстрый старт" : hasPrograms ? "Сегодня нет плана" : "Тренировка без плана");
  const primary = active || deviceJournal
    ? { label: draft ? "Продолжить тренировку" : "Начать тренировку", icon: Play, action: onStart }
    : finished
      ? { label: "Посмотреть запись", icon: ClipboardCheck, action: () => onOpenWorkout(finished) }
      : { label: "Выбрать программу", icon: LayoutList, action: onPrograms };
  const showStats = !deviceJournal || workouts.length > 0;
  const plannedSets = plan?.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => !set.warmup).length,
    0,
  );
  const { workingTotal: draftTotalSets, workingDone: draftDoneSets } = useMemo(
    () => new WorkoutFlow(draft?.exercises ?? []),
    [draft?.exercises],
  );
  const estMinutes = plannedSets ? Math.max(20, Math.round(plannedSets * 2.8)) : null;

  const preview = !draft && plan && plan.exercises.length > 0 ? plan.exercises : null;
  const limit = 4;

  const progress = load.goal ? Math.min(1, load.done / load.goal) : 0;

  const liveNow = useLiveClock(60_000, !nowProp);
  const storeRev = useStorageRevision([
    "tyaga:biomechanics-profile-change",
    "tyaga:joint-pain-change",
    "tyaga:nutrition-change",
    "tyaga:avoid-exercises-change",
    "tyaga:gym-inventory-change",
  ]);
  const effectiveNow = nowProp ?? liveNow;
  const liveToday = localDate(effectiveNow, timeZone);
  const todayKey = todayProp ?? liveToday;
  const readinessNow = todayKey === liveToday ? effectiveNow : undefined;
  // Render the plan and the start button before the secondary historical analysis.
  const showInsights = useDeferredValue(true, false);
  const totalSummary = useMemo(
    () => StrengthTotal.fromWorkouts(workouts, timeZone, bodyMassKg, effectiveNow),
    [workouts, timeZone, bodyMassKg, effectiveNow],
  );
  const streak = useMemo(
    () => new PersonalRecordsCalculator(workouts, effectiveNow).calculateStreak(timeZone),
    [workouts, timeZone, effectiveNow],
  );
  const seriesGoals = useSeriesGoals(demo ? undefined : accountId);
  const coach = useMemo(() => {
    if (!showInsights || !showStats) return null;
    void storeRev;
    return SmartCoach.analyze(
      workouts,
      routines,
      todayKey,
      timeZone,
      readinessNow,
      accountId,
      deload,
      { seriesGoals, currentBodyweightKg: bodyMassKg && bodyMassKg > 0 ? bodyMassKg : undefined, volumeReferences },
    );
  }, [workouts, routines, todayKey, timeZone, readinessNow, accountId, deload, bodyMassKg, volumeReferences, seriesGoals, storeRev, showInsights, showStats]);
  const supSummary = useMemo(
    () => (supplements ? SupplementsStore.summary(supplements, todayKey) : null),
    [supplements, todayKey],
  );
  const todayLaid = useMemo(() => {
    const rid = active?.routineId ?? finished?.routineId;
    if (!rid) return null;
    const routine = routines.find((r) => r.id === rid);
    if (!routine || !LaidDupPlan.periodizationOf(routine)) return null;
    const cycle = LaidDupPlan.cycleOf(routines, routine);
    if (!cycle.length) return null;
    const state = LaidDupPlan.cycleState(cycle, workouts, todayKey);
    const dayPlan = LaidDupPlan.planFor(routine, active?.programDate ?? todayKey, { workouts, cycle });
    if (!dayPlan) return null;
    const exerciseRows = LaidDupPlan.dayExercisesPreview(routine, state.rawWeek, workouts, todayKey);
    return { state, dayPlan, exerciseRows };
  }, [active?.routineId, active?.programDate, finished?.routineId, routines, workouts, todayKey]);

  const localLoad = coach?.v2.readiness ?? [];
  const trackedGroups = localLoad.filter((group) => group.hasRecentLoad).length;
  const weekWindow = calendarWeek(todayKey);
  const showSupplementsCard = Boolean(onOpenSupplements && supSummary && supSummary.total > 0);
  const showCoachCard = showStats && onOpenCoach;
  const smartCardCount = (showCoachCard ? 1 : 0) + (showSupplementsCard ? 1 : 0);

  return (
    <div className="today-dashboard">
      <div className="today-training">
        <section className={`training-hero${draft ? " is-live" : ""}`} aria-labelledby="plan-title">
          <m.img
            className="plan-plate" alt="" src={plate} width={920} height={705}
            decoding="async" fetchPriority="high" draggable={false}
            initial={reduceMotion ? false : { x: 16, rotate: 3 }}
            animate={{ x: 0, rotate: 0 }}
            transition={{ duration: 0.56, ease: [0.2, 0.75, 0.22, 1] }}
          />
          <div className="plan-main">
            <div className="plan-status-row">
              <p className={`plan-status${finished ? " is-complete" : ""}${draft ? " is-live" : ""}`}>
                <CalendarDays size={15} aria-hidden="true" /> {status}
              </p>
              {draftObj ? <LiveDraftChip draft={draftObj} timeZone={timeZone} /> : null}
            </div>
            <h2 id="plan-title">{title}</h2>
            <p className="plan-meta">
              {draft
                ? `${draft.exercises.length} упр. · ${draftDoneSets} / ${draftTotalSets} раб. подх.`
                : plan
                  ? <>
                    <span><Dumbbell size={16} aria-hidden="true" />{plan.exercises.length} упр.</span>
                    <span><Layers3 size={16} aria-hidden="true" />{plannedSets} подх.</span>
                    {estMinutes && <span><Clock size={16} aria-hidden="true" />~{estMinutes} мин</span>}
                  </>
                  : finished
                    ? `${finished.exercises.length} упр. · ${workingSets([finished])} раб. подх.`
                    : deviceJournal
                      ? "Выбери первое упражнение и запиши подход."
                      : hasPrograms
                        ? "Расписание и следующая тренировка в программах."
                        : "Выбери программу или добавь упражнения вручную."}
            </p>
            {draft && draftTotalSets > 0 ? (
              <div className="hero-draft-progress" aria-hidden="true">
                <m.span
                  initial={false}
                  animate={{ scaleX: Math.min(1, draftDoneSets / draftTotalSets) }}
                  transition={{ duration: reduceMotion ? 0 : 0.28, ease: "easeOut" }}
                />
              </div>
            ) : null}
            <div className="plan-actions">
              <m.button
                type="button"
                className="button primary plan-start"
                whileTap={reduceMotion ? undefined : { scale: 0.975 }}
                transition={{ type: "spring", stiffness: 500, damping: 36 }}
                onClick={primary.action}
              >
                <primary.icon size={17} fill={primary.icon === Play ? "currentColor" : "none"} aria-hidden="true" />
                {primary.label}
              </m.button>
            </div>
            {todayLaid ? (
              <div className={`hero-laid-strip${todayLaid.state.isCurrentDeload ? " is-deload" : ""}`}>
                <span className="hero-laid-pill">
                  DUP · Неделя {todayLaid.state.weekGuide.weekNumber} из {todayLaid.state.totalWeeks} · {todayLaid.state.weekGuide.badge}
                </span>
                <span className="hero-laid-line">{LaidDupPlan.compactLine(todayLaid.dayPlan)}</span>
                <small className="hero-laid-rir">{todayLaid.state.weekGuide.baseRir}</small>
              </div>
            ) : null}
            {!active && nextProgram ? (
              <p className="plan-next">
                Следующая: {nextProgram.label} · <time dateTime={nextProgram.date}>{DateText.dayInYear(nextProgram.date, todayKey.slice(0, 4))}</time>
              </p>
            ) : null}
            {!draft && !finished && deloadLine ? <p className="deload-line">{deloadLine}</p> : null}
          </div>
        </section>

        {deviceJournal && (
          <DeviceJournalStatus empty={!draft && !workouts.length} onOpen={onRestoreJournal} />
        )}
        {deviceJournal && !active && (
          <DeviceQuickStarts
            accountId={accountId}
            workouts={workouts}
            favorites={favorites}
            today={todayKey}
            timeZone={timeZone}
            now={effectiveNow}
            onRepeat={onRepeat}
            onStartExercise={onStartExercise}
          />
        )}
        {!draft && (
          <div className="today-day-actions" role="group" aria-label="Другие действия">
            {deviceJournal && finished && (
              <button type="button" className="text-button plan-option" onClick={() => onOpenWorkout(finished)}>
                <ClipboardCheck size={17} aria-hidden="true" /> Посмотреть запись
              </button>
            )}
            {(finished || (deviceJournal && !plan)) && (
              <button type="button" className="text-button plan-option" onClick={onPrograms}>
                <LayoutList size={17} aria-hidden="true" /> {finished ? "К программам" : "Выбрать программу"}
              </button>
            )}
            {(!deviceJournal || plan) && (
              <button type="button" className="text-button plan-option" onClick={onEmpty}>
                <Plus size={17} aria-hidden="true" /> {plan || finished ? "Пустая тренировка" : "Начать тренировку"}
              </button>
            )}
          </div>
        )}

        {active && active.exercises.length > 0 ? (
          <section className="plan-preview" aria-labelledby="preview-title">
            <div className="today-section-head">
              <h2 id="preview-title">{draft ? "Сейчас в работе" : "План тренировки"}</h2>
              {preview && preview.length > limit ? (
                <span className="plan-list-count">
                  {showAllPreview ? `Все ${preview.length}` : `${limit} из ${preview.length}`}
                </span>
              ) : null}
            </div>
            {preview ? (
              <>
                <ol className="plan-exercises" id="today-plan-exercises">
                  {(showAllPreview ? preview : preview.slice(0, limit)).map((exercise, index) => {
                    const laidRow =
                      todayLaid?.exerciseRows[index]?.exerciseId === exercise.exerciseId
                        ? todayLaid.exerciseRows[index]
                        : null;
                    const firstWork = exercise.sets.find((set) => !set.warmup);
                    const weight = firstWork?.weight;
                    const rir = firstWork?.rir;
                    const def = exerciseForEntry(exercise);
                    const hitsSelected =
                      selectedPreviewMuscle !== null &&
                      def !== undefined &&
                      (def.primary.includes(selectedPreviewMuscle) ||
                        def.secondary.includes(selectedPreviewMuscle));
                    const dimRow = selectedPreviewMuscle !== null && !hitsSelected;
                    return (
                      <li
                        key={`${exercise.exerciseId}:${index}`}
                        className={hitsSelected ? "is-muscle-hit" : dimRow ? "is-muscle-dim" : undefined}
                      >
                        <span className="plan-number" aria-hidden="true">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="plan-exercise-name">{entryName(exercise)}</span>
                        {laidRow ? (
                          <b>
                            {laidRow.setsRepsLabel} · {laidRow.weightLabel}
                            <small className="plan-source">{laidRow.rirLabel}</small>
                          </b>
                        ) : (
                          <b>
                            {PlanLine.sets(exercise)}
                            {weight ? ` · ${fmt(weight)} кг` : ""}
                            {rir !== null && rir !== undefined ? ` · RIR ${rir}` : ""}
                            {weight ? (
                              <small className="plan-source">
                                {sources[index] === "history" ? "вес из истории" : "по плану"}
                              </small>
                            ) : null}
                          </b>
                        )}
                      </li>
                    );
                  })}
                </ol>
                {preview.length > limit ? (
                  <button
                    type="button"
                    className="text-button plan-more-btn plan-preview-toggle"
                    aria-controls="today-plan-exercises"
                    aria-expanded={showAllPreview}
                    onClick={() => setShowAllPreview((v) => !v)}
                  >
                    {showAllPreview ? "Свернуть" : `Показать ещё ${quantity(preview.length - limit, "упражнение", "упражнения", "упражнений")}`}
                  </button>
                ) : null}
              </>
            ) : null}
            <details
              className="today-forecast"
              open={forecastOpen}
              onToggle={(event) => {
                setForecastOpen(event.currentTarget.open);
                if (!event.currentTarget.open) setSelectedPreviewMuscle(null);
              }}
            >
              <summary>
                Нагрузка по плану <ChevronDown size={18} aria-hidden="true" />
              </summary>
              {showInsights ? (
                <WorkoutPreviewCard
                  planned={active}
                  history={workouts}
                  today={todayKey}
                  timeZone={timeZone}
                  now={readinessNow}
                  accountId={accountId}
                  bodyMassKg={bodyMassKg}
                  volumeReferences={volumeReferences}
                  selectedMuscle={selectedPreviewMuscle}
                  onSelectMuscle={(muscle) => {
                    setSelectedPreviewMuscle(muscle);
                    if (muscle && preview && preview.length > limit) setShowAllPreview(true);
                  }}
                />
              ) : <div className="today-preview-loading" aria-hidden="true" />}
            </details>
          </section>
        ) : null}

        {showStats && <section className="today-readiness" aria-labelledby="readiness-title">
          <details className="today-readiness-disclosure">
            <summary className="today-readiness-summary">
              <div className="today-readiness-summary-copy">
                <h2 id="readiness-title">Недавняя нагрузка на мышцы</h2>
                <span className="today-readiness-summary-meta">
                  {!coach
                    ? "Считаем нагрузку…"
                    : trackedGroups
                      ? `За последние 10 суток есть записи для ${trackedGroups} из ${localLoad.length} групп`
                      : "Нет данных за последние 10 суток"}
                </span>
              </div>
              <ChevronDown size={18} className="today-readiness-chevron" aria-hidden="true" />
            </summary>
            <div className="today-readiness-body">
              <p className="tiny">Остаточный индекс в условных единицах учитывает только записанные прямые и косвенные подходы. Стабилизация отмечена отдельно. Журнал не измеряет восстановление.</p>
              <div className="readiness-grid">
                {localLoad.map((item) => (
                  <div key={item.id} className="readiness-tile">
                    <div className="readiness-tile-head">
                      <span className="readiness-name">{item.label}</span>
                      <span className="readiness-state">{item.residualLoadIndex !== null ? `${fmt(item.residualLoadIndex)} усл. ед.` : item.hasRecentLoad ? "Без оценки" : "Нет данных"}</span>
                    </div>
                    {item.hasRecentLoad ? (
                      <>
                        <span className="readiness-meta">{MuscleReadiness.describeSets(item)}</span>
                        <span className="readiness-meta">{MuscleReadiness.describeExposure(item)}</span>
                        {MuscleReadiness.describeEmphasis(item) && <span className="readiness-meta">{MuscleReadiness.describeEmphasis(item)}</span>}
                        {item.imputedRirSets10d > 0 && <span className="readiness-meta">Без RIR: {item.imputedRirSets10d} подх. · множитель 1</span>}
                      </>
                    ) : null}
                  </div>
                ))}
              </div>
              <div className="today-readiness-foot">
                <button type="button" className="text-button readiness-more-btn" onClick={onProgress}>
                  Открыть зоны нагрузки <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </details>
        </section>}

        {smartCardCount > 0 ? (
          <div className={`today-smart-row${smartCardCount === 1 ? " is-single" : ""}`}>
            {showCoachCard ? (
              <m.button
                type="button"
                className="today-smart-card is-coach-link"
                whileTap={reduceMotion ? undefined : { scale: 0.99 }}
                onClick={onOpenCoach}
              >
                <div className="today-smart-copy">
                  <span className="today-smart-eyebrow">
                    <Brain size={13} aria-hidden="true" />
                    Умный коуч
                  </span>
                  <b>{coach ? coach.v2.stateLabel : "Анализ тренировок…"}</b>
                  {coach && <small>{coach.v2.actions[0]?.title ?? coach.v2.verdict}</small>}
                </div>
                <span className="today-smart-badge">
                  {!coach ? "…" : coach.v2.state === "DELOAD_ACTIVE"
                    ? "RIR 3–4"
                    : "К разбору"}
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </m.button>
            ) : null}
            {showSupplementsCard && supSummary && onOpenSupplements ? (
              <m.button
                type="button"
                className="today-smart-card"
                whileHover={reduceMotion ? undefined : { y: -2 }}
                whileTap={reduceMotion ? undefined : { scale: 0.985 }}
                onClick={onOpenSupplements}
              >
                <div className="today-smart-copy">
                  <span className="today-smart-eyebrow">
                    <Pill size={13} aria-hidden="true" />
                    Добавки
                  </span>
                  <b>{`Принято ${supSummary.taken} из ${supSummary.total}`}</b>
                  <small>
                    {supSummary.streak > 0
                      ? `Серия: ${supSummary.streak} ${quantityWord(supSummary.streak, "день", "дня", "дней")}`
                      : "Ежедневный стек"}
                  </small>
                </div>
                <span className="today-smart-badge">{`${supSummary.percent}%`}</span>
              </m.button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="today-rail">
        {showStats && <WeeklyActivityBar workouts={workouts} timeZone={timeZone} today={todayKey} />}
        {showStats && <button type="button" className="week-summary" onClick={onProgress}>
          <span className="week-summary-title">
            Текущая неделя (Пн–Вс): {dateWindowLabel(weekWindow)} <ArrowUpRight size={17} aria-hidden="true" />
          </span>
          <span className="week-summary-body">
            <span className="load-dial">
              <svg viewBox="0 0 80 80" aria-hidden="true">
                <circle cx="40" cy="40" r="34" />
                <m.circle cx="40" cy="40" r="34" pathLength="1" strokeDasharray="1"
                  initial={reduceMotion ? false : { strokeDashoffset: 1 }}
                  animate={{ strokeDashoffset: 1 - progress }}
                  transition={{ duration: reduceMotion ? 0 : 0.55, ease: "easeOut" }} />
              </svg>
              {Math.round(progress * 100)}%
            </span>
            <span className="week-summary-head">
              <span><strong>{fmt(load.done)}</strong> / {fmt(load.goal)} прямых подх.</span>
              <small className="today-goal-caption">
                Подходы в пределах недельной цели каждой из {load.totalZones ?? 10} групп. Косвенные — отдельно.
              </small>
            </span>
          </span>
        </button>}

        {showStats && <button
          type="button"
          className="today-telemetry-card"
          onClick={onProgressOverview ?? onProgress}
        >
          <div className="telemetry-top">
            <span className="telemetry-label">
              <Trophy size={14} aria-hidden="true" />
              Силовой тотал · расчётные 1ПМ
            </span>
            <span className="telemetry-streak">
              <Flame size={13} aria-hidden="true" />
              {streak.currentWeekStreak} нед.
            </span>
          </div>
          <div className="telemetry-value-row">
            <strong>
              {totalSummary.totalKg > 0 ? fmt(totalSummary.totalKg) : "—"}
              {totalSummary.totalKg > 0 ? <small> кг</small> : null}
            </strong>
            <span className="telemetry-milestone">
              {totalSummary.totalKg > 0
                ? `до ${totalSummary.milestone.nextKg} кг ещё ${fmt(totalSummary.milestone.remainingKg)} кг`
                : `записано движений: ${totalSummary.countedLifts} из 3`}
            </span>
          </div>
          <span className="tiny">Сумма оценок для приседа, жима и тяги, не соревновательный результат.</span>
          <span className="telemetry-meter" aria-hidden="true">
            <m.span
              initial={reduceMotion ? false : { scaleX: 0 }}
              animate={{ scaleX: totalSummary.totalKg > 0 ? totalSummary.milestone.ratio : 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.42, ease: [0.22, 1, 0.36, 1] }}
            />
          </span>
        </button>}

        <JointGuardCard accountId={accountId} />
      </div>

      {(!deviceJournal || hasRecent) && <section className="recent-panel" aria-labelledby="recent-title">
        <div className="today-section-head">
          <h2 id="recent-title">Последние тренировки</h2>
          {hasRecent ? (
            <button type="button" className="text-button" onClick={onHistory}>
              Вся история <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {hasRecent ? recent : <p className="today-empty">Здесь появятся завершённые тренировки</p>}
      </section>}
    </div>
  );
}
