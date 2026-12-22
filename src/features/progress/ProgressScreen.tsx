import { Suspense, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { m, useReducedMotion } from "motion/react";
import {
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Info,
  Layers3,
  Scale,
  Settings2,
  Trophy,
} from "lucide-react";
import {
  addCalendarDays,
  anatomicalLoad,
  exerciseCatalog,
  muscleLoad,
  type Exercise,
  type Muscle,
  type Routine,
  type Settings,
  type Workout,
} from "../../lib/model";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import { MuscleCoverage } from "../../domain/MuscleCoverage";
import type { DeloadPlanRecord } from "../../domain/DeloadPlan";
import { AnalyticsFacts } from "../../domain/AnalyticsFacts";
import type { BodyweightEntry } from "../../domain/BodyweightTracker";
import { calendarWeek, dateWindowLabel } from "../../lib/calendar";
import { quantity } from "../../lib/quantity";
import { AnatomyExplorer } from "../../components/chunks";
import { BodyweightModal } from "../../components/BodyweightModal";
import SmartCoachPanel from "../../components/SmartCoachPanel";
import ProgressOverview from "../../components/ProgressOverview";
import PersonalRecordsView from "../../components/PersonalRecordsView";
import MuscleVolumePanel from "../../components/MuscleVolumePanel";
import MovementBalance from "../../components/MovementBalance";
import StrengthProgressPanel from "./StrengthProgressPanel";
import "../../styles/progress.css";

export type ProgressTab =
  | "balance"
  | "analytics"
  | "coach"
  | "strength"
  | "records"
  | "anatomy"
  | "bodyweight";

const primaryTabs = [
  { id: "analytics", label: "Обзор", Icon: ChartNoAxesColumn },
  { id: "strength", label: "Сила", Icon: Dumbbell },
  { id: "records", label: "Рекорды", Icon: Trophy },
  { id: "balance", label: "Мышцы", Icon: Layers3 },
  { id: "bodyweight", label: "Вес тела", Icon: Scale },
] as const;

const muscleTabs = [
  ["balance", "Нагрузка по зонам"],
  ["anatomy", "Карта мышц"],
] as const;

// Both tab lists use automatic activation and retain the keyboard focus on the active tab.
function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
  );
  const current = tabs.indexOf(event.currentTarget);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
    : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
}

function ProgressPanels({ tabsId, active, strengthPanel, children }: {
  tabsId: string;
  active: (typeof primaryTabs)[number]["id"];
  strengthPanel: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <div className="progress-stage">
      {primaryTabs.map(({ id }) => (
        <div
          key={id}
          id={`${tabsId}-panel-${id}`}
          ref={id === "strength" ? strengthPanel : undefined}
          className="progress-tabpanel"
          role="tabpanel"
          aria-labelledby={`${tabsId}-tab-${id}`}
          hidden={id !== active}
          tabIndex={id === active ? 0 : undefined}
        >
          {id === active ? children : null}
        </div>
      ))}
    </div>
  );
}

export interface ProgressScreenProps {
  demo: boolean;
  accountId: string;
  bodyMassKg: number | null;
  weighIns?: readonly BodyweightEntry[];
  displayed: Workout[];
  routines: Routine[];
  customExercises: Exercise[];
  settings: Settings;
  today: string;
  deload?: DeloadPlanRecord | null;
  progressTab: ProgressTab;
  progressPick: string | null;
  setProgressExercise: (key: string) => void;
  onProgressTabChange: (tab: ProgressTab) => void;
  weekOffset: number;
  onWeekOffsetChange: (next: number | ((o: number) => number)) => void;
  mapping: "recorded" | "current";
  onMappingChange: (mapping: "recorded" | "current") => void;
  onOpenMethod: () => void;
  onOpenRollingVolume: () => void;
  onOpenSettings: () => void;
  onOpenExerciseDetail: (id: string) => void;
  onOpenWorkoutSource: (source: WeakLinkSource) => void;
  onOpenLibraryWithMuscle: (zone: Muscle | "all", startMarking?: boolean) => void;
}

export default function ProgressScreen({
  demo,
  accountId,
  bodyMassKg,
  weighIns,
  displayed,
  routines,
  customExercises,
  settings,
  today,
  deload,
  progressTab,
  progressPick,
  setProgressExercise,
  onProgressTabChange,
  weekOffset,
  onWeekOffsetChange,
  mapping,
  onMappingChange,
  onOpenMethod,
  onOpenRollingVolume,
  onOpenSettings,
  onOpenExerciseDetail,
  onOpenWorkoutSource,
  onOpenLibraryWithMuscle,
}: ProgressScreenProps) {
  const [hardSetsOnly, setHardSetsOnly] = useState(false);
  const [selectedMuscle, setSelectedMuscle] = useState<Muscle | null>(null);
  const dateWindow = useMemo(() => calendarWeek(addCalendarDays(today, weekOffset * 7)), [today, weekOffset]);
  const reduceMotion = useReducedMotion();
  const tabsId = useId();
  const activeSection = progressTab === "coach" ? "analytics" : progressTab === "anatomy" ? "balance" : progressTab;
  const strengthPanel = useRef<HTMLDivElement>(null);
  const revealStrength = useRef(progressTab === "strength" && progressPick !== null);
  const openStrength = (key: string) => {
    revealStrength.current = true;
    setProgressExercise(key);
    onProgressTabChange("strength");
  };
  useEffect(() => {
    if (progressTab !== "strength" || !revealStrength.current) return;
    revealStrength.current = false;
    const panel = strengthPanel.current;
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [progressTab]);
  const weekWorkouts = useMemo(
    () => new AnalyticsFacts(displayed, {
      from: dateWindow.from,
      through: dateWindow.through < today ? dateWindow.through : today,
      timeZone: settings.timeZone,
      includeFuture: true, // Верхняя дата уже ограничена сегодняшней датой журнала.
      setKind: "all", // Атлас отдельно показывает выполненную разминку.
    }).workouts(),
    [displayed, dateWindow, settings.timeZone, today],
  );
  const unknownRirSets = useMemo(() => weekWorkouts.reduce((total, w) => total + w.exercises.reduce(
    (sum, e) => sum + e.sets.filter((s) => !s.warmup && s.rir === null).length, 0), 0), [weekWorkouts]);
  const analysisOptions = useMemo(
    () => ({ mapping, timeZone: settings.timeZone, ...(hardSetsOnly ? { maxRir: 3 } : {}) }),
    [mapping, hardSetsOnly, settings.timeZone],
  );
  const familyKey = useMemo(
    () => `${exerciseCatalog.adoptFamilies(customExercises)}:${customExercises.map((e) => e.id).join("|")}`,
    [customExercises],
  );
  const loads = useMemo(
    () => muscleLoad(weekWorkouts, settings, analysisOptions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekWorkouts, settings, analysisOptions, familyKey],
  );
  const anatomy = useMemo(
    () => anatomicalLoad(weekWorkouts, analysisOptions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekWorkouts, analysisOptions, familyKey],
  );
  const coverage = useMemo(
    () => MuscleCoverage.report(weekWorkouts, analysisOptions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weekWorkouts, analysisOptions, familyKey],
  );
  const hasLegacy = weekWorkouts.some((w) =>
    w.exercises.some((e) => (e.catalogRevision ?? 1) === 1),
  );

  const unmarkedNote = coverage.sets ? (
    <p className="zones-unmarked" role="status">
      <b>
        Не учтено: {quantity(coverage.exercises, "упражнение", "упражнения", "упражнений")},{" "}
        {quantity(coverage.sets, "подход", "подхода", "подходов")}
      </b>{" "}
      — у них нет разметки мышц, поэтому группы ниже занижены
      {coverage.items.length
        ? ` (${coverage.items.slice(0, 3).map((i) => i.name).join(", ")}${coverage.items.length > 3 ? "…" : ""})`
        : ""}.
      <button
        type="button"
        className="text-button"
        onClick={() => onOpenLibraryWithMuscle("all", true)}
      >
        Разметить
      </button>
    </p>
  ) : null;

  return (
    <>
      <header className="screen-head progress-screen-head">
        <h1>Прогресс</h1>
        <div className="screen-actions">
          <button
            type="button"
            className="icon-button"
            aria-label="Как считаем"
            title="Как считаем"
            onClick={onOpenMethod}
          >
            <Info size={20} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Настройки целей"
            title="Настройки целей"
            onClick={onOpenSettings}
          >
            <Settings2 size={20} />
          </button>
        </div>
      </header>
      <div className="tabs progress-tabs" role="tablist" aria-label="Раздел прогресса">
        {primaryTabs.map(({ id, label, Icon }) => {
          const selected = id === activeSection;
          return (
            <button
              key={id}
              id={`${tabsId}-tab-${id}`}
              type="button"
              role="tab"
              aria-controls={`${tabsId}-panel-${id}`}
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className={selected ? "active" : ""}
              onClick={() => onProgressTabChange(id)}
              onKeyDown={handleTabKey}
            >
              {selected ? (
                <m.span
                  layoutId={reduceMotion ? undefined : "progress-active-tab"}
                  className="progress-tab-pill"
                  aria-hidden="true"
                  transition={{ type: "spring", stiffness: 500, damping: 42 }}
                />
              ) : null}
              <Icon className="progress-tab-icon" size={17} aria-hidden="true" />
              <span className="progress-tab-label">{label}</span>
            </button>
          );
        })}
      </div>
      <ProgressPanels tabsId={tabsId} active={activeSection} strengthPanel={strengthPanel}>
        {activeSection === "balance" && (
          <div className="muscles-tabs" role="tablist" aria-label="Виды нагрузки">
            {muscleTabs.map(([tabId, tabLabel]) => (
              <button
                key={tabId}
                id={`${tabsId}-muscle-tab-${tabId}`}
                type="button"
                role="tab"
                aria-controls={`${tabsId}-muscle-panel-${tabId}`}
                aria-selected={progressTab === tabId}
                tabIndex={progressTab === tabId ? 0 : -1}
                onClick={() => onProgressTabChange(tabId)}
                onKeyDown={handleTabKey}
              >
                {tabLabel}
              </button>
            ))}
          </div>
        )}
        {progressTab === "balance" || progressTab === "anatomy" ? (
          <div className="week-selector">
            <button
              type="button"
              className="icon-button"
              aria-label="Предыдущая неделя"
              onClick={() => onWeekOffsetChange((o) => o - 1)}
            >
              <ChevronLeft size={20} />
            </button>
            <span>
              {dateWindowLabel(dateWindow)}
              <small>
                {weekOffset === 0 ? (
                  "Текущая неделя (Пн–Вс)"
                ) : (
                  <>
                    Выбранная неделя (Пн–Вс) ·{" "}
                    <button
                      type="button"
                      className="text-button week-reset-btn"
                      onClick={() => onWeekOffsetChange(0)}
                    >
                      Эта неделя
                    </button>
                  </>
                )}
              </small>
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Следующая неделя"
              disabled={weekOffset >= 0}
              onClick={() => onWeekOffsetChange((o) => o + 1)}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        ) : null}
        {progressTab === "bodyweight" && (
          <BodyweightModal key={accountId} accountId={accountId} timeZone={settings.timeZone} today={today} />
        )}
        {progressTab === "analytics" || progressTab === "coach" ? (
          <ProgressOverview
            demo={demo}
            accountId={accountId}
            workouts={displayed}
            routines={routines}
            today={today}
            settings={settings}
            bodyMassKg={bodyMassKg}
            weighIns={weighIns}
            onStrength={openStrength}
            onOpenExerciseDetail={onOpenExerciseDetail}
            onOpenWorkoutSource={onOpenWorkoutSource}
            openAnalysis={progressTab === "coach"}
            coach={(
              <SmartCoachPanel
                demo={demo}
                onStrength={openStrength}
                workouts={displayed}
                routines={routines}
                today={today}
                timeZone={settings.timeZone}
                accountId={accountId}
                bodyMassKg={bodyMassKg}
                deload={deload}
                volumeReferences={settings.volumeReferences}
              />
            )}
          />
        ) : null}
        {progressTab === "records" ? (
          <PersonalRecordsView
            workouts={displayed}
            settings={settings}
            today={today}
            onOpenExerciseStrength={openStrength}
          />
        ) : null}
        {activeSection === "balance" && (
          <>
            <div role="tabpanel" id={`${tabsId}-muscle-panel-balance`} aria-labelledby={`${tabsId}-muscle-tab-balance`} hidden={progressTab !== "balance"}>
              {progressTab === "balance" && (
                <>
                  <button type="button" className="button secondary full-width mv-compare" onClick={onOpenRollingVolume}>
                    Сравнить последние 7 дней с предыдущими 21
                  </button>
                  <MuscleVolumePanel
                    loads={loads}
                    anatomy={anatomy}
                    selectedMuscle={selectedMuscle}
                    onSelectMuscle={setSelectedMuscle}
                    hardSetsOnly={hardSetsOnly}
                    onHardSetsChange={setHardSetsOnly}
                    hasLegacy={hasLegacy}
                    mapping={mapping}
                    onMappingChange={onMappingChange}
                    unmarkedNote={unmarkedNote}
                    weekOffset={weekOffset}
                    dateWindow={dateWindow}
                    unknownRirSets={unknownRirSets}
                    volumeReferences={settings.volumeReferences}
                  />
                  <MovementBalance
                    workouts={weekWorkouts}
                    timeZone={settings.timeZone}
                    options={hardSetsOnly ? { maxRir: 3 } : undefined}
                  />
                </>
              )}
            </div>
            <div role="tabpanel" id={`${tabsId}-muscle-panel-anatomy`} aria-labelledby={`${tabsId}-muscle-tab-anatomy`} hidden={progressTab !== "anatomy"}>
              {progressTab === "anatomy" && (
                <>
                  <h2 className="sr-only">Анатомия движения</h2>
                  {hardSetsOnly ? (
                    <p className="tiny">Только подходы с RIR ≤ 3. Без RIR не учтено: {unknownRirSets}.{" "}
                      <button type="button" className="text-button" onClick={() => setHardSetsOnly(false)}>Показать все рабочие</button>
                    </p>
                  ) : null}
                  <Suspense
                    fallback={
                      <div className="loading-state" role="status">
                        Открываем атлас…
                      </div>
                    }
                  >
                    <AnatomyExplorer
                      loads={loads}
                      workouts={weekWorkouts}
                      options={analysisOptions}
                      volumeReferences={settings.volumeReferences}
                      onExercise={onOpenExerciseDetail}
                      onLibrary={(zone) => onOpenLibraryWithMuscle(zone, false)}
                    />
                  </Suspense>
                </>
              )}
            </div>
          </>
        )}
        {progressTab === "strength" ? (
          <StrengthProgressPanel
            demo={demo}
            accountId={accountId}
            routines={routines}
            deload={deload}
            bodyMassKg={bodyMassKg}
            workouts={displayed}
            timeZone={settings.timeZone}
            today={today}
            exerciseKey={progressPick}
            onExerciseChange={setProgressExercise}
            onOpenWorkoutSource={onOpenWorkoutSource}
            onOpenLibrary={() => onOpenLibraryWithMuscle("all", false)}
          />
        ) : null}
      </ProgressPanels>
    </>
  );
}
