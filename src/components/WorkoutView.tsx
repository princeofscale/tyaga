import { LaidV2Review } from "../domain/LaidV2Review";
import { LaidV2Log } from "../domain/LaidV2Log";
import { LaidV2Progression } from "../domain/LaidV2Progression";
import { MuscleParticipation } from "../domain/MuscleParticipation";
import { ExecutionIdentity } from "../domain/ExecutionIdentity";
import { PreviousSets } from "../domain/PreviousSets";
import { DELOAD_PRESETS, DeloadEngine, type DeloadMode } from "../domain/DeloadEngine";
import { SetCompleteness, type MissingField } from "../domain/SetCompleteness";
import { ManualSetEdits } from "../domain/ManualSetEdits";
import Modal from "./Modal";
import { WorkoutUndo } from "../domain/WorkoutUndo";
import { exerciseBlock, exerciseOrderKey, moveExerciseBlock, undoExerciseMove, type ExerciseMoveUndo } from "../domain/WorkoutOrder";
import { ExerciseGrip } from "./workout/ExerciseGrip";
import { WorkoutInput } from "../domain/WorkoutInput";
import { GymSetFields } from "./workout/GymSetFields";
import { GymQuickActions } from "./workout/GymQuickActions";
import { readGymActions, writeGymActions } from "./workout/gymActionSettings";
import { WorkoutRestTimer } from "../domain/WorkoutRestTimer";
import { WorkoutFlow, type WorkoutSetPosition } from "../domain/WorkoutFlow";
import { SetPropagation, type SetFollowers } from "../domain/SetPropagation";
import { WorkoutDiscard } from "../domain/WorkoutDiscard";
import { ExerciseNotesStore } from "../domain/ExerciseNotesStore";
import { ExerciseCardSummary } from "../domain/ExerciseCardSummary";
import { selectOnFocus } from "../lib/numberField";
import { ClearableNumberInput } from "./ClearableNumberInput";
import { ExerciseLibrary } from "./chunks";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { m, useReducedMotion } from "motion/react";
import {
  Plus,
  Minus,
  Trash2,
  Play,
  Info,
  Download,
  X,
  Dumbbell,
  Flame,
  TrendingUp,
  Zap,
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Trophy,
  ShieldAlert,
  History,
  StickyNote,
  Pin,
  ChevronDown,
  ChevronUp,
  BookmarkPlus,
  RotateCcw,
} from "lucide-react";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import { GymInventoryStore } from "../domain/GymInventory";
import { IntraSessionAutoregulator } from "../domain/IntraSessionAutoregulator";
import {
  JointGuardEngine,
  JointPainStore,
  OPTIONAL_WARMUP_PROTOCOLS,
  STANDARD_GYM_INVENTORY_ADAPTER,
} from "../domain/JointGuardEngine";
import { LivePrDetector } from "../domain/LivePrDetector";
import { ProgressionEngine, equipmentStepKg, toProgressionInventory } from "../domain/ProgressionEngine";
import { RestLoadHistory } from "../domain/RestLoadHistory";
import { WorkoutSetRest } from "../domain/WorkoutSetRest";
import { PlateApplication } from "../domain/PlateApplication";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import { roundPlate } from "../domain/LaidDupV3";
import { useLiveRoom } from "../lib/liveRoomContext";
import { audioHaptics } from "../lib/audioHaptics";
import type { Exercise, Routine } from "../lib/types";
import { detectExerciseEquipment } from "../domain/ExerciseAlternatives";
import {
  MUSCLES,
  exerciseById,
  exerciseForEntry,
  entryName,
  recordingLabel,
  recordsLoadedPlates,
  fmt,
  lastEntry,
  localDate,
  makeSets,
  volumeSummary,
  type Workout,
  type SetEntry,
  type Settings,
  type WorkoutExercise,
} from "../lib/model";
import {
  checkpointDraft,
  draftEntry,
  type Draft,
  type ExerciseNoteDraft,
  type PersistenceStatus,
} from "../lib/draft";
export type { Draft } from "../lib/draft";
import { WarmupPlanner } from "../domain/WarmupPlanner";
import { TimeZoneChoices } from "../domain/TimeZoneChoices";
import { BackdatedWorkout } from "../domain/BackdatedWorkout";
import { DeloadHint } from "../domain/DeloadHint";
import { ExerciseSwap } from "../domain/ExerciseSwap";
import { ExerciseAvoidStore, type AvoidReason, type SwapScope } from "../domain/SubstitutionPolicy";
import { useWakeLock } from "../hooks/useWakeLock";
import { restTimerService, type RestTimerState } from "../services/RestTimerService";
import { setsWord } from "../lib/quantity";
import type { DeloadPlanRecord } from "../domain/DeloadPlan";
import LaidExerciseGuidanceBar from "./LaidExerciseGuidanceBar";
import Select from "./Select";
import WorkoutGym from "./WorkoutGym";
import WorkoutPhaseBanner from "./WorkoutPhaseBanner";
import { WorkoutAutoDuration } from "./workout/WorkoutLiveClock";
import { WorkoutHeader } from "./workout/WorkoutHeader";
import { WorkoutModals } from "./workout/WorkoutModals";
import { WorkoutMuscleModal } from "./workout/WorkoutMuscleModal";
import { LiveSeriesGoal } from "./workout/LiveSeriesGoal";
import { useSeriesGoals } from "../hooks/useSeriesGoals";
import { liveGoalRows } from "../domain/LiveSeriesGoals";
import { WorkoutUndoDock } from "./workout/WorkoutUndoDock";
import {
  GYM_MODE_KEY,
  gymSelectionKey,
  inputNumber,
  previousLabel,
  readWakeLock,
  savedGymMode,
  wrapSafe,
  writeWakeLock,
} from "./workout/workoutViewHelpers";
import { useStorageRevision } from "../lib/useNow";

type Props = {
  focusRequest?: {exerciseId:string;setId:string;id:string}|null;
  notificationError?:string;
  notificationState?: RestTimerState | null;
  onOpenRestNotifications?: () => void;
  onLockSelection?: (setId: string | null) => void;
  draft: Draft | null;
  update: (draft: Draft) => void;
  /** Unlike field edits, a mark can't be shown or start rest until the owner has written it. */
  commitSet?: (expected: Draft, next: Draft) => "saved" | "stale" | "failed";
  canEdit: () => boolean;
  settings: Settings;
  history: Workout[];
  readOnly?: boolean;
  saving: boolean;
  error: string;
  persistence: PersistenceStatus;
  onPick: () => void;
  onSave: () => void;
  onDiscard: () => void;
  onExport: () => void;
  onMinimize: () => void;
  /** Открыть комнату «Вместе» (полоса напарников над подходами ведёт туда). */
  onOpenTogether: () => void;
  /** Короткое уведомление (комната, поделиться). */
  onToast?: (text: string) => void;
  /** ID текущего аккаунта (для списка «Не предлагать» при заменах). */
  accountId?: string;
  /** Применить замену упражнения к программе/циклу, когда выбран scope `block` / `program` / `avoid`. */
  onSwapInProgram?: (routineId: string, oldExerciseId: string, newExercise: Exercise, scope: SwapScope, avoidReason?: AvoidReason) => void;
  /** Режим действующей разгрузки (R06-REQ02): быстрые кнопки «прошлое» не возвращают вес выше разгрузочного. */
  deloadMode?: DeloadMode;
  /** Действующая разгрузка: строка и «Подставить 85 %» на свободной тренировке (R07-REQ05). */
  deloadPlan?: DeloadPlanRecord | null;
  /** Сохранённые программы: нужны для контекста DUP Лейда (неделя, целевой RIR, отдых по упражнениям) и цикла разгрузки. */
  routines?: Routine[];
  /** Сохранить текущую тренировку как шаблон программы в 1 тап. */
  onSaveAsTemplate?: (workout: Workout) => Promise<void> | void;
};
const setCheckFeedback = {
  idle: { pathLength: 1 },
  complete: { pathLength: [0, 1] },
};
const UNILATERAL_SIDE_OPTIONS = [
  { value: "both", label: "Обе стороны" },
  { value: "left", label: "Только левая" },
  { value: "right", label: "Только правая" },
];

export default function WorkoutView({
  focusRequest, notificationError, notificationState, onOpenRestNotifications, onLockSelection, readOnly = false,
  draft,
  update,
  commitSet,
  canEdit,
  settings,
  history,
  saving,
  error,
  persistence,
  onPick,
  onSave,
  onDiscard,
  onExport,
  onMinimize,
  onOpenTogether,
  onToast,
  accountId = "local",
  onSwapInProgram,
  deloadMode,
  deloadPlan,
  routines,
  onSaveAsTemplate,
}: Props) {
  const [keepAwake, setKeepAwake] = useState(readWakeLock);
  const wakeLock = useWakeLock(keepAwake && !readOnly && !!draft);
  const avoidStore = useMemo(() => new ExerciseAvoidStore(accountId), [accountId]);
  const [avoidedIds, setAvoidedIds] = useState<Set<string>>(() => avoidStore.ids());
  useEffect(() => {
    setAvoidedIds(avoidStore.ids());
  }, [avoidStore]);
  const [undoError,setUndoError] = useState("");
  const reducedMotion = useReducedMotion();
  const [announcement, setAnnouncement] = useState("");
  const [rirHelp, setRirHelp] = useState(false);
  const [entryPanel, setEntryPanel] = useState(false);
  const [failedMark, setFailedMark] = useState<SetEntry | null>(null);
  const [needs, setNeeds] = useState<{ setId: string; field: MissingField } | null>(null);
  const [muscleWorkoutId, setMuscleWorkoutId] = useState<string | null>(null);
  const [plateCalcTarget, setPlateCalcTarget] = useState<{ weight: number; ei: number } | null>(null);
  const [swapTarget, setSwapTarget] = useState<{ ei: number; exercise: Exercise } | null>(null);
  const [initialSet] = useState(() => draft?.resumeSet && draftEntry(draft.workout.exercises, draft.resumeSet)
    ? draft.resumeSet.setId : null);
  const [activeSetKey, setActiveSetKey] = useState<string | null>(initialSet);
  const workoutId = draft?.workout.id;
  const [readinessChoice, setReadinessChoice] = useState<{
    workoutId: string;
    level: "normal" | "worse" | "hard";
  } | null>(null);
  const readiness = readinessChoice && readinessChoice.workoutId === workoutId ? readinessChoice.level : null;
  const [readinessApplied, setReadinessApplied] = useState<{
    workoutId: string;
    level: "worse" | "hard";
  } | null>(null);
  const appliedReadiness = readinessApplied && readinessApplied.workoutId === workoutId ? readinessApplied.level : null;
  const [preferGym, setPreferGym] = useState(savedGymMode);
  const [gymActions, setGymActions] = useState(readGymActions);
  const [gymSelection, setGymSelection] = useState<{ key: string; setId: string | null } | null>(null);
  // An explicit choice in this tab takes precedence over the shared draft's last edit.
  const gymKey = draft ? gymSelectionKey(accountId, draft.workout.id, draft.startedAt) : null;
  const restoredGymSet = useMemo(() => {
    if (!gymKey) return null;
    try { return sessionStorage.getItem(gymKey); }
    catch { return null; }
  }, [gymKey]);
  const gymSetId = gymSelection && gymSelection.key === gymKey
    ? gymSelection.setId : restoredGymSet ?? initialSet;
  const selectGymSet = useCallback((setId: string | null) => {
    if (!gymKey) return;
    setGymSelection({ key: gymKey, setId });
    try {
      if (setId) sessionStorage.setItem(gymKey, setId);
      else sessionStorage.removeItem(gymKey);
    } catch { /* The in-memory choice still works if storage is blocked. */ }
  }, [gymKey]);
  const gymMode = preferGym && !draft?.editing;
  useEffect(() => {
    if (!readOnly) onLockSelection?.(gymMode ? gymSetId : null);
  }, [gymMode, gymSetId, readOnly, onLockSelection]);
  const gymToggleRef = useRef<HTMLButtonElement>(null);
  const focusGymToggle = useRef(false);
  const consumedFocus = useRef<string | null>(null);
  const lastGymMark = useRef<number | null>(null);
  const pressedSet = useRef<SetEntry | null>(null);
  const hintPrefix = useId();
  const entryPanelId = hintPrefix + "-entry";
  useLayoutEffect(() => {
    if (!focusGymToggle.current) return;
    focusGymToggle.current = false;
    gymToggleRef.current?.focus({ preventScroll: true });
  }, [gymMode]);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [reviewWorkoutId, setReviewWorkoutId] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<ExerciseMoveUndo | null>(null);
  const [collapsedCards, setCollapsedCards] = useState<Record<string, boolean>>({});
  const [notesRevision, setNotesRevision] = useState(0);
  const noteEntry = draft && !readOnly ? draftEntry(draft.workout.exercises, draft.exerciseNote) : undefined;
  const editingNote = noteEntry && draft?.exerciseNote?.machineInstanceId === noteEntry.machineInstanceId
    ? draft?.exerciseNote : undefined;
  const setEditingNote = (note: ExerciseNoteDraft | null) => {
    if (!draft || readOnly) return;
    const prior = draft.resumeSet;
    const exercise = draftEntry(draft.workout.exercises, note ?? undefined);
    const selected = gymMode ? gymSetId : activeSetKey;
    const setId = exercise?.sets.find((set) => set.id === selected)?.id ?? note?.setId;
    update({
      ...draft,
      exerciseNote: note ?? undefined,
      resumeSet: note && setId ? { exerciseId: note.exerciseId, setId, note: true }
        : prior && { exerciseId: prior.exerciseId, setId: prior.setId },
    });
  };
  const [historyTarget, setHistoryTarget] = useState<{ ei: number; entry: WorkoutExercise } | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [dismissedAutoreg, setDismissedAutoreg] = useState<Record<string, boolean>>({});
  const [detrainingAppliedFor, setDetrainingAppliedFor] = useState<string | null>(null);
  const [detrainingDismissedFor, setDetrainingDismissedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!readOnly) return;
    setMuscleWorkoutId(null);
    setPlateCalcTarget(null);
    setSwapTarget(null);
    setShowCancelConfirm(false);
    setReviewWorkoutId(null);
  }, [readOnly]);
  const cardIdentityKey = (entry: WorkoutExercise, ei: number) => entry.sets[0]?.id ?? `${entry.exerciseId}-${ei}`;
  const toggleCardCollapse = (key: string) =>
    setCollapsedCards((prev) => ({ ...prev, [key]: !prev[key] }));
  const savePinnedNote = () => {
    if (!editingNote || !canEdit()) return;
    const saved = ExerciseNotesStore.set(
      editingNote.exerciseId,
      editingNote.value,
      accountId,
      editingNote.machineInstanceId,
    );
    setNotesRevision((n) => n + 1);
    setEditingNote(null);
    onToast?.(saved ? "Заметка к упражнению закреплена" : "Заметка к упражнению удалена");
  };
  const handleSaveAsTemplate = async () => {
    if (!onSaveAsTemplate || !w.exercises.length || savingTemplate) return;
    setSavingTemplate(true);
    try {
      await onSaveAsTemplate(w);
    } catch (e) {
      onToast?.(e instanceof Error ? e.message : "Не удалось сохранить программу");
    } finally {
      setSavingTemplate(false);
    }
  };
  // R09-REQ01: правка сохранённой тренировки — не тренировка в комнате: ни шапки комнаты, ни строк напарников.
  const { room: liveRoom } = useLiveRoom();
  const room = draft?.editing ? null : liveRoom;
  const nameBox = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const box = nameBox.current;
    if (!box) return;
    const fit = () => {
      box.style.height = "auto";
      box.style.height = `${box.scrollHeight + (box.offsetHeight - box.clientHeight)}px`;
    };
    fit();
    // Раскладка может устояться после первого замера (поворот, шрифт): меряем ещё раз в следующем кадре.
    const frame = requestAnimationFrame(fit);
    // Поворот экрана и смена ширины меняют число строк — высоту пересчитываем.
    window.addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", fit);
    };
  }, [room, draft?.workout.name]);
  const screenRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const gymRowRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // Кто пойдёт за правкой поля: определяется один раз, когда поле получило фокус, а не после каждой цифры.
  const followersRef = useRef<SetFollowers | null>(null);
  // Каталог упражнений — отдельный файл. Докачиваем его, пока связь есть: «Добавить упражнение» в подвале без сети должно открыться.
  useEffect(() => {
    ExerciseLibrary.preload();
  }, []);
  const [soundEnabled, setSoundEnabled] = useState(() => !audioHaptics.isMuted());
  const [vibrationEnabled, setVibrationEnabled] = useState(() => audioHaptics.isVibrationEnabled());

  useEffect(() => {
    audioHaptics.setMuted(!soundEnabled);
    audioHaptics.setVibrationEnabled(vibrationEnabled);
  }, [soundEnabled, vibrationEnabled]);

  // Причина отказа при сохранении лежит над подходами. Человек в этот момент внизу страницы, поэтому показываем её сами.
  // Зависимость от saving перезапускает эффект на каждую попытку, даже если текст ошибки не изменился.
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!error || saving) return;
    errorRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
  }, [error, saving]);

  useEffect(() => {
    if (!focusRequest || consumedFocus.current === focusRequest.id) return;
    if (readOnly || !workoutId) {
      consumedFocus.current = focusRequest.id;
      return;
    }
    if (gymMode) {
      consumedFocus.current = focusRequest.id;
      selectGymSet(focusRequest.setId);
      return;
    }
    // Only an explicit rest-notification action focuses an input in the full list.
    const timer = window.setTimeout(() => {
      consumedFocus.current = focusRequest.id;
      const row = screenRef.current?.querySelector<HTMLElement>(
        `.set-row[data-exercise-id="${CSS.escape(focusRequest.exerciseId)}"][data-set-id="${CSS.escape(focusRequest.setId)}"]`,
      );
      row?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
      row?.scrollIntoView({ block: "center", behavior: "instant" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [focusRequest, gymMode, readOnly, selectGymSet, workoutId]);
  // Once per opening, not on every keystroke or clock tick. Never summon the
  // phone keyboard or override a notification, validation error or idle review.
  const openedDraft = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!gymKey || !draft || readOnly || draft.idleReview || openedDraft.current === gymKey) return;
    openedDraft.current = gymKey;
    const target = draft.resumeSet;
    if (!target || focusRequest || error || !draftEntry(draft.workout.exercises, target)) return;
    const screen = screenRef.current;
    const note = target.note && editingNote && screen?.querySelector(".pinned-note-editor input");
    const row = screen?.querySelector(
      `[data-exercise-id="${CSS.escape(target.exerciseId)}"][data-set-id="${CSS.escape(target.setId)}"]`,
    );
    const element = note || row;
    if (!element || !screen) return;
    const center = () => element.scrollIntoView({ block: "center", behavior: "instant" });
    center();
    // Cards outside the viewport use content-visibility:auto and initially
    // reserve only 280px. Correct the jump as neighbouring cards acquire
    // real heights, but never scroll over a new interaction.
    const recheck = (remaining: number) => requestAnimationFrame(() => {
      if (!element.isConnected || element.closest("[inert]") || screen.contains(document.activeElement)) return;
      const rect = element.getBoundingClientRect();
      if (rect.top < (pinRef.current?.getBoundingClientRect().bottom ?? 0) ||
          rect.bottom > (dockRef.current?.getBoundingClientRect().top ?? innerHeight)) center();
      if (remaining > 0) recheck(remaining - 1);
    });
    recheck(1);
  }, [draft, gymKey, editingNote, error, focusRequest, readOnly]);
  const restSeconds = draft?.workout.restSeconds ?? settings.restSeconds;
  const restDate = draft?.workout.date;
  const restZone = draft?.workout.timeZone ?? settings.timeZone;
  const restLoads = useMemo(() => workoutId && restDate && !draft?.editing
    ? new RestLoadHistory(history, { id: workoutId, date: restDate, timeZone: restZone }) : undefined,
  [workoutId, restDate, restZone, draft?.editing, history]);
  const exercises = draft?.workout.exercises;
  const flow = useMemo(() => new WorkoutFlow(exercises ?? []), [exercises]);
  const uncheckedEdits = useMemo(() => ManualSetEdits.unchecked(flow.positions, draft?.manualSetEdits), [flow, draft?.manualSetEdits]);
  const previous = useMemo(
    () =>
      new Map(
        (exercises ?? []).flatMap((e)=>[e,...ExecutionIdentity.split(e)]).map((e) => {
          const plan = e.sets.find((s) => s.laidV2?.plan)?.laidV2?.plan;
          const find = (pool: Workout[]) => lastEntry(plan ? pool.filter((w) => w.routineId === draft?.workout.routineId &&
            (w.programDate ?? w.date) < plan.scheduledDate && LaidV2Progression.regular(w)) : pool, e, workoutId, draft?.workout.date, {timeZone:settings.timeZone});
          // QA-R06-13: в обычной тренировке «прошлое» — последняя НЕразгрузочная запись; только разгрузочные — берём их.
          const last = DeloadEngine.isDeloadName(draft?.workout.name ?? "") ? find(history) : (find(DeloadEngine.regular(history)) ?? find(history));
          const sets = last?.sets.filter((s) => s.done) ?? [];
          return [
            ExecutionIdentity.key(e),
            {
              working: sets.filter((s) => !s.warmup),
              warmup: sets.filter((s) => s.warmup),
            },
          ];
        }),
      ),
    [history, exercises, workoutId, draft?.workout.date, draft?.workout.routineId, draft?.workout.name, settings.timeZone],
  );
  const prDetector = useMemo(
    () => new LivePrDetector(history, workoutId),
    [history, workoutId],
  );
  const detrainingPlan = useMemo(() => {
    if (!draft || draft.editing || !history.length) return null;
    const todayIso = draft.workout.date;
    const lastDate = history
      .filter((item) => item.id !== draft.workout.id && item.date < todayIso && item.exercises.some((e) => e.sets.some((s) => s.done && !s.warmup)))
      .map((item) => item.date)
      .sort()
      .at(-1);
    if (!lastDate) return null;
    const gapDays = Math.round(
      (Date.parse(`${todayIso}T12:00:00Z`) - Date.parse(`${lastDate}T12:00:00Z`)) / 86_400_000,
    );
    const plan = ProgressionEngine.evaluateDetraining(gapDays);
    return plan.active ? plan : null;
  }, [draft, history]);
  const activeRoutine = useMemo(
    () => (draft?.workout.routineId && routines ? routines.find((r) => r.id === draft.workout.routineId) : undefined),
    [draft?.workout.routineId, routines],
  );
  const activeLaidCycle = useMemo(
    () => (activeRoutine && routines ? LaidDupPlan.cycleOf(routines, activeRoutine) : []),
    [activeRoutine, routines],
  );
  const activeLaidPeriodization = useMemo(
    () => (activeRoutine ? LaidDupPlan.periodizationOf(activeRoutine) : undefined),
    [activeRoutine],
  );
  const bioRev = useStorageRevision(["tyaga:biomechanics-profile-change", "tyaga:joint-pain-change"]);
  const biomechanicsProfile = useMemo(() => {
    void bioRev;
    return BiomechanicsProfileStore.read(undefined, accountId);
  }, [accountId, bioRev]);
  const activeLaidPlan = useMemo(
    () => {
      void bioRev;
      return activeRoutine && draft
        ? LaidDupPlan.planFor(activeRoutine, draft.workout.programDate ?? draft.workout.date, {
            workouts: history,
            cycle: activeLaidCycle,
            accountId,
            longLevers: biomechanicsProfile.longLevers,
          })
        : null;
    },
    [activeRoutine, draft, history, activeLaidCycle, accountId, biomechanicsProfile.longLevers, bioRev],
  );
  // QA-R06-02 + периодическая/вставленная разгрузка: «прошлое» масштабируется от последнего
  // НЕразгрузочного результата упражнения, включая тренажёры (machine_stack), а не предлагает полный прошлый вес.
  const isPeriodicDeload = !!draft && (/Разгрузочная неделя/i.test(draft.workout.notes) || !!activeLaidPlan?.isDeload);
  const inDeload = !!draft && (DeloadEngine.isDeloadName(draft.workout.name) || isPeriodicDeload);
  const goals = useSeriesGoals(accountId);
  const goalWorkout = draft && !draft.editing && !draft.retro && !inDeload ? draft.workout : undefined;
  const liveGoals = useMemo(() => liveGoalRows(goalWorkout, goals), [goalWorkout, goals]);
  const activeLaidGuide = useMemo(
    () =>
      activeLaidPlan
        ? LaidDupPlan.weekGuide(activeLaidPlan.position, {
            light: activeLaidPeriodization?.light,
            deload: inDeload,
            totalWeeks: LaidDupPlan.totalWeeks(activeLaidPeriodization),
            version: activeLaidPeriodization?.version,
          })
        : null,
    [activeLaidPlan, activeLaidPeriodization, inDeload],
  );
  const deloadBase = useMemo(() => {
    if (!inDeload) return new Map<string, { working: SetEntry[]; warmup: SetEntry[] }>();
    const regular = DeloadEngine.regular(history);
    return new Map(
      (exercises ?? []).flatMap((e) => [e, ...ExecutionIdentity.split(e)]).map((e) => {
        const sets = lastEntry(regular, e, workoutId, draft?.workout.date, { timeZone: settings.timeZone })?.sets.filter((x) => x.done) ?? [];
        return [ExecutionIdentity.key(e), { working: sets.filter((x) => !x.warmup), warmup: sets.filter((x) => x.warmup) }] as const;
      }),
    );
  }, [inDeload, history, exercises, workoutId, draft?.workout.date, settings.timeZone]);
  const hasDraft = !!draft;
  const undoRemoval = () => {
    if (!draft || readOnly || saving) return;
    try {
      update(WorkoutUndo.restore(draft));
      setUndoError("");
    } catch (error) {
      setUndoError((error as Error).message);
    }
  };

  useLayoutEffect(() => {
    const screen = screenRef.current;
    const bar = barRef.current;
    const pin = pinRef.current;
    const dock = dockRef.current;
    if (!screen || !bar || !pin || !dock) return;

    let cancelled = false;
    const measure = () => {
      const collapse = Math.max(
        0,
        Math.round(pin.getBoundingClientRect().top - bar.getBoundingClientRect().top),
      );
      bar.style.setProperty("--bar-collapse", `${collapse}px`);
      // При крупном тексте сначала освобождаем шапку, а не действие записи.
      const limit = window.innerHeight * 0.65;
      const crowded = dock.offsetHeight + pin.offsetHeight > limit;
      const phone = window.matchMedia("(max-width: 700px), (pointer: coarse)").matches;
      const releaseHeader = phone && !!gymRowRef.current && crowded;
      const unpin = crowded && (!releaseHeader || dock.offsetHeight > limit);
      screen.toggleAttribute("data-release-header", releaseHeader);
      dock.toggleAttribute("data-unpinned", unpin);
      screen.style.setProperty("--workout-header-space", `${releaseHeader ? 12 : pin.offsetHeight + 12}px`);
      screen.style.setProperty("--workout-dock-space", `${unpin ? 12 : dock.offsetHeight + 12}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (observer) {
      observer.observe(bar);
      observer.observe(pin);
      observer.observe(dock);
    }
    return () => {
      cancelled = true;
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [hasDraft]);
  if (!draft)
    return (
      <div className="empty-state">
        <div className="empty-icon">
          <Play size={30} />
        </div>
        <h2>Нет активной тренировки</h2>
        <button className="button primary" onClick={onPick}>
          <Plus size={18} />
          Начать тренировку
        </button>
      </div>
    );
  const w = draft.workout;
  const isLaidV2 = activeLaidPeriodization?.version === "v2" || w.exercises.some((entry) => entry.sets.some((set) => !!set.laidV2?.plan));
  const repeatRir = !isLaidV2 && draft.repeatRir === true;
  const liveV2 = isLaidV2 && !draft.editing && !draft.retro;
  const nextV2RestSet = draft.restFocus ? flow.positions.find(({ set }) => set.id === draft.restFocus?.setId && !set.done) : undefined;
  // В разгрузку применяем сниженный вес. Цель RIR показываем отдельно от факта.
  const deloadNow: DeloadMode | undefined = DeloadEngine.isDeloadName(w.name)
    ? (deloadMode ?? "volume")
    : isPeriodicDeload
      ? "recovery"
      : undefined;
  const periodicFactor = isPeriodicDeload && !DeloadEngine.isDeloadName(w.name)
    ? (activeRoutine?.cycle?.weightFactor ?? 0.7)
    : null;
  const periodicDeloadRir = isPeriodicDeload && !DeloadEngine.isDeloadName(w.name)
    ? (activeRoutine?.cycle?.deloadRir ?? 4)
    : null;
  // `set` — когда «прошлое» искали по ключу подхода (контекст выполнения на уровне подхода): база ищется по тому же ключу (QA-R06-12).
  const deloaded = (entry: WorkoutExercise, previous: SetEntry | undefined, index: number, warmup = false, set?: SetEntry): SetEntry | undefined => {
    if (!previous || !deloadNow) return previous;
    const base = deloadBase.get(ExecutionIdentity.key(entry, set));
    const source = PreviousSets.pick(warmup ? (base?.warmup ?? []) : (base?.working ?? []), index);
    // Нет неразгрузочной базы: «прошлое» уже из разгрузки — второй раз вес не снижаем.
    if (!source) return previous;
    const loadMode = exerciseForEntry(entry)?.recording.loadMode;
    const weight =
      periodicFactor !== null
        ? DeloadEngine.isScalable(loadMode)
          ? Math.min(source.weight, Math.max(0, Math.round((source.weight * periodicFactor) / 2.5) * 2.5))
          : source.weight
        : DeloadEngine.scaleLoad(source.weight, loadMode, deloadNow);
    return { ...source, weight };
  };
  const applyDetrainingAdjustment = () => {
    if (!detrainingPlan || detrainingAppliedFor === w.id) return;
    const inv = toProgressionInventory(GymInventoryStore.read());
    const nextExercises = w.exercises.map((entry) => {
      const def = exerciseForEntry(entry);
      const loadMode = def?.recording.loadMode ?? "total_external";
      const timedEx = def?.recording.type === "duration";
      const scalable = !timedEx && DeloadEngine.isScalable(loadMode);
      const workingSetsList = entry.sets.filter((s) => !s.warmup);
      const sampleWeight = workingSetsList.find((s) => s.weight > 0)?.weight ?? 0;
      const adjusted = ProgressionEngine.applyDetrainingToPlan(
        sampleWeight,
        workingSetsList.length,
        detrainingPlan.gapDays,
        loadMode,
        inv,
      );
      let keptWorking = 0;
      const nextSets = entry.sets.flatMap((s) => {
        if (s.warmup) return [s];
        if (s.done) {
          keptWorking++;
          return [s];
        }
        if (keptWorking >= adjusted.setsCount) return [];
        keptWorking++;
        const nextW =
          scalable && s.weight > 0
            ? ProgressionEngine.applyDetrainingToPlan(
                s.weight,
                workingSetsList.length,
                detrainingPlan.gapDays,
                loadMode,
                inv,
              ).weightKg
            : s.weight;
        return [{ ...s, weight: nextW }];
      });
      return { ...entry, sets: nextSets };
    });
    update({ ...draft, workout: { ...w, exercises: nextExercises }, effortFloor: detrainingPlan.rirFloor ?? undefined });
    setDetrainingAppliedFor(w.id);
    onToast?.(
      `Применён мягкий вход после паузы ${detrainingPlan.gapDays} дн. (${Math.round(detrainingPlan.weightMultiplier * 100)} % веса, ${Math.round(detrainingPlan.volumeMultiplier * 100)} % объёма).`,
    );
  };

  const renderDdpGoalLine = (
    entry: WorkoutExercise,
    exercise: Exercise,
    before: { working: SetEntry[]; warmup: SetEntry[] } | undefined,
    isLaidTopLift: boolean,
  ) => {
    const spec = exercise.recording;
    if (
      isLaidV2 ||
      inDeload ||
      isLaidTopLift ||
      entry.sets.some(s => liveGoals.has(s.id)) ||
      spec.type === "duration" ||
      spec.loadMode === "bodyweight" ||
      !before?.working?.length ||
      entry.repMin === undefined ||
      entry.repMax === undefined
    ) {
      return null;
    }
    const inv = toProgressionInventory(GymInventoryStore.read());
    const recs = ProgressionEngine.recommendDdpSets({
      previousSets: before.working.map((s) => ({
        weight: s.weight,
        reps: s.reps,
        rir: s.rir,
      })),
      repMin: entry.repMin,
      repMax: entry.repMax,
      loadMode: spec.loadMode,
      inventory: inv,
    });
    const firstRec = recs[0];
    if (!firstRec || firstRec.recommendedWeight <= 0) return null;
    const prevFirstWeight = before.working[0]?.weight ?? 0;
    const delta = Math.round((firstRec.recommendedWeight - prevFirstWeight) * 100) / 100;
    return (
      <div className="ddp-goal-line">
        <span>
          Цель DDP: <strong>{fmt(firstRec.recommendedWeight)} кг × {firstRec.recommendedReps}</strong> (RIR 1–2)
        </span>
        {firstRec.action === "increase_weight" && delta > 0 ? (
          <span className="ddp-upgrade-badge">+{fmt(delta)} кг</span>
        ) : firstRec.action === "hold_improve_rir" ? (
          <span className="ddp-hold-badge">Удержать до RIR 1–2</span>
        ) : null}
      </div>
    );
  };

  const renderIntraAutoregBar = (
    entry: WorkoutExercise,
    ei: number,
    exercise: Exercise,
    before: { working: SetEntry[]; warmup: SetEntry[] } | undefined,
    isLaidTopLift: boolean,
  ) => {
    const spec = exercise.recording;
    if (isLaidV2) {
      if (!liveV2 || inDeload) return null;
      const completed = entry.sets.filter((set) => LaidV2Log.working(entry, set) && !!set.laidV2?.plan)
        .sort((a, b) => (b.laidV2?.endedAt ?? 0) - (a.laidV2?.endedAt ?? 0))[0];
      const next = entry.sets.find((set) => !set.warmup && !set.done && !set.laidV2?.startedAt && !!set.laidV2?.plan);
      if (!completed || !next) return null;
      const key = `${w.id}:v2:${completed.id}:${next.id}:${completed.reps}:${completed.rir}:${LaidV2Log.load(entry, completed)}:${LaidV2Log.restClass(completed)}`;
      if (dismissedAutoreg[key]) return null;
      const advice = LaidV2Progression.restAdvice(entry, completed, next);
      if (!advice) return null;
      return (
        <div className="intra-autoreg-bar" role="status">
          <span>{advice.text}</span>
          <div className="intra-autoreg-actions">
            {advice.rest !== undefined ? (
              <button type="button" className="button secondary" onClick={() => {
                update(WorkoutRestTimer.ensureMinimum(draft, advice.rest!, Date.now(), {
                  exerciseId: entry.exerciseId, setId: next.id,
                }));
                setDismissedAutoreg((prev) => ({ ...prev, [key]: true }));
              }}>Дать полную паузу</button>
            ) : advice.decrease ? (() => {
              const load = LaidV2Log.load(entry, next);
              const lower = LaidV2Progression.nextLoad(entry, load, toProgressionInventory(GymInventoryStore.read(accountId)), false);
              if (lower === load) return null;
              return <button type="button" className="button secondary" onClick={() => {
                patchExercise(ei, { sets: entry.sets.map((set) => set.id === next.id ? LaidV2Log.mod(entry, set, { loadKg: lower }, "adjusted") : set) });
                setDismissedAutoreg((prev) => ({ ...prev, [key]: true }));
              }}>Облегчить следующий</button>;
            })() : null}
            {advice.rest !== undefined && (() => {
              const target = LaidV2Log.target(next)!;
              const load = LaidV2Log.load(entry, next);
              const alternate = target.min < target.reps ? { reps: target.min } :
                { loadKg: LaidV2Progression.nextLoad(entry, load, toProgressionInventory(GymInventoryStore.read(accountId)), false) };
              if ("loadKg" in alternate && alternate.loadKg === load) return null;
              return <button type="button" className="button secondary" onClick={() => {
                patchExercise(ei, { sets: entry.sets.map((set) => set.id === next.id ? LaidV2Log.mod(entry, set, alternate, "adjusted") : set) });
                setDismissedAutoreg((prev) => ({ ...prev, [key]: true }));
              }}>{"reps" in alternate ? `Нет времени: цель ${alternate.reps} повт.` : "Нет времени: легче"}</button>;
            })()}
            <button type="button" className="icon-button" aria-label="Скрыть подсказку"
              onClick={() => setDismissedAutoreg((prev) => ({ ...prev, [key]: true }))}><X size={14} aria-hidden="true" /></button>
          </div>
        </div>
      );
    }
    if (spec.type === "duration" || spec.loadMode === "bodyweight") return null;
    if (isLaidTopLift && activeLaidPlan && activeLaidPlan.heavy.weightKg !== activeLaidPlan.work.weightKg) {
      return null;
    }
    const workingSetsAll = entry.sets.filter((s) => !s.warmup);
    const firstDone = workingSetsAll.find((s) => s.done && s.reps > 0);
    const remainingUndone = workingSetsAll.filter((s) => !s.done);
    if (!firstDone || remainingUndone.length === 0) return null;
    const autoregKey = `${w.id}:${ei}:${firstDone.id}:${firstDone.reps}:${firstDone.rir ?? "n"}`;
    if (dismissedAutoreg[autoregKey]) return null;

    const targetReps =
      isLaidTopLift && activeLaidPlan
        ? activeLaidPlan.heavy.reps
        : (entry.repMin ?? entry.repMax ?? before?.working?.[0]?.reps ?? 0);
    if (targetReps <= 0) return null;
    const plannedWeight = remainingUndone[0].weight || firstDone.weight;
    const inv = toProgressionInventory(GymInventoryStore.read());
    const adj = IntraSessionAutoregulator.evaluate({
      exerciseId: entry.exerciseId,
      isCompoundAxial: DeloadEngine.axialLoadMultiplier(exercise) >= 1.0,
      loadMode: spec.loadMode,
      plannedWeight,
      targetReps,
      targetRIR: isLaidTopLift && activeLaidPlan?.v3TargetTopRir !== undefined ? activeLaidPlan.v3TargetTopRir : 2,
      actualReps: firstDone.reps,
      actualRIR: firstDone.rir,
      remainingSetsCount: remainingUndone.length,
      inventory: inv,
    });
    if (!adj.shouldNotify || (inDeload && adj.status === "high_performance")) {
      return null;
    }
    return (
      <div className={`intra-autoreg-bar status-${adj.status}`} role="status">
        <span>{adj.messageShort}</span>
        <div className="intra-autoreg-actions">
          <button
            type="button"
            className="button secondary intra-autoreg-apply"
            onClick={() => {
              let nextSets = entry.sets.map((s) =>
                s.warmup || s.done
                  ? s
                  : {
                      ...s,
                      weight: adj.adjustedWeight,
                      ...(adj.repCap !== null && s.reps > adj.repCap
                        ? { reps: adj.repCap }
                        : {}),
                    },
              );
              if (adj.dropLastSet) {
                for (let idx = nextSets.length - 1; idx >= 0; idx--) {
                  if (!nextSets[idx].warmup && !nextSets[idx].done) {
                    nextSets = nextSets.filter((_, j) => j !== idx);
                    break;
                  }
                }
              }
              patchExercise(ei, { sets: nextSets });
              setDismissedAutoreg((prev) => ({ ...prev, [autoregKey]: true }));
              onToast?.(`Применено: ${adj.adjustedWeight} кг${adj.dropLastSet ? " · −1 подход" : ""}.`);
            }}
          >
            Применить
          </button>
          <button
            type="button"
            className="icon-button intra-autoreg-dismiss"
            aria-label="Скрыть подсказку"
            onClick={() =>
              setDismissedAutoreg((prev) => ({ ...prev, [autoregKey]: true }))
            }
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  const applyReadinessAdjustment = (level: "worse" | "hard") => {
    if (appliedReadiness) return;
    const hasUndoneWorking = w.exercises.some((entry) => entry.sets.some((s) => !s.warmup && !s.done));
    if (!hasUndoneWorking) {
      onToast?.("Нет невыполненных рабочих подходов для корректировки.");
      return;
    }
    const inv = toProgressionInventory(GymInventoryStore.read());
    const targetRir = level === "worse" ? 2 : 3;
    let adjustedSets = 0;
    let trimmedSets = 0;
    const nextExercises = w.exercises.map((entry) => {
      const def = exerciseForEntry(entry);
      const loadMode = def?.recording.loadMode ?? "total_external";
      const timedEx = def?.recording.type === "duration";
      const scalable = !timedEx && DeloadEngine.isScalable(loadMode);
      const isCompoundAxial = DeloadEngine.axialLoadMultiplier(def) >= 1.0;
      const workingCount = entry.sets.filter((s) => !s.warmup).length;

      let sets = entry.sets.map((s) => {
        if (s.done || s.warmup || s.laidV2?.startedAt) return s;
        const adj = IntraSessionAutoregulator.preSessionAdjustment({
          status: level,
          isCompoundAxial,
          plannedWeight: isLaidV2 ? LaidV2Log.load(entry, s) : s.weight,
          plannedSetsCount: workingCount,
          loadMode,
          inventory: inv,
        });
        if (s.laidV2?.plan) {
          const old = LaidV2Log.load(entry, s);
          const loadKg = scalable && old > 0 || loadMode === "assisted_bodyweight" ? adj.adjustedWeight : old;
          if (loadKg !== old) adjustedSets++;
          return LaidV2Log.mod(entry, s, { loadKg, rir: Math.max(targetRir, LaidV2Log.target(s)?.rir ?? 0) }, "readiness");
        }
        const nextWeight = scalable && s.weight > 0 ? adj.adjustedWeight : s.weight;
        if (nextWeight !== s.weight) adjustedSets++;
        return {
          ...s,
          weight: Math.round(nextWeight * 100) / 100,
        };
      });
      if (level === "hard") {
        const plan = IntraSessionAutoregulator.preSessionAdjustment({
          status: "hard",
          isCompoundAxial,
          plannedWeight: 0,
          plannedSetsCount: workingCount,
          loadMode,
          inventory: inv,
        });
        const toRemove = Math.max(0, workingCount - plan.targetSetsCount);
        for (let k = 0; k < toRemove; k++) {
          let lastUndoneIdx = -1;
          for (let i = sets.length - 1; i >= 0; i--) {
            if (!sets[i].warmup && !sets[i].done && !sets[i].laidV2?.startedAt) {
              lastUndoneIdx = i;
              break;
            }
          }
          if (lastUndoneIdx !== -1) {
            sets = sets.filter((_, i) => i !== lastUndoneIdx);
            trimmedSets++;
          }
        }
      }
      return { ...entry, sets };
    });
    update({ ...draft, workout: { ...w, exercises: nextExercises }, effortFloor: targetRir });
    setReadinessApplied({ workoutId: w.id, level });
    onToast?.(
      level === "worse"
        ? `Смягчили оставшиеся подходы (база −5 %, остальные упражнения −2,5 %, RIR ${targetRir}${adjustedSets ? `, подходов: ${adjustedSets}` : ""}).`
        : `Включён щадящий режим (база −10 %, остальные упражнения −5 %, RIR ${targetRir}${trimmedSets ? `, убрано подходов: ${trimmedSets}` : ""}).`,
    );
  };
  // Подсказки и замены не должны подставлять усилие. Ручной ввод и отмена идут отдельно.
  const setWorkout = (workout: Workout) => update({ ...draft, workout: WorkoutInput.proposal(workout, w) });
  const patchExercise = (ei: number, patch: Partial<WorkoutExercise>) =>
    setWorkout({
      ...w,
      exercises: w.exercises.map((e, i) => (i === ei ? { ...e, ...patch } : e)),
    });

  const cycleSetKind = (s: SetEntry): { kind: "normal" | "warmup" | "dropset" | "myorep"; warmup: boolean } => {
    const cur = s.kind || (s.warmup ? "warmup" : "normal");
    if (cur === "normal") return { kind: "warmup", warmup: true };
    if (cur === "warmup") return { kind: "dropset", warmup: false };
    if (cur === "dropset") return { kind: "myorep", warmup: false };
    return { kind: "normal", warmup: false };
  };

  const beginV2Set = (ei: number, si: number) => {
    if (!liveV2 || readOnly) return;
    const entry = w.exercises[ei], set = entry.sets[si];
    if (set.done || set.laidV2?.startedAt || w.exercises.some((e) => e.sets.some((s) => !s.done && s.laidV2?.startedAt))) return;
    const laidV2 = LaidV2Log.begin(w, entry, set, Date.now());
    update({
      ...WorkoutRestTimer.stop(draft),
      resumeSet: { exerciseId: entry.exerciseId, setId: set.id },
      workout: { ...w, exercises: w.exercises.map((e, i) => i === ei ? { ...e, sets: e.sets.map((s, j) => j === si ? { ...s, laidV2 } : s) } : e) },
    });
  };

  /** Weight and reps can follow the edit. Effort follows only on explicit request. */
  const changeSet = (ei: number, si: number, patch: Partial<SetEntry>, propagate = false) => {
    const targetEx = w.exercises[ei];
    const targetSet = targetEx.sets[si];
    if (patch.done !== undefined && (readOnly || saving || patch.done === targetSet.done)) return false;
    if (isLaidV2 && ("rir" in patch || "done" in patch)) {
      const details = { ...targetSet.laidV2 };
      if ("rir" in patch) {
        if (patch.rir != null) details.rirSource = "explicit";
        else delete details.rirSource;
      }
      if (patch.done === true && details.rirSource !== "explicit") patch = { ...patch, rir: null };
      if (patch.done === true && liveV2) {
        const now = Date.now();
        const painLogs = JointPainStore.read(undefined, now, accountId);
        if (readiness === "worse" || readiness === "hard" || painLogs.length && new JointGuardEngine()
          .evaluateExerciseSafety(targetEx.exerciseId, painLogs, biomechanicsProfile.longLevers, now).action !== "allow") details.suppressed = true;
        details.endedAt = now;
        if (details.startedAt !== undefined && (now < details.startedAt || now - details.startedAt > 10 * 60_000)) {
          delete details.startedAt;
          if (details.rest?.source === "measured") delete details.rest;
        }
      } else if (patch.done === false) {
        delete details.startedAt;
        delete details.endedAt;
        delete details.rest;
        delete details.suppressed;
      }
      patch = { ...patch, laidV2: details };
    }
    const transition = patch.done ? flow.after(targetSet.id) : undefined;
    const next = transition?.position;
    const editedEntry = {
      ...targetEx, sets: WorkoutInput.edit(targetEx.sets, si, patch, propagate, repeatRir, followersRef.current),
    };
    const rest = patch.done && !draft.editing ? WorkoutSetRest.forSet(editedEntry, si, transition?.shortTransition === true, {
      fallbackSeconds: restSeconds, inDeload, plan: activeLaidPlan, periodization: activeLaidPeriodization,
      loads: restLoads, exercises: w.exercises, v2: isLaidV2,
    }, next?.set) : null;
    const shouldAutoResume =
      !draft.editing &&
      !draft.manualDuration &&
      draft.restored === true &&
      draft.clock.runningSince === null;

    const now = Date.now();
    const nextDraft = rest ? WorkoutRestTimer.start(draft, rest.seconds, now,
      next ? { exerciseId: next.entry.exerciseId, setId: next.set.id } : undefined,
      targetSet.id, rest,
    ) : patch.done === false ? { ...draft, ...WorkoutInput.uncheckRest(draft, targetSet.id) } : draft;
    const edited: Draft = {
      ...nextDraft,
      resumeSet: patch.done ? nextDraft.restFocus : { exerciseId: targetEx.exerciseId, setId: targetSet.id },
      manualSetEdits: ManualSetEdits.record(draft.manualSetEdits, targetEx.exerciseId, targetSet, patch),
      ...(shouldAutoResume
        ? {
            restored: false,
            clock: { ...draft.clock, runningSince: now },
          }
        : {}),
      workout: {
        ...w,
        exercises: w.exercises.map((e, i) => i === ei ? editedEntry : e),
      },
    };
    if (patch.done === undefined) {
      update(edited);
    } else {
      const result = commitSet?.(draft, edited);
      if (result !== "saved") {
        if (result === "failed") setFailedMark(targetSet);
        return false;
      }
      setFailedMark(null);
      if (patch.done) audioHaptics.playSetDone();
    }
    return next;
  };

  const addSet = (ei: number, warmup: boolean) => {
    const entry = w.exercises[ei];
    if (entry.sets.length >= 30) return;
    const spec = exerciseForEntry(entry)!.recording;
    const last = entry.sets.filter((set) => set.warmup === warmup).at(-1);
    const timed = spec.type === "duration";
    const next: SetEntry = {
      ...makeSets(1, last?.weight ?? 0, timed ? 1 : last?.reps ?? 0, repeatRir && !warmup ? last?.rir ?? null : null)[0],
      warmup,
      ...(warmup ? { kind: "warmup" } : {}),
      ...(timed ? { rir: null, durationSeconds: last?.durationSeconds } : {}),
      ...(spec.loadMode === "assisted_bodyweight" && last?.assistanceKg !== undefined
        ? { assistanceKg: last.assistanceKg }
        : {}),
    };
    const sets = [...entry.sets];
    const firstWorking = warmup ? sets.findIndex((set) => !set.warmup) : -1;
    sets.splice(firstWorking < 0 ? sets.length : firstWorking, 0, next);
    update({ ...draft, workout: { ...w, exercises: w.exercises.map((e, i) => i === ei ? { ...e, sets } : e) } });
    if (gymMode) selectGymSet(next.id);
  };

  const removeGymSet = ({ exerciseIndex, setIndex }: WorkoutSetPosition) => {
    const next = WorkoutUndo.set(draft, exerciseIndex, setIndex);
    if (next === draft) return;
    const sets = next.workout.exercises[exerciseIndex].sets;
    update(next);
    selectGymSet(sets[Math.min(setIndex, sets.length - 1)].id);
  };

  const removeGymExercise = (exerciseIndex: number) => {
    const next = WorkoutUndo.exercise(draft, exerciseIndex);
    if (next === draft) return;
    const remaining = next.workout.exercises;
    const nextEntry = remaining[Math.min(exerciseIndex, remaining.length - 1)];
    update(next);
    selectGymSet(nextEntry?.sets[0]?.id ?? null);
  };

  const bumpWeight = (ei: number, si: number, delta: number) => {
    const s = w.exercises[ei].sets[si];
    const spec = exerciseForEntry(w.exercises[ei])!.recording;
    const assisted = spec.loadMode === "assisted_bodyweight";
    const current = assisted ? s.assistanceKg ?? 0 : s.weight;
    const next = WorkoutInput.shiftLoad(current, delta);
    if (next !== current) audioHaptics.vibrateLight();
    changeSet(ei, si, assisted ? { assistanceKg: next } : { weight: next }, true);
  };

  const bumpReps = (ei: number, si: number, delta: number) => {
    const s = w.exercises[ei].sets[si];
    const spec = exerciseForEntry(w.exercises[ei])!.recording;
    if (spec.type === "duration") {
      const cur = s.durationSeconds ?? 0;
      const next = Math.max(0, Math.min(SetCompleteness.MAX_DURATION_SECONDS, cur + delta));
      changeSet(ei, si, { durationSeconds: next === 0 ? undefined : next, reps: 1 }, true);
    } else {
      const next = Math.max(0, Math.min(200, s.reps + delta));
      changeSet(ei, si, { reps: next }, true);
    }
  };

  const applyOrder = (exercises: WorkoutExercise[], index: number, undo: ExerciseMoveUndo | null) => {
    if (readOnly || saving || !canEdit()) return;
    // Pin the implicit first unfinished set too: reordering must not start another exercise.
    const selected = gymMode && flow.current(gymSetId);
    if (selected && selected.set.id !== gymSetId) selectGymSet(selected.set.id);
    update({ ...draft, workout: { ...w, exercises } });
    setLastMove(undo);
    setAnnouncement(undo ? `${entryName(exercises[index])}: место ${index + 1} из ${exercises.length}` : "Перенос отменён");
    requestAnimationFrame(() => {
      const handle = screenRef.current?.querySelectorAll<HTMLButtonElement>(".workout-grip")[index];
      handle?.focus({ preventScroll: true });
      handle?.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
  };
  const moveExercise = (from: number, to: number) => {
    const moved = moveExerciseBlock(w.exercises, from, to);
    if (moved) applyOrder(moved.exercises, moved.undo.index, moved.undo);
  };
  const orderKey = exerciseOrderKey(w.exercises);
  const undoMove = () => {
    if (!lastMove) return;
    const restored = undoExerciseMove(w.exercises, lastMove);
    if (restored) applyOrder(restored, lastMove.previous.indexOf(lastMove.index), null);
  };
  const renderOrder = (index: number) => (
    <ExerciseGrip key={orderKey} entries={w.exercises} index={index} onMove={moveExercise}
      onUndo={lastMove?.order === orderKey && lastMove.index === index ? undoMove : undefined} />
  );

  // R07-REQ04: у записи задним числом длительность задана, а не считается от «сейчас».
  const zone = w.timeZone ?? settings.timeZone;
  const retroLabel = draft.editing ? null : BackdatedWorkout.label(draft, settings.timeZone);
  const deloadLine =
    !draft.editing && !inDeload ? DeloadHint.line(deloadPlan, localDate(new Date(), zone)) : null;
  const applyDeload = () => {
    if (!deloadPlan) return;
    const regular = DeloadEngine.regular(history);
    const result = DeloadHint.apply(
      w,
      deloadPlan.mode,
      (entry) => lastEntry(regular, entry, workoutId, w.date, { timeZone: settings.timeZone })?.sets.filter((s) => s.done && !s.warmup),
    );
    if (result.changed) setWorkout(!isLaidV2 ? result.workout : {
      ...result.workout, exercises: result.workout.exercises.map((entry, ei) => ({
        ...entry, sets: entry.sets.map((set, i) => {
          const old = w.exercises[ei].sets[i];
          return old.laidV2?.plan ? LaidV2Log.mod(entry, old, { loadKg: LaidV2Log.load(entry, set), rir: 4, restSeconds: 120 }, "deload") : set;
        }),
      })),
    });
    const skipped = result.skipped ? ` Тренажёры и вес тела пропущены: ${result.skipped} упр.` : "";
    onToast?.(
      result.changed
        ? `Подставлено ${DeloadHint.percent(deloadPlan.mode)} % от последней обычной тренировки: ${result.exercises} упр.${skipped}`
        : `Подставлять нечего: веса уже разгрузочные или нет прошлой обычной тренировки с этими упражнениями.${skipped}`,
    );
  };
  const manualClock = BackdatedWorkout.manualDuration(draft, settings.timeZone);
  const toggleSessionClock = () =>
    update(
      draft.clock.runningSince === null
        ? {
            ...draft,
            manualDuration: false,
            restored: false,
            clock: {
              elapsedMs: draft.manualDuration
                ? w.duration * 60000
                : draft.clock.elapsedMs,
              runningSince: Date.now(),
            },
          }
        : checkpointDraft(draft, Date.now(), true),
    );
  // Дату позже сегодняшней не принимаем (max у поля это и обещает, но вручную вводится любая).
  const dateField = (panel = false) => (
    <label>
      Дата
      <input
        type="date"
        disabled={saving}
        aria-label={panel ? "Дата записи" : "Дата"}
        max={localDate(new Date(), zone)}
        value={w.date}
        onChange={(e) => {
          if (e.target.value > localDate(new Date(), zone)) return;
          setWorkout({ ...w, date: e.target.value });
        }}
      />
      {zone && <small className="tiny">{TimeZoneChoices.label(zone)} · {draft.editing || draft.retro ? "дата записи" : "по умолчанию — день начала"}</small>}
    </label>
  );
  const durationField = (historical = false) => historical ? (
    <label>
      Длительность, мин
      <ClearableNumberInput
        aria-label="Длительность записи, минуты"
        disabled={saving}
        inputMode="numeric"
        min={1}
        max={1440}
        value={w.duration}
        emptyValue={0}
        zeroAsEmpty
        placeholder={`Авто: ${BackdatedWorkout.estimateMinutes(w)}`}
        onValueChange={(value) => setWorkout({ ...w, duration: value ?? 0 })}
      />
    </label>
  ) : (
    <WorkoutAutoDuration draft={draft} manualClock={manualClock} />
  );
  const summary = volumeSummary([w]);
  const { workingDone: doneWorking, workingTotal: totalWorking } = flow;
  /** Общие свойства числовых полей строки: выбрать подход и выделить число при касании. */
  const fieldProps = (ei: number, si: number) => ({
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      lastGymMark.current = null;
      selectOnFocus.onFocus(e);
      followersRef.current = SetPropagation.followers(w.exercises[ei].sets, si);
      setActiveSetKey(w.exercises[ei].sets[si].id);
    },
    onMouseUp: selectOnFocus.onMouseUp,
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      selectOnFocus.onBlur(e);
      followersRef.current = null;
    },
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
  });
  const nameForSet = (entry: WorkoutExercise, si: number) => `${entryName(entry)}, подход ${si + 1}`;
  const renderSet = (entry: WorkoutExercise, ei: number, si: number, gym = false, kindIndex = 0, quickControls?: ReactNode) => {
    const set = entry.sets[si];
    const exercise = exerciseForEntry(entry)!;
    const spec = exercise.recording;
    const timed = spec.type === "duration";
    const assistance = spec.loadMode === "assisted_bodyweight";
    const noLoad = spec.loadMode === "bodyweight";
    const perSide = !timed && spec.repsMode === "per_side";
    const name = nameForSet(entry, si);
    const comparable = previous.get(ExecutionIdentity.key(entry, set));
    const comparableIndex = ExecutionIdentity.setIndex(entry, set);
    const last = (set.warmup ? comparable?.warmup : comparable?.working)?.[comparableIndex];
    const lastText = previousLabel(entry, last);
    const fromLast = deloaded(entry, last, comparableIndex, set.warmup, set);
    const shownPrevText = deloadNow && fromLast ? previousLabel(entry, fromLast) : lastText;
    const step = gym && !timed && !noLoad ? (() => {
      const inv = toProgressionInventory(GymInventoryStore.read());
      if (spec.loadMode === "machine_stack" && recordsLoadedPlates(exercise.id)) return inv.minPlateKg;
      return equipmentStepKg((assistance ? set.assistanceKg : set.weight) || inv.barbellWeightKg, spec.loadMode, inv);
    })() : 1;
    const isActive = !gym && activeSetKey === set.id;
    const isLaidTopSet = !gym && !set.warmup && kindIndex === 0 && LaidDupPlan.hasPlanWeight(entry);
    const laidGuidance =
      activeLaidPlan && activeLaidPeriodization
        ? LaidDupPlan.exerciseGuidance(
            activeLaidPeriodization.day,
            entry.exerciseId,
            activeLaidPlan,
            activeLaidPeriodization.substitutions,
            { deload: inDeload },
          )
        : null;
    const target = LaidV2Log.target(set);
    const showStart = liveV2 && !set.done && (gym || isActive || nextV2RestSet?.set.id === set.id || flow.current(null)?.set.id === set.id);
    const startedRest = set.laidV2?.startedAt ? LaidV2Log.restClass(set) : undefined;
    const observed = showStart && target && (!startedRest || startedRest === "normal")
      ? LaidV2Review.observedRange(history, entry, set, w.date) : null;
    const programRir = target ? inputNumber(target.rir) : set.warmup
      ? "—"
      : inDeload
        ? String(periodicDeloadRir ?? (deloadNow ? DELOAD_PRESETS[deloadNow].targetRir : 4))
        : laidGuidance
          ? laidGuidance.role === "lift" && activeLaidPlan?.prescriptionMode === "percent_1rm"
            ? kindIndex === 0
              ? activeLaidPlan.position.wave === 3
                ? "1"
                : "1–2"
              : "2–3"
            : laidGuidance.rirPlaceholder
          : "—";
    const rirPlaceholder = !set.warmup && programRir === "—" && draft.effortFloor != null
      ? `${draft.effortFloor}+` : programRir;
    const missing = needs?.setId === set.id && SetCompleteness.missing(exercise, set) === needs.field
      ? needs.field
      : null;
    const hintId = `${hintPrefix}-${ei}-${si}`;
    const invalid = (field: MissingField) => ({
      "aria-invalid": missing === field || undefined,
      "aria-describedby": missing === field ? hintId : undefined,
      "data-set-field": field,
    });
    const field = (label: string, input: ReactNode) => gym ? <label><span>{label}</span>{input}</label> : input;
    const loadLabel = assistance ? "Помощь, кг" : spec.loadMode === "per_implement"
      ? "На гантель, кг" : spec.loadMode === "added_bodyweight"
        ? "Доп. вес, кг" : recordsLoadedPlates(exercise.id) ? "Блины, кг"
          : spec.loadMode === "machine_stack" ? "Стек, кг" : "Вес, кг";
    const plannedMin = target?.min ?? entry.repMin;
    const plannedMax = target?.max ?? entry.repMax;
    const plannedRange = plannedMin !== undefined && plannedMax !== undefined
      ? plannedMin === plannedMax ? String(plannedMin) : `${plannedMin}–${plannedMax}`
      : "—";
    const startPrompt = showStart && (
      <div className="v2-set-context">
        {set.laidV2?.startedAt ? <button type="button" className="button secondary" onClick={() => {
          changeSet(ei, si, { laidV2: { ...set.laidV2, startedAt: undefined, rest: undefined } });
        }}>Отменить начало</button> : <button type="button" className="button secondary" aria-label={`Начать подход: ${name}`} onClick={() => beginV2Set(ei, si)}>Начать подход</button>}
        {!gym && target && <span>Цель: {target.min === target.max ? target.reps : `${target.min}–${target.max}`} повт. · RIR {String(target.rir).replace(".", ",")}</span>}
        {target && set.laidV2?.plan?.role === "top" && !set.laidV2.startedAt && !entry.sets.some((s) => s.warmup && s.done && s.laidV2?.endedAt) && <span>Для нового ТМ нужны отметка окончания разминки и старт топ-сета после паузы.</span>}
        {observed && <span>При плановой паузе: {observed[0] === observed[1] ? observed[0] : observed.join("–")} повт. по истории</span>}
        {startedRest === "short" && target && <span>Пауза короче плана. Не добирай повторы ценой RIR.</span>}
      </div>
    );
    const priorLoad = fromLast ?? last;
    const suggestedLoad = assistance ? priorLoad?.assistanceKg : priorLoad?.weight;
    const fields = (
      <>
        {noLoad ? (gym ? null : <span className="no-load-value" aria-label="Без внешнего веса">—</span>) : field(loadLabel, (
          <ClearableNumberInput
            key={`${set.id}-${assistance ? "assistance" : "weight"}`}
            aria-label={`${name}, ${assistance ? "помощь" : "вес"}`}
            title={recordingLabel(entry)}
            min="0"
            max="1000"
            step="0.001"
            inputMode="decimal"
            value={assistance ? set.assistanceKg : set.weight}
            emptyValue={assistance ? undefined : 0}
            zeroAsEmpty={!assistance}
            placeholder={suggestedLoad !== undefined && suggestedLoad > 0 ? String(suggestedLoad) : undefined}
            {...invalid(assistance ? "assistance" : "weight")}
            {...fieldProps(ei, si)}
            onValueChange={(next) => {
              changeSet(
                ei,
                si,
                assistance ? { assistanceKg: next ?? undefined, weight: 0 } : { weight: next ?? 0 },
                true,
              );
            }}
          />
        ))}
        {field(timed ? "Секунды" : perSide ? "Повторы на сторону" : "Повторы", (
          <ClearableNumberInput
            key={`${set.id}-${timed ? "duration" : "reps"}`}
            aria-label={`${name}, ${timed ? "секунды" : "повторы"}${perSide ? " на сторону" : ""}`}
            min="1"
            max={timed ? SetCompleteness.MAX_DURATION_SECONDS : 200}
            inputMode="numeric"
            value={timed ? set.durationSeconds : set.reps}
            emptyValue={timed ? undefined : 0}
            zeroAsEmpty
            placeholder={timed ? (last?.durationSeconds ? String(last.durationSeconds) : undefined) : (last && last.reps > 0 ? String(last.reps) : plannedRange)}
            {...invalid(timed ? "duration" : "reps")}
            {...fieldProps(ei, si)}
            onValueChange={(next) => {
              changeSet(
                ei,
                si,
                timed ? { durationSeconds: next ?? undefined, reps: 1 } : { reps: next ?? 0 },
                true,
              );
            }}
          />
        ))}
        {field(timed ? "Дистанция, км" : "RIR", (
          <ClearableNumberInput
            key={`${set.id}-${timed ? "distance" : "rir"}`}
            aria-label={`${name}, ${timed ? "дистанция, км" : "RIR"}`}
            min="0"
            max={timed ? "1000" : "10"}
            step={timed ? "0.01" : "0.5"}
            inputMode="decimal"
            value={timed ? set.distanceKm : set.rir}
            emptyValue={timed ? undefined : null}
            placeholder={timed || gym ? "—" : rirPlaceholder}
            {...invalid(timed ? "distance" : "rir")}
            {...fieldProps(ei, si)}
            onValueChange={(next) =>
              changeSet(
                ei,
                si,
                timed
                  ? { distanceKm: next ?? undefined }
                  : { rir: next ?? null },
                true,
              )
            }
          />
        ))}
      </>
    );
    const toggleLabel = set.done ? "Снять отметку" : "Отметить выполненным";
    const validate = (row: HTMLElement) => {
      const field = SetCompleteness.missing(exercise, set);
      if (!field) return true;
      setNeeds({ setId: set.id, field });
      row.querySelector<HTMLInputElement>(`[data-set-field="${field}"]`)?.focus();
      return false;
    };
    const toggleSet = (row: HTMLElement, rapidTouch = true) => {
      if (!row.isConnected || row.dataset.setId !== set.id || row.dataset.exerciseId !== entry.exerciseId) return false;
      const now = performance.now();
      if (gym && rapidTouch && lastGymMark.current !== null && now - lastGymMark.current < 350) return false;
      if (!set.done && !validate(row)) return false;
      const next = changeSet(ei, si, { done: !set.done });
      if (next === false) return false;
      if (gym) lastGymMark.current = now;
      setNeeds(null);
      if (!set.done && (gym || gymSetId === set.id)) selectGymSet(next?.set.id ?? set.id);
      return true;
    };
    const shiftField = (field: MissingField, delta: number) => {
      if (field === "weight" || field === "assistance") bumpWeight(ei, si, delta);
      else if (field === "rir") changeSet(ei, si, { rir: Math.min(10, Math.max(0, (set.rir ?? 0) + delta)) }, true);
      else if (field === "distance") changeSet(ei, si, { distanceKm: WorkoutInput.shiftLoad(set.distanceKm ?? 0, delta) });
      else bumpReps(ei, si, delta);
    };
    const check = (
      <button
        type="button"
        className={gym ? `button ${set.done ? "secondary" : "primary"} gym-set-check` : "set-check"}
        disabled={saving || readOnly}
        aria-label={`${toggleLabel}: ${name}`}
        aria-pressed={set.done}
        onPointerDown={event => {
          pressedSet.current = set;
          // Do not collapse the IME strip between pointerdown and click.
          if (gym && gymRowRef.current?.contains(document.activeElement)) event.preventDefault();
        }}
        onPointerCancel={() => { pressedSet.current = null; }}
        onKeyDown={event => {
          if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
        }}
        onClick={(event) => {
          event.stopPropagation();
          const pressed = pressedSet.current;
          pressedSet.current = null;
          const touch = (event.nativeEvent as PointerEvent).pointerType === "touch";
          // Chromium can count a fresh tap on the checked row as click #2. Only the full list
          // has a stable button per row; the gym button may already point at the next set.
          const undoTap = touch && !gym && set.done && pressed === set;
          if ((event.detail > 1 && !undoTap) || (event.detail > 0 && pressed && pressed !== set)) return;
          const row = gym ? gymRowRef.current : event.currentTarget.closest<HTMLElement>(".set-row");
          if (row) toggleSet(row, touch);
        }}
      >
        <svg className="set-check-feedback" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <m.path
            d="M4 12l5 5L20 6"
            initial={false}
            variants={setCheckFeedback}
            animate={set.done && !reducedMotion ? "complete" : "idle"}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: "easeOut" }}
          />
        </svg>
        {gym && (set.done ? toggleLabel : "Записать подход")}
      </button>
    );
    const editor = (
      <div key={gym ? undefined : set.id} className={gym ? "gym-set-editor" : "set-row-wrapper"}>
        <div
          ref={gym ? gymRowRef : undefined}
          data-exercise-id={entry.exerciseId}
          data-set-id={set.id}
          data-testid={gym ? undefined : "set-row"}
          tabIndex={gym ? undefined : 0}
          aria-expanded={gym ? undefined : isActive}
          className={gym ? "gym-set-row" : `set-row ${set.done ? "done" : ""} ${isActive ? "row-active" : ""}${isLaidTopSet ? " laid-top-set" : ""}`}
          onClick={gym ? undefined : () => setActiveSetKey(isActive ? null : set.id)}
          onKeyDown={gym ? undefined : (event) => {
            if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              setActiveSetKey(isActive ? null : set.id);
            }
          }}
        >
          {!gym && (
            <button
              type="button"
              className={`set-kind ${set.kind || (set.warmup ? "warmup" : "normal")}`}
              title="Тип подхода (обычный, разминка, дропсет, мио-повторы)"
              aria-label={`Подход ${si + 1}: ${set.kind || (set.warmup ? "разминочный" : "рабочий")}. Нажми для переключения`}
              onClick={(event) => { event.stopPropagation(); changeSet(ei, si, cycleSetKind(set)); }}
            >
              {set.kind === "dropset" ? "D" : set.kind === "myorep" ? "M" : set.warmup ? "Р" : kindIndex + 1}
            </button>
          )}
          {(!gym || last) && <button
            type="button"
            className="set-previous"
            disabled={!fromLast}
            aria-label={last
              ? `Подставить прошлый результат: ${lastText}${deloadNow ? ` (в разгрузку — ${previousLabel(entry, fromLast)})` : ""}`
              : "Прошлого результата нет"}
            onClick={(event) => {
              event.stopPropagation();
              if (fromLast) changeSet(ei, si, PreviousSets.patch(fromLast, { timed, assistance }), true);
            }}
          >
            {gym ? `${deloadNow ? "Разгрузка" : "Прошлый"}: ${shownPrevText}` : wrapSafe(shownPrevText)}
          </button>}
          {gym && !timed && !set.warmup && (plannedRange !== "—" || rirPlaceholder !== "—" || last?.rir != null) && (
            <div className="gym-set-context">
              {last?.rir != null && <span>В прошлый раз: RIR {fmt(last.rir)}</span>}
              {(plannedRange !== "—" || rirPlaceholder !== "—") && <span>План: {[
                plannedRange !== "—" ? `${plannedRange} повт.` : "",
                rirPlaceholder !== "—" ? `RIR ${rirPlaceholder}` : "",
              ].filter(Boolean).join(" · ")}</span>}
            </div>
          )}
          {gym && startPrompt}
          {gym && missing && <p id={hintId} className="set-hint" role="alert">{SetCompleteness.message(missing, set)}</p>}
          {gym ? <GymSetFields key={set.id} done={set.done} timed={timed}
            weightStep={gymActions.weightStep ?? step} repsStep={timed ? gymActions.timeStep : gymActions.repStep}
            onShift={shiftField} onRecord={set.done ? validate : toggleSet}>{fields}</GymSetFields> : fields}
          {!gym && check}
        </div>
        {failedMark === set && !readOnly && (
          <div className="set-hint" role="alert">
            {set.done ? "Не удалось снять отметку." : "Подход не записан."} Проверь свободное место и повтори.
            <button type="button" className="button secondary" disabled={saving} onClick={(event) => {
              const row = event.currentTarget.closest(".gym-set-editor, .set-row-wrapper")?.querySelector<HTMLElement>(".gym-set-row, .set-row");
              if (row) toggleSet(row, false);
            }}>{set.done ? "Повторить снятие отметки" : "Повторить запись подхода"}</button>
            {persistence !== "failed" && <button type="button" className="text-button" onClick={onExport}>
              <Download size={15} /> Скачать черновик
            </button>}
          </div>
        )}
        {(() => {
          const prHit = prDetector.checkSet(entry, set);
          if (!prHit) return null;
          return (
            <div
              className="live-pr-badge"
              role="status"
              title={`Прежняя оценка 1ПМ: ${fmt(prHit.previousBest)} кг (+${fmt(prHit.deltaKg)} кг)`}
            >
              <Trophy size={12} aria-hidden="true" />
              <span>Рекорд · расчётный 1ПМ {fmt(prHit.e1rm)} кг (+{fmt(prHit.deltaKg)})</span>
            </div>
          );
        })()}
        {gym && (
          <GymQuickActions
            settings={gymActions}
            onChange={value => { setGymActions(value); writeGymActions(value); }}
            equipmentStep={step}
            loadLabel={noLoad ? undefined : loadLabel}
            timed={timed}
            repeatRir={repeatRir}
            rir={set.rir}
            onWeight={delta => bumpWeight(ei, si, delta)}
            onReps={delta => bumpReps(ei, si, delta)}
            onRir={rir => changeSet(ei, si, { rir }, true)}
          />
        )}
        {!gym && startPrompt}
        {liveV2 && set.done && target && (
          <div className="v2-set-context">
            {set.laidV2?.rest?.source === "measured" ? <span>Пауза: {LaidV2Log.restClass(set) === "unknown" ? "несопоставима" :
              `${LaidV2Log.measuredSeconds(set)} с`}</span> : (
              <label>Пауза <select aria-label={`Фактическая пауза: ${name}`}
                value={set.laidV2?.rest?.source === "manual" ? set.laidV2.rest.category : ""}
                onChange={(ev) => {
                  const category = ev.target.value;
                  const rest: NonNullable<SetEntry["laidV2"]>["rest"] = category === "short" || category === "normal" || category === "long" ? { source: "manual", category } : undefined;
                  changeSet(ei, si, { laidV2: { ...set.laidV2, rest } });
                }}><option value="">Не знаю</option><option value="short">Короче плана</option><option value="normal">Как в плане</option><option value="long">Дольше плана</option></select></label>
            )}
          </div>
        )}
        {!gym && missing && <p id={hintId} className="set-hint" role="alert">{SetCompleteness.message(missing, set)}</p>}
        {isActive ? quickControls : null}
      </div>
    );
    return { editor, check };
  };
  const gymCurrent = gymMode ? flow.current(gymSetId) : undefined;
  const gymSet = gymCurrent && renderSet(gymCurrent.entry, gymCurrent.exerciseIndex, gymCurrent.setIndex, true, gymCurrent.number - 1);
  const revealSet = ({ entry, set, exerciseIndex }: WorkoutSetPosition, field?: MissingField) => {
    if (gymMode) selectGymSet(set.id);
    else {
      const key = cardIdentityKey(entry, exerciseIndex);
      setCollapsedCards((cards) => ({ ...cards, [key]: false }));
      setActiveSetKey(set.id);
    }
    if (field) setNeeds({ setId: set.id, field });
    requestAnimationFrame(() => {
      const row = screenRef.current?.querySelector(`[data-set-id="${CSS.escape(set.id)}"]`);
      if (gymMode && !field) {
        row?.scrollIntoView({ block: "center", behavior: "instant" });
        dockRef.current?.querySelector<HTMLButtonElement>(".gym-set-check")?.focus({ preventScroll: true });
      } else {
        row?.querySelector<HTMLElement>(field ? `[data-set-field="${field}"]` : ".set-check")?.focus();
      }
    });
  };
  const finish = () => {
    for (const pos of flow.positions) {
      if (!pos.set.done) continue;
      const exercise = exerciseForEntry(pos.entry);
      const field = exercise && SetCompleteness.missing(exercise, pos.set);
      if (field) return revealSet(pos, field);
    }
    if (uncheckedEdits.length) setReviewWorkoutId(w.id);
    else onSave();
  };
  // Один вопрос, и только когда есть что терять: пустую тренировку закрываем сразу.
  const requestDiscard = () => {
    if (WorkoutDiscard.needsConfirmation(draft)) setShowCancelConfirm(true);
    else onDiscard();
  };
  const modeSwitch = (
    <button
      ref={gymToggleRef}
      type="button"
      className="button secondary gym-mode-toggle"
      onClick={() => {
        focusGymToggle.current = true;
        setPreferGym(!gymMode);
        try { localStorage.setItem(GYM_MODE_KEY, gymMode ? "list" : "gym"); }
        catch { /* Keep the in-session choice if storage is unavailable. */ }
      }}
    >
      {gymMode ? "Весь список" : "Режим «В зале»"}
    </button>
  );
  return (
    <div className={`workout-screen workout-athletic workout-steel${gymMode ? " is-gym-mode" : ""}`} ref={screenRef} inert={readOnly}>
      <WorkoutHeader
        barRef={barRef}
        pinRef={pinRef}
        nameBox={nameBox}
        hintPrefix={hintPrefix}
        entryPanelId={entryPanelId}
        draft={draft}
        workout={w}
        room={!!room}
        readOnly={readOnly}
        saving={saving}
        gymMode={gymMode}
        workoutId={workoutId}
        manualClock={manualClock}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        vibrationEnabled={vibrationEnabled}
        onToggleVibration={() => setVibrationEnabled((v) => !v)}
        onToggleRepeatRir={isLaidV2 ? undefined : () => {
          update({ ...draft, repeatRir: !draft.repeatRir });
          onToast?.(draft.repeatRir ? "Новые правки RIR — только для выбранного подхода" : "До конца тренировки RIR переносится в следующие одинаковые подходы");
        }}
        wakeLockSupported={wakeLock.supported && !wakeLock.saver}
        keepAwake={keepAwake}
        onToggleWakeLock={() =>
          setKeepAwake((v) => {
            const next = !v;
            writeWakeLock(next);
            return next;
          })
        }
        retroLabel={retroLabel}
        entryPanel={entryPanel}
        onToggleEntryPanel={() => setEntryPanel((open) => !open)}
        readiness={readiness}
        appliedReadiness={appliedReadiness}
        onSelectReadiness={(level) => {
          if (!workoutId) return;
          setReadinessChoice((cur) =>
            cur && cur.workoutId === workoutId && cur.level === level
              ? null
              : { workoutId, level },
          );
        }}
        onApplyReadiness={applyReadinessAdjustment}
        deloadLine={deloadLine}
        deloadPlan={deloadPlan}
        onApplyDeload={applyDeload}
        onOpenMuscles={() => setMuscleWorkoutId(w.id)}
        doneWorking={doneWorking}
        totalWorking={totalWorking}
        totalTonnage={summary.total}
        reducedMotion={reducedMotion}
        modeSwitch={modeSwitch}
        dateField={dateField}
        durationField={durationField}
        onChangeWorkout={setWorkout}
        onToggleClock={toggleSessionClock}
        onMinimize={onMinimize}
        onRequestDiscard={requestDiscard}
        onUndo={undoRemoval}
        onSave={finish}
        onSaveAsTemplate={onSaveAsTemplate ? () => void handleSaveAsTemplate() : undefined}
        savingTemplate={savingTemplate}
        notificationState={notificationState}
        onOpenRestNotifications={onOpenRestNotifications}
        onOpenTogether={onOpenTogether}
        onToast={onToast}
      />
      {notificationError && <p className="inline-error" role="alert">{notificationError}. Таймер на экране продолжает работать.</p>}
      {error ? (
        <p className="inline-error" role="alert" ref={errorRef}>
          {error}
          {import.meta.env.MODE === "device" && !readOnly && (
            <button type="button" className="button secondary" disabled={saving} onClick={finish}>
              Повторить сохранение
            </button>
          )}
        </p>
      ) : null}
      {persistence === "failed" ? (
        <div className="inline-error" role="alert">
          Черновик сейчас только в открытой форме: не удалось сохранить его на
          устройстве. Не закрывай журнал до завершения тренировки.
          <button className="text-button" onClick={onExport}>
            <Download size={15} />
            Скачать черновик
          </button>
        </div>
      ) : null}
      {undoError && <p className="form-error" role="alert">{undoError}</p>}
      <section className="workout-editor" aria-label={gymSet ? "Текущий подход" : undefined}>
      <fieldset
        key={readOnly ? "read-only" : "editable"}
        className="workout-main"
        disabled={saving || readOnly}
        aria-label="Поля тренировки"
        onClickCapture={() => {
          if (gymMode) lastGymMark.current = null;
        }}
        onKeyDown={(event) => {
          if (readOnly || event.nativeEvent.isComposing) return;
          if (gymMode && event.repeat && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            return;
          }
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement) || event.target.type !== "number") return;
          const container = gymMode ? event.target.closest(".gym-set-fields") : event.currentTarget;
          if (!container) return;
          event.preventDefault();
          const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="number"]:not(:disabled)'))
            .filter((input) => input.getClientRects().length > 0);
          const next = inputs[inputs.indexOf(event.target) + 1];
          next?.focus();
          next?.select();
        }}
      >
        {!gymMode && !draft.editing && w.exercises.length > 0 ? (() => {
          const completedCards = w.exercises
            .map((entry, idx) => ({ entry, key: cardIdentityKey(entry, idx) }))
            .filter(({ entry }) => entry.sets.length > 0 && entry.sets.every((s) => s.done));
          const allDoneCollapsed =
            completedCards.length > 0 && completedCards.every(({ key }) => !!collapsedCards[key]);
          return (
            <div className="workout-mode-row">
              {modeSwitch}
              {completedCards.length > 0 ? (
                <button
                  type="button"
                  className="button secondary workout-collapse-done-btn"
                  onClick={() =>
                    setCollapsedCards((prev) => {
                      const next = { ...prev };
                      for (const { key } of completedCards) {
                        next[key] = !allDoneCollapsed;
                      }
                      return next;
                    })
                  }
                >
                  {allDoneCollapsed ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronUp size={15} aria-hidden="true" />}
                  <span>
                    {allDoneCollapsed
                      ? `Развернуть выполненные (${completedCards.length})`
                      : `Свернуть выполненные (${completedCards.length})`}
                  </span>
                </button>
              ) : null}
            </div>
          );
        })() : null}
        {!draft.editing ? (
          <WorkoutPhaseBanner
            laidGuide={activeLaidGuide}
            inDeload={inDeload}
            periodicDeloadRir={periodicDeloadRir}
            deloadNow={deloadNow}
          />
        ) : null}
        {!draft.editing && !inDeload && detrainingPlan && detrainingAppliedFor !== w.id && detrainingDismissedFor !== w.id ? (
          <div className="intra-autoreg-bar status-fatigued detraining-banner" role="status">
            <span>
              Перерыв {detrainingPlan.gapDays} дн. — мягкий вход: {Math.round(detrainingPlan.weightMultiplier * 100)} % веса,{" "}
              {Math.round(detrainingPlan.volumeMultiplier * 100)} % объёма (RIR {detrainingPlan.rirFloor}+)
            </span>
            <div className="intra-autoreg-actions">
              <button
                type="button"
                className="button secondary intra-autoreg-apply"
                onClick={applyDetrainingAdjustment}
              >
                Применить
              </button>
              <button
                type="button"
                className="icon-button intra-autoreg-dismiss"
                aria-label="Скрыть мягкий вход"
                onClick={() => setDetrainingDismissedFor(w.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}
        {!w.exercises.length ? (
          <p className="workout-empty-clean">
            Добавь первое упражнение
          </p>
        ) : null}
        {gymMode ? (
          <WorkoutGym
            flow={flow}
            current={gymCurrent}
            renderOrder={renderOrder}
            onSelect={selectGymSet}
            editor={<>{gymSet?.editor}{gymCurrent && <LiveSeriesGoal rows={liveGoals} sets={[gymCurrent.set]} />}</>}
            guidance={({ entry, exerciseIndex }) => {
              const exDef = exerciseForEntry(entry);
              const isLaidTopLift = !!activeLaidPlan && entry.exerciseId === activeLaidPlan.liftExerciseId;
              const gymGuidance =
                activeLaidPlan && activeLaidPeriodization
                  ? LaidDupPlan.exerciseGuidance(
                      activeLaidPeriodization.day,
                      entry.exerciseId,
                      activeLaidPlan,
                      activeLaidPeriodization.substitutions,
                      { deload: inDeload },
                    )
                  : null;
              const gymBefore =
                ExecutionIdentity.split(entry).length === 1
                  ? previous.get(ExecutionIdentity.key(entry))
                  : undefined;
              const gymAuxProg =
                activeLaidPlan && !inDeload && !isLaidTopLift && gymBefore?.working?.length
                  ? LaidDupPlan.auxProgressionHint(entry, gymBefore.working)
                  : null;
              const gymTopWeight =
                isLaidTopLift && exDef?.recording.loadMode === "total_external"
                  ? (entry.sets.find((s) => !s.warmup && s.weight > 0)?.weight ?? null)
                  : null;
              const gymWorkSets = entry.sets.filter((s) => !s.warmup);
              const gymTargetReps =
                isLaidTopLift && activeLaidPlan
                  ? `1×${activeLaidPlan.heavy.reps} + ${activeLaidPlan.work.sets}×${activeLaidPlan.work.reps}`
                  : entry.repMin !== undefined && entry.repMax !== undefined
                    ? `${gymWorkSets.length} × ${entry.repMin === entry.repMax ? entry.repMin : `${entry.repMin}–${entry.repMax}`}`
                    : null;
              const gymPrevFirst = gymBefore?.working?.[0];
              const gymWeightHint: { label: string; source: "plan" | "history" | "deload" | "none" } | null =
                isLaidTopLift && activeLaidPlan && activeLaidPlan.prescriptionMode === "percent_1rm"
                  ? {
                      label: `План: ${LaidDupPlan.kg(activeLaidPlan.heavy.weightKg)} / ${LaidDupPlan.kg(activeLaidPlan.work.weightKg)} кг`,
                      source: inDeload ? "deload" : "plan",
                    }
                  : exDef?.recording.loadMode === "bodyweight" || exDef?.recording.type === "duration"
                    ? null
                    : gymPrevFirst && gymPrevFirst.weight > 0
                      ? {
                          label: inDeload
                            ? `Разгрузка: ${LaidDupPlan.kg(Math.round(gymPrevFirst.weight * 0.65 * 2) / 2)} кг`
                            : `Прошлый: ${LaidDupPlan.kg(gymPrevFirst.weight)} кг`,
                          source: inDeload ? "deload" : "history",
                        }
                      : { label: "Вес: подбери по RIR", source: "none" };
              const gymWarmups = !entry.sets.some((s) => s.warmup)
                ? isLaidTopLift && !inDeload
                  ? new WarmupPlanner(entry).createForTopSet(GymInventoryStore.read().barWeightKg)
                  : new WarmupPlanner(entry).create()
                : [];
              const gymCue = exDef ? BiomechanicsProfileStore.techniqueCue(exDef, biomechanicsProfile) : null;
              const gymPinnedNote = (() => {
                void notesRevision;
                return ExerciseNotesStore.get(entry.exerciseId, accountId, entry.machineInstanceId);
              })();
              const gymNoteKey = cardIdentityKey(entry, exerciseIndex);
              const isEditingGymNote = !!editingNote && noteEntry === entry;
              const gymDdpLine = exDef ? renderDdpGoalLine(entry, exDef, gymBefore, isLaidTopLift) : null;
              const gymAutoregBar = exDef ? renderIntraAutoregBar(entry, exerciseIndex, exDef, gymBefore, isLaidTopLift) : null;
              return (
                <div className="gym-guidance-stack">
                  <div className="gym-utility-row">
                    <button
                      type="button"
                      className="gym-utility-btn"
                      onClick={() => setHistoryTarget({ ei: exerciseIndex, entry })}
                    >
                      <History size={14} aria-hidden="true" />
                      <span>История</span>
                    </button>
                    <button
                      type="button"
                      className={`gym-utility-btn${gymPinnedNote ? " is-active" : ""}`}
                      onClick={() =>
                        setEditingNote(
                          isEditingGymNote
                            ? null
                            : {
                                setId: gymNoteKey,
                                exerciseId: entry.exerciseId,
                                machineInstanceId: entry.machineInstanceId,
                                value: gymPinnedNote,
                              },
                        )
                      }
                    >
                      <StickyNote size={14} aria-hidden="true" />
                      <span>{gymPinnedNote ? "Изменить заметку" : "Заметка"}</span>
                    </button>
                  </div>
                  {isEditingGymNote ? (
                    <div className="pinned-note-editor">
                      <input
                        type="text"
                        maxLength={300}
                        placeholder="Сиденье, высота блока, хват…"
                        aria-label={`Закреплённая заметка: ${entryName(entry)}`}
                        value={editingNote.value}
                        onChange={(ev) =>
                          setEditingNote({ ...editingNote, value: ev.target.value })
                        }
                        onKeyDown={(ev) => {
                          if (ev.key === "Enter") {
                            ev.preventDefault();
                            savePinnedNote();
                          } else if (ev.key === "Escape") {
                            ev.preventDefault();
                            setEditingNote(null);
                          }
                        }}
                      />
                      <div className="pinned-note-editor-actions">
                        <button type="button" className="button primary" onClick={savePinnedNote}>
                          Сохранить
                        </button>
                        <button type="button" className="button secondary" onClick={() => setEditingNote(null)}>
                          Отмена
                        </button>
                      </div>
                    </div>
                  ) : gymPinnedNote ? (
                    <button
                      type="button"
                      className="exercise-pinned-note"
                      onClick={() =>
                        setEditingNote({
                          setId: gymNoteKey,
                          exerciseId: entry.exerciseId,
                          machineInstanceId: entry.machineInstanceId,
                          value: gymPinnedNote,
                        })
                      }
                    >
                      <Pin size={13} aria-hidden="true" />
                      <span>{gymPinnedNote}</span>
                    </button>
                  ) : null}
                  {gymCue ? <p className="lever-cue">{gymCue}</p> : null}
                  {!readOnly && exDef?.recording.laterality === "unilateral" ? (
                    <div className="unilateral-sides-row">
                      <span className="unilateral-sides-label">Стороны</span>
                      <Select
                        aria-label="Выполненные стороны"
                        value={entry.performedSides ?? "both"}
                        options={UNILATERAL_SIDE_OPTIONS}
                        onChange={(val) =>
                          patchExercise(exerciseIndex, {
                            performedSides: val as WorkoutExercise["performedSides"],
                          })
                        }
                      />
                    </div>
                  ) : null}
                  {gymDdpLine}
                  {gymAutoregBar}
                  {gymGuidance ? (() => {
                    const v3DropPct = activeLaidPlan?.v3LoadDropPct;
                    const topSet = gymWorkSets[0];
                    const backoffSets = gymWorkSets.slice(1).filter((s) => !s.done);
                    const v3BackoffKg =
                      isLaidTopLift &&
                      activeLaidPlan?.version === "v3" &&
                      !inDeload &&
                      v3DropPct &&
                      topSet &&
                      topSet.weight > 0 &&
                      backoffSets.length > 0
                        ? roundPlate(topSet.weight * (1 - v3DropPct / 100), 2.5)
                        : null;
                    const showV3Backoff =
                      v3BackoffKg !== null && backoffSets.some((s) => s.weight !== v3BackoffKg);
                    return (
                      <LaidExerciseGuidanceBar
                        guidance={gymGuidance}
                        hasProgressionNote={!!entry.progressionNote}
                        targetSetsReps={gymTargetReps}
                        weightHint={gymWeightHint}
                        auxProgression={gymAuxProg}
                        topSetPlateWeightKg={gymTopWeight}
                        v3BackoffHint={
                          showV3Backoff && v3DropPct && topSet && v3BackoffKg !== null
                            ? { pct: v3DropPct, weightKg: v3BackoffKg, topKg: topSet.weight }
                            : null
                        }
                        onApplyV3Backoff={(nextKg) => {
                          let seenFirstWorking = false;
                          patchExercise(exerciseIndex, {
                            sets: entry.sets.map((s) => {
                              if (s.warmup) return s;
                              if (!seenFirstWorking) {
                                seenFirstWorking = true;
                                return s;
                              }
                              return s.done ? s : { ...s, weight: nextKg };
                            }),
                          });
                        }}
                        onApplyAuxWeight={(nextKg) => {
                          const targetMin = entry.repMin ?? entry.sets.find((s) => !s.warmup)?.reps ?? 10;
                          patchExercise(exerciseIndex, {
                            sets: entry.sets.map((s) =>
                              s.warmup || s.done ? s : { ...s, weight: nextKg, reps: targetMin },
                            ),
                          });
                        }}
                      />
                    );
                  })() : null}
                  {entry.progressionNote && !entry.progressionNote.includes("правило программы") ? (
                    <div className={`progression-banner${LaidDupPlan.hasPlanWeight(entry) ? " laid-plan-banner" : ""}`}>
                      <TrendingUp size={15} className="text-accent" aria-hidden="true" />
                      <span>{entry.progressionNote}</span>
                    </div>
                  ) : null}
                  {gymWarmups.length > 0 ? (
                    <button
                      type="button"
                      className="button secondary gym-smart-warmup-btn"
                      onClick={() => {
                        patchExercise(exerciseIndex, { sets: [...gymWarmups, ...entry.sets] });
                        selectGymSet(gymWarmups[0].id);
                      }}
                    >
                      <Flame size={15} aria-hidden="true" />
                      <span>
                        {isLaidTopLift && !inDeload
                          ? `Лесенка разминки под топ-сет (${gymWarmups.length} подх.)`
                          : `Добавить разминку (${gymWarmups.length} подх.)`}
                      </span>
                    </button>
                  ) : null}
                </div>
              );
            }}
            onAddSet={addSet}
            onRemoveSet={removeGymSet}
            onRemoveExercise={removeGymExercise}
            onAddExercise={onPick}
            onCycleSetKind={({ exerciseIndex, setIndex, set }) =>
              changeSet(exerciseIndex, setIndex, cycleSetKind(set))
            }
          />
        ) : w.exercises.map((we, ei) => {
          const exercise = exerciseForEntry(we)!;
          const spec = exercise.recording;
          const timed = spec.type === "duration";
          const assistance = spec.loadMode === "assisted_bodyweight";
          const noLoad = spec.loadMode === "bodyweight";
          const before = ExecutionIdentity.split(we).length===1 ? previous.get(ExecutionIdentity.key(we)) : undefined;
          const heading =
            spec.loadMode === "per_implement"
              ? "кг / гант."
              : assistance
                ? "Помощь"
                : spec.loadMode === "added_bodyweight"
                  ? "Доп. кг"
                  : recordsLoadedPlates(exercise.id)
                    ? "Блины"
                    : spec.loadMode === "machine_stack"
                      ? "Стек"
                      : noLoad
                        ? "Вес"
                        : "кг";
          // Only unusual recording rules need words; plain barbell kg do not.
          const hint = exercise.source
            ? `${timed ? "Длительность в секундах. " : ""}Непроверенная запись базы: тоннаж, 1ПМ и покрытие мышц не считаются.`
            : exercise.catalogRevision === 1
              ? "Старая запись: правило веса неизвестно. Вес сохранится как введён; тоннаж и 1ПМ не считаются."
              : [
                  spec.loadMode === "per_implement" ? "Вес одной гантели." : "",
                  spec.implementCount === 2 ? "В работе две гантели / два блока." : "",
                  spec.repsMode === "per_side" ? "Повторы на сторону." : "",
                ]
                  .join(" ")
                  .trim();
          const plannedRange =
            we.repMin !== undefined && we.repMax !== undefined
              ? we.repMin === we.repMax
                ? String(we.repMin)
                : `${we.repMin}–${we.repMax}`
              : null;
          const label = MuscleParticipation.primaryLabel(exercise);
          const headBadges = label ? [{ text: label, kind: "head-explicit" }] : [];
          const allSetsDone = we.sets.length > 0 && we.sets.every((s) => s.done);
          const completedSets = we.sets.filter((set) => set.done).length;
          const quickSetIndex = we.sets.findIndex((set) => activeSetKey === set.id);
          const quickSet = we.sets[quickSetIndex];

          const isBarbell = !timed && !noLoad && detectExerciseEquipment(exercise) === "barbell";
          const repDeltas = timed ? [-15, -5, 5, 15] : [-2, -1, 1, 2];
          const quickControls = (
            <div className={`set-quick-controls-dock ${timed ? "is-timed" : ""}`}>
              <div className="quick-controls-heading">
                <span>
                  Быстрая правка · подход
                  {quickSet ? ` ${quickSetIndex + 1}` : ": выбери строку"}
                </span>
              </div>
              <div className="set-quick-steppers-bar" onClick={(e) => e.stopPropagation()}>
                {!noLoad && (
                  <div className="stepper-weights-group">
                    <span className="steppers-label">Вес:</span>
                    {[-5, -2.5, -1.25, 1.25, 2.5, 5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        className="stepper-btn"
                        disabled={!quickSet}
                        onClick={() => {
                          if (quickSet) bumpWeight(ei, quickSetIndex, delta);
                        }}
                      >
                        {delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`}
                      </button>
                    ))}
                  </div>
                )}
                <div className="stepper-reps-group">
                  <span className="steppers-label">{timed ? "Сек:" : "Повт:"}</span>
                  {repDeltas.map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      className="stepper-btn"
                      disabled={!quickSet}
                      aria-label={
                        timed
                          ? `${delta < 0 ? "Уменьшить" : "Увеличить"} время на ${Math.abs(delta)} с`
                          : `${delta < 0 ? "Уменьшить" : "Увеличить"} повторы на ${Math.abs(delta)}`
                      }
                      onClick={() => {
                        if (quickSet) bumpReps(ei, quickSetIndex, delta);
                      }}
                    >
                      {delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`}
                    </button>
                  ))}
                </div>
                {!timed && (
                  <div className="rir-quick-group">
                    <span className="steppers-label">{repeatRir ? "RIR с повтором:" : "RIR:"}</span>
                    {[0, 1, 2, 3, 4].map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`rir-quick-btn ${quickSet?.rir === r ? "active" : ""}`}
                        aria-pressed={quickSet?.rir === r}
                        disabled={!quickSet}
                        onClick={() => {
                          if (quickSet) changeSet(ei, quickSetIndex, { rir: quickSet.rir === r ? null : r }, true);
                        }}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );

          const isLaidTopLift = !!activeLaidPlan && we.exerciseId === activeLaidPlan.liftExerciseId;
          const canWarmup =
            !we.sets.some((s) => s.warmup) &&
            (isLaidTopLift && !inDeload
              ? new WarmupPlanner(we).createForTopSet(GymInventoryStore.read().barWeightKg).length > 0
              : new WarmupPlanner(we).create().length > 0);
          const topSetPlateWeightKg =
            isLaidTopLift && spec.loadMode === "total_external"
              ? (we.sets.find((s) => !s.warmup && s.weight > 0)?.weight ?? null)
              : null;
          const cardGuidance =
            activeLaidPlan && activeLaidPeriodization
              ? LaidDupPlan.exerciseGuidance(
                  activeLaidPeriodization.day,
                  we.exerciseId,
                  activeLaidPlan,
                  activeLaidPeriodization.substitutions,
                  { deload: inDeload },
                )
              : null;
          const auxProgression =
            activeLaidPlan &&
            !inDeload &&
            we.exerciseId !== activeLaidPlan.liftExerciseId &&
            before?.working?.length
              ? LaidDupPlan.auxProgressionHint(we, before.working)
              : null;
          const cardKey = cardIdentityKey(we, ei);
          const isCollapsed = !!collapsedCards[cardKey];
          const isEditingThisNote = !!editingNote && noteEntry === we;
          const pinnedNote = (() => {
            void notesRevision;
            return ExerciseNotesStore.get(we.exerciseId, accountId, we.machineInstanceId);
          })();
          const block = exerciseBlock(w.exercises, ei);
          let working = 0;
          return (
            <Fragment key={cardKey}>
              <article
                className={`exercise-card ${allSetsDone ? "exercise-completed" : ""} ${we.supersetId ? "in-superset" : ""} ${isCollapsed ? "is-collapsed" : ""}`}
              >
              {we.supersetId && (
                <div className="superset-card-badge">
                  <Zap size={12} className="text-accent" />
                  <span>СУПЕРСЕТ</span>
                </div>
              )}

              <div className="exercise-card-head">
               {renderOrder(ei)}
               <div className="exercise-head-left" data-exercise-hold="">
                  <div className="title-with-badges">
                    <h3>{entryName(we)}</h3>
                    {headBadges.map((b) => (
                      <span key={b.text} className={`head-indicator-badge ${b.kind}`}>
                        {b.text}
                      </span>
                    ))}
                  </div>
                 <div className="exercise-header-meta">
                   <p>
                     {(exercise.primary.length ? exercise.primary : (exercise.custom?.declaredZones ?? []))
                       .map((id) => MUSCLES.find((m) => m.id === id)?.short)
                       .filter(Boolean)
                       .join(" · ")}
                     {!timed && plannedRange
                       ? ` · ${we.sets.filter((s) => !s.warmup).length} × ${plannedRange} по плану`
                       : null}
                   </p>
                   <span className={`exercise-set-status ${allSetsDone ? "complete" : ""}`}>
                     {allSetsDone ? <CheckCircle2 size={13} aria-hidden="true" /> : null}
                     {completedSets} / {we.sets.length} {setsWord(we.sets.length)}
                   </span>
                 </div>
                </div>
                <div className="exercise-card-actions">
                  {w.exercises.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={block.first === 0}
                        aria-label={`Выше: ${entryName(we)}`}
                        title={we.supersetId ? "Переместить суперсет выше" : "Переместить упражнение выше"}
                        onClick={() => moveExercise(ei, block.first - 1)}
                      >
                        <ArrowUp size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={block.last === w.exercises.length - 1}
                        aria-label={`Ниже: ${entryName(we)}`}
                        title={we.supersetId ? "Переместить суперсет ниже" : "Переместить упражнение ниже"}
                        onClick={() => moveExercise(ei, block.last + 1)}
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`История: ${entryName(we)}`}
                    title="Быстрая история упражнения"
                    onClick={() => setHistoryTarget({ ei, entry: we })}
                  >
                    <History size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${pinnedNote || isEditingThisNote ? " active" : ""}`}
                    aria-label={`Заметка к упражнению: ${entryName(we)}`}
                    aria-expanded={isEditingThisNote}
                    title={pinnedNote ? "Изменить заметку к упражнению" : "Закрепить заметку (сиденье, хват…)"}
                    onClick={() =>
                      setEditingNote(
                        isEditingThisNote
                          ? null
                          : {
                              setId: cardKey,
                              exerciseId: we.exerciseId,
                              machineInstanceId: we.machineInstanceId,
                              value: pinnedNote,
                            },
                      )
                    }
                  >
                    <StickyNote size={16} aria-hidden="true" />
                  </button>
                  {isBarbell && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Блины: ${entryName(we)}`}
                      title="Калькулятор блинов"
                      onClick={() => {
                        setPlateCalcTarget({ weight: PlateApplication.openWeight(we.sets), ei });
                      }}
                    >
                      <Dumbbell size={16} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Заменить ${entryName(we)}`}
                    title="Заменить упражнение"
                    onClick={() => setSwapTarget({ ei, exercise })}
                  >
                    <ArrowLeftRight size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${we.supersetId ? " active" : ""}`}
                    aria-label={we.supersetId ? `Убрать ${entryName(we)} из суперсета` : `Суперсет: ${entryName(we)}`}
                    aria-pressed={!!we.supersetId}
                    title={we.supersetId ? "Убрать из суперсета" : "Суперсет"}
                    onClick={() => {
                      if (we.supersetId) {
                        patchExercise(ei, { supersetId: undefined });
                      } else {
                        const prevSS = w.exercises[ei - 1]?.supersetId;
                        let serial = ei + 1;
                        while (w.exercises.some((item) => item.supersetId === `ss-${serial}`)) serial++;
                        const targetSS = prevSS || `ss-${serial}`;
                        const pairPrev = !prevSS && ei > 0;
                        setWorkout({
                          ...w,
                          exercises: w.exercises.map((item, idx) =>
                            idx === ei || (pairPrev && idx === ei - 1)
                              ? { ...item, supersetId: targetSS }
                              : item,
                          ),
                        });
                      }
                    }}
                  >
                    <Zap size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`icon-button${isCollapsed ? " active" : ""}`}
                    aria-label={isCollapsed ? `Развернуть: ${entryName(we)}` : `Свернуть: ${entryName(we)}`}
                    aria-expanded={!isCollapsed}
                    title={isCollapsed ? "Развернуть подходы" : "Свернуть карточку"}
                    onClick={() => toggleCardCollapse(cardKey)}
                  >
                    {isCollapsed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className="icon-button exercise-delete-btn"
                    aria-label={`Убрать ${entryName(we)}`}
                    title="Убрать упражнение"
                    onClick={() =>
                      update(WorkoutUndo.exercise(draft, ei))
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {isEditingThisNote ? (
                <div className="pinned-note-editor">
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="Настройки тренажёра, хват, пауза…"
                    aria-label={`Закреплённая заметка: ${entryName(we)}`}
                    value={editingNote.value}
                    onChange={(ev) =>
                      setEditingNote({ ...editingNote, value: ev.target.value })
                    }
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") {
                        ev.preventDefault();
                        savePinnedNote();
                      } else if (ev.key === "Escape") {
                        ev.preventDefault();
                        setEditingNote(null);
                      }
                    }}
                  />
                  <div className="pinned-note-editor-actions">
                    <button type="button" className="button primary" onClick={savePinnedNote}>
                      Сохранить
                    </button>
                    <button type="button" className="button secondary" onClick={() => setEditingNote(null)}>
                      Отмена
                    </button>
                  </div>
                </div>
              ) : pinnedNote ? (
                <button
                  type="button"
                  className="exercise-pinned-note"
                  onClick={() =>
                    setEditingNote({
                      setId: cardKey,
                      exerciseId: we.exerciseId,
                      machineInstanceId: we.machineInstanceId,
                      value: pinnedNote,
                    })
                  }
                >
                  <Pin size={13} aria-hidden="true" />
                  <span>{pinnedNote}</span>
                </button>
              ) : null}

              <LiveSeriesGoal rows={liveGoals} sets={we.sets} />
              {isCollapsed ? (
                <button
                  type="button"
                  className="exercise-collapsed-summary"
                  onClick={() => toggleCardCollapse(cardKey)}
                >
                  <span>{ExerciseCardSummary.format(we, settings.timeZone)}</span>
                  <span className="exercise-collapsed-expand">Развернуть</span>
                </button>
              ) : (
                <>
              {hint ? (
                <p
                  className={`recording-hint ${exercise.catalogRevision === 1 ? "legacy-hint" : ""}`}
                >
                  <Info size={14} aria-hidden="true" />
                  {hint}
                </p>
              ) : null}
              {!readOnly && spec.laterality === "unilateral" ? (
                <div className="unilateral-sides-row">
                  <span className="unilateral-sides-label">Стороны</span>
                  <Select
                    aria-label="Выполненные стороны"
                    value={we.performedSides ?? "both"}
                    options={UNILATERAL_SIDE_OPTIONS}
                    onChange={(val) =>
                      patchExercise(ei, {
                        performedSides: val as WorkoutExercise["performedSides"],
                      })
                    }
                  />
                </div>
              ) : null}

              {(() => {
                const cue = BiomechanicsProfileStore.techniqueCue(exercise, biomechanicsProfile);
                return cue ? <p className="lever-cue">{cue}</p> : null;
              })()}

              {(() => {
                const painLogs = JointPainStore.read(undefined, Date.now(), accountId);
                if (!painLogs.length) return null;
                const jg = new JointGuardEngine();
                const longLevers = biomechanicsProfile.longLevers;
                const nowMs = Date.now();
                const safety = jg.evaluateExerciseSafety(we.exerciseId, painLogs, longLevers, nowMs);
                if (safety.action === "allow") return null;
                const sourceWeight =
                  we.sets.find((s) => !s.warmup && s.weight > 0)?.weight ??
                  before?.working?.[0]?.weight ??
                  0;
                const swaps =
                  safety.action === "swap_recommended" || safety.action === "block_swap_required"
                    ? jg.recommendSwap(
                        we.exerciseId,
                        sourceWeight,
                        painLogs,
                        longLevers,
                        nowMs,
                        STANDARD_GYM_INVENTORY_ADAPTER,
                        2,
                      )
                    : [];
                const warmup = safety.optionalWarmupProtocol
                  ? OPTIONAL_WARMUP_PROTOCOLS[safety.optionalWarmupProtocol]
                  : null;
                return (
                  <div className={`wv-jg-banner is-${safety.action}`} role="status">
                    <div className="wv-jg-top">
                      <ShieldAlert size={15} aria-hidden="true" />
                      <strong>
                        {safety.action === "block_swap_required"
                          ? "Защита суставов: нужна безопасная замена"
                          : safety.action === "swap_recommended"
                            ? "Защита суставов: лучше заменить движение"
                            : `Защита суставов: ×${Math.round(safety.loadMultiplier * 100)}% веса · темп ${safety.tempoPrescription ?? "3-1-1-0"} · RIR ${safety.targetRirFloor ?? 2}+`}
                      </strong>
                    </div>
                    {warmup ? (
                      <span className="wv-jg-warmup">
                        Разминка: {warmup.title} ({warmup.prescription})
                      </span>
                    ) : null}
                    {!readOnly && swaps.length > 0 ? (
                      <div className="wv-jg-swaps">
                        {swaps.map((sw) => {
                          const targetEx = exerciseById(sw.targetExerciseId);
                          if (!targetEx) return null;
                          return (
                            <button
                              key={sw.targetExerciseId}
                              type="button"
                              className="wv-jg-swap-btn"
                              onClick={() => {
                                const oldEx = exerciseForEntry(we);
                                const oldSpec = oldEx?.recording;
                                const swapped = ExerciseSwap.sets(
                                  we.sets,
                                  oldSpec?.loadMode,
                                  oldSpec?.type,
                                  targetEx,
                                  [],
                                  oldEx,
                                );
                                const targetMode = targetEx.recording.loadMode;
                                const nextSets = swapped.sets.map((s) => {
                                  if (s.done || s.warmup) return s;
                                  if (targetMode === "bodyweight") return { ...s, weight: 0 };
                                  if (targetMode === "assisted_bodyweight") {
                                    return {
                                      ...s,
                                      weight: 0,
                                      assistanceKg: oldSpec?.loadMode === "assisted_bodyweight" && sw.estimatedWorkingWeightKg > 0
                                        ? sw.estimatedWorkingWeightKg
                                        : (s.assistanceKg ?? 0),
                                    };
                                  }
                                  return sw.estimatedWorkingWeightKg > 0
                                    ? { ...s, weight: sw.estimatedWorkingWeightKg }
                                    : s;
                                });
                                const renamed = ExerciseSwap.rename(we, targetEx);
                                setWorkout({
                                  ...w,
                                  exercises: w.exercises.map((item, idx) =>
                                    idx === ei
                                      ? { ...ExerciseSwap.entry(renamed, swapped.carried), sets: nextSets }
                                      : item,
                                  ),
                                });
                              }}
                            >
                              Заменить → {targetEx.name}
                              {sw.estimatedWorkingWeightKg > 0 ? ` (${fmt(sw.estimatedWorkingWeightKg)} кг)` : ""}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })()}

              {renderDdpGoalLine(we, exercise, before, isLaidTopLift)}
              {renderIntraAutoregBar(we, ei, exercise, before, isLaidTopLift)}

              {cardGuidance ? (() => {
                const v3DropPct = activeLaidPlan?.v3LoadDropPct;
                const workSets = we.sets.filter((s) => !s.warmup);
                const topSet = workSets[0];
                const backoffSets = workSets.slice(1).filter((s) => !s.done);
                const v3BackoffKg =
                  isLaidTopLift &&
                  activeLaidPlan?.version === "v3" &&
                  !inDeload &&
                  v3DropPct &&
                  topSet &&
                  topSet.weight > 0 &&
                  backoffSets.length > 0
                    ? roundPlate(topSet.weight * (1 - v3DropPct / 100), 2.5)
                    : null;
                const showV3Backoff =
                  v3BackoffKg !== null && backoffSets.some((s) => s.weight !== v3BackoffKg);
                return (
                  <LaidExerciseGuidanceBar
                    guidance={cardGuidance}
                    hasProgressionNote={!!we.progressionNote}
                    targetSetsReps={
                      isLaidTopLift && activeLaidPlan
                        ? `1×${activeLaidPlan.heavy.reps} + ${activeLaidPlan.work.sets}×${activeLaidPlan.work.reps}`
                        : !timed && plannedRange
                          ? `${we.sets.filter((s) => !s.warmup).length} × ${plannedRange}`
                          : null
                    }
                    weightHint={
                      isLaidTopLift && activeLaidPlan && activeLaidPlan.prescriptionMode === "percent_1rm"
                        ? {
                            label: `План: ${LaidDupPlan.kg(activeLaidPlan.heavy.weightKg)} / ${LaidDupPlan.kg(activeLaidPlan.work.weightKg)} кг`,
                            source: inDeload ? "deload" : "plan",
                          }
                        : noLoad || timed
                          ? null
                          : before?.working?.[0] && before.working[0].weight > 0
                            ? {
                                label: inDeload
                                  ? `Разгрузка: ${LaidDupPlan.kg(Math.round(before.working[0].weight * 0.65 * 2) / 2)} кг`
                                  : `Прошлый: ${LaidDupPlan.kg(before.working[0].weight)} кг`,
                                source: inDeload ? "deload" : "history",
                              }
                            : { label: "Вес: подбери по RIR", source: "none" }
                    }
                    auxProgression={auxProgression}
                    topSetPlateWeightKg={topSetPlateWeightKg}
                    v3BackoffHint={
                      showV3Backoff && v3DropPct && topSet && v3BackoffKg !== null
                        ? { pct: v3DropPct, weightKg: v3BackoffKg, topKg: topSet.weight }
                        : null
                    }
                    onApplyV3Backoff={(nextKg) => {
                      let seenFirstWorking = false;
                      patchExercise(ei, {
                        sets: we.sets.map((s) => {
                          if (s.warmup) return s;
                          if (!seenFirstWorking) {
                            seenFirstWorking = true;
                            return s;
                          }
                          return s.done ? s : { ...s, weight: nextKg };
                        }),
                      });
                    }}
                    onApplyAuxWeight={(nextKg) => {
                      const targetMin = we.repMin ?? we.sets.find((s) => !s.warmup)?.reps ?? 10;
                      patchExercise(ei, {
                        sets: we.sets.map((s) =>
                          s.warmup || s.done ? s : { ...s, weight: nextKg, reps: targetMin },
                        ),
                      });
                    }}
                  />
                );
              })() : null}

              {we.progressionNote && !we.progressionNote.includes("правило программы") ? (
                <div className={`progression-banner${LaidDupPlan.hasPlanWeight(we) ? " laid-plan-banner" : ""}`}>
                  <TrendingUp size={15} className="text-accent" aria-hidden="true" />
                  <span>{we.progressionNote}</span>
                </div>
              ) : null}
              {!LaidDupPlan.hasPlanWeight(we) && before?.working && before.working.length > 0 && (
                <div className="exercise-autofill-bar">
                  <button
                    type="button"
                    className="autofill-pill-btn repeat"
                    title={
                      deloadNow
                        ? `Заполнить рабочие подходы повторениями с прошлой тренировки. Вес разгрузочный: прошлый ${previousLabel(we, before.working[0])} → ${previousLabel(we, deloaded(we, before.working[0], 0))}`
                        : "Заполнить рабочие подходы весами и повторениями с прошлой тренировки"
                    }
                    onClick={() => {
                      const newSets = we.sets.map((s) => {
                        if (s.warmup || s.done) return s;
                        const setIndex = ExecutionIdentity.setIndex(we, s);
                        const prevW = deloaded(we, PreviousSets.pick(before.working, setIndex), setIndex);
                        return prevW ? { ...s, ...PreviousSets.patch(prevW, { timed, assistance }) } : s;
                      });
                      patchExercise(ei, { sets: newSets });
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>Повторить прошлые: {previousLabel(we, deloaded(we, before.working[0], 0))}{deloadNow ? " · разгрузка" : ""}</span>
                  </button>

                  {!noLoad && !assistance && !timed && !deloadNow && (
                    <button
                      type="button"
                      className="autofill-pill-btn progress"
                      title="Добавить +2.5 кг к рабочим подходам с прошлой тренировки (прогрессивная перегрузка)"
                      onClick={() => {
                        const newSets = we.sets.map((s) => {
                          if (s.warmup || s.done) return s;
                          const idx = ExecutionIdentity.setIndex(we, s);
                          const prevW = before.working[idx] || before.working[before.working.length - 1];
                          if (!prevW) return s;
                          return {
                            ...s,
                            weight: WorkoutInput.shiftLoad(prevW.weight, 2.5),
                            reps: prevW.reps,
                          };
                        });
                        patchExercise(ei, { sets: newSets });
                      }}
                    >
                      <TrendingUp size={13} />
                      <span>+2.5 кг</span>
                    </button>
                  )}
                </div>
              )}
              <div className="sets-table set-table">
                <div className="sets-header">
                  <span>#</span>
                  <span>Прошлый</span>
                  <span>{heading}</span>
                  <span>
                    {timed
                      ? "Сек"
                      : spec.repsMode === "per_side"
                        ? "Повт / ст."
                        : "Повт"}
                  </span>
                  {timed ? (
                    <span>Км</span>
                  ) : (
                    <button
                      className="rir-help"
                      aria-expanded={rirHelp}
                      aria-label="RIR: что это"
                      onClick={() => setRirHelp((v) => !v)}
                    >
                      RIR
                    </button>
                  )}
                  <span className="set-check-heading">Готово</span>
                </div>
                {rirHelp && !timed && (
                  <div className="rir-inline-note" onClick={(e) => e.stopPropagation()}>
                    <span>RIR — запас повторений до отказа (0 = отказ, 1–2 = тяжело, 3+ = с запасом).</span>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setRirHelp(false)}
                      aria-label="Закрыть подсказку RIR"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}
                {we.sets.map((s, si) => renderSet(we, ei, si, false, s.warmup ? 0 : working++, quickControls).editor)}
              </div>
              <div className="set-actions">
                <button
                  className="add-set"
                  disabled={we.sets.length >= 30}
                  onClick={() => addSet(ei, false)}
                >
                  <Plus size={16} />
                  Подход
                </button>
                {canWarmup ? (
                  <button
                    type="button"
                    className="add-set warmup-add"
                    aria-label={isLaidTopLift && !inDeload ? "Добавить лесенку разминки под топ-сет" : "Добавить 3 разминочных"}
                    title={
                      isLaidTopLift && !inDeload
                        ? "Прогрессивная разминка под тяжёлый топ-сет (гриф → 50 % → 70 % → 82 % → 90 %)"
                        : "Три разминочных подхода: 40 / 60 / 80% рабочего веса — проверь и поправь"
                    }
                    onClick={() =>
                      patchExercise(ei, {
                        sets: [
                          ...(isLaidTopLift && !inDeload
                            ? new WarmupPlanner(we).createForTopSet(GymInventoryStore.read().barWeightKg)
                            : new WarmupPlanner(we).create()),
                          ...we.sets,
                        ],
                      })
                    }
                  >
                    <Flame size={15} />
                    {isLaidTopLift && !inDeload ? "Разминка DUP" : "Разминка"}
                  </button>
                ) : null}
                <button
                  className="add-set remove-last"
                  disabled={we.sets.length <= 1}
                  aria-label="Убрать последний подход"
                  onClick={() => update(WorkoutUndo.set(draft,ei))}
                >
                  <Minus size={16} />
                </button>
              </div>
                </>
              )}
            </article>
            {we.supersetId && w.exercises[ei + 1]?.supersetId === we.supersetId && (
              <div className="superset-connector-strip">
                <div className="connector-line" />
                <span className="connector-tag">
                  <Zap size={12} className="text-accent" aria-hidden="true" />
                  Суперсет · 15 с на переход
                </span>
                <div className="connector-line" />
              </div>
            )}
          </Fragment>
        );
        })}
        {(!gymMode || !flow.positions.length) && (
          <div className="workout-bottom-actions">
            <button
              type="button"
              className="button secondary full-width"
              disabled={w.exercises.length >= 30}
              onClick={onPick}
            >
              <Plus size={18} aria-hidden="true" />
              Добавить упражнение
            </button>
            {!draft.editing && onSaveAsTemplate && w.exercises.length > 0 ? (
              <button
                type="button"
                className="button secondary full-width"
                disabled={savingTemplate}
                onClick={() => void handleSaveAsTemplate()}
              >
                <BookmarkPlus size={17} aria-hidden="true" />
                {savingTemplate ? "Сохраняем шаблон…" : "Сохранить как программу"}
              </button>
            ) : null}
          </div>
        )}
      </fieldset>
      <WorkoutUndoDock
        record={gymSet?.check}
        dockRef={dockRef}
        draft={draft}
        restSeconds={restSeconds}
        soundEnabled={soundEnabled}
        reducedMotion={reducedMotion}
        notificationState={notificationState}
        onEnableNotifications={async () => {
          try {
            const next = await restTimerService.enable();
            window.dispatchEvent(new Event("tyaga:rest-settings"));
            if (next.channel === "web-local") {
              onToast?.("Фоновый push не подключён — сигнал только пока вкладка работает");
              onOpenRestNotifications?.();
            } else if (next.enabled && next.permission) {
              onToast?.(next.channel === "web-push" ? "Фоновый push подключён" : "Уведомления отдыха включены");
            } else if (next.channel === "android") {
              // A denied Android permission or a muted channel can resolve
              // normally; don't leave a tap with no feedback or way forward.
              onOpenRestNotifications?.();
            }
          } catch (e) {
            onToast?.(e instanceof Error ? e.message : "Не удалось включить уведомления");
            onOpenRestNotifications?.();
          }
        }}
        onUpdate={update}
        onUndo={undoRemoval}
        onAnnounce={setAnnouncement}
      />
      </section>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      {!readOnly && reviewWorkoutId === w.id && (
        <Modal title="Есть неотмеченные подходы" onClose={() => setReviewWorkoutId(null)}>
          <p>Ты менял эти подходы, но не отметил их. В итог тренировки они не войдут.</p>
          <ul>
            {uncheckedEdits.map(({ entry, set, number }) => (
              <li key={set.id}>{entryName(entry)} · {set.warmup ? "разминка" : "подход"} {number}: {previousLabel(entry, set)}{set.rir != null ? ` · RIR ${fmt(set.rir)}` : ""}{set.distanceKm != null ? ` · ${fmt(set.distanceKm)} км` : ""}</li>
            ))}
          </ul>
          <div className="modal-actions">
            <button type="button" className="button primary" data-autofocus onClick={() => {
              setReviewWorkoutId(null);
              const first = uncheckedEdits[0];
              if (first) revealSet(first);
            }}>Вернуться к подходам</button>
            <button type="button" className="button secondary" disabled={saving} onClick={() => {
              setReviewWorkoutId(null);
              onSave();
            }}>Завершить без отметки</button>
          </div>
        </Modal>
      )}
      {!readOnly && muscleWorkoutId === w.id && (
        <WorkoutMuscleModal workout={w} history={history} settings={settings}
          onClose={() => setMuscleWorkoutId(null)}
          onEdit={(entry, sets) => {
            const index = w.exercises.indexOf(entry);
            if (index >= 0 && !saving && canEdit()) patchExercise(index, { sets });
          }}
        />
      )}
      <WorkoutModals
        readOnly={readOnly}
        draft={draft}
        workout={w}
        workoutId={workoutId}
        settings={settings}
        history={history}
        accountId={accountId}
        avoidedIds={avoidedIds}
        notesRevision={notesRevision}
        plateCalcTarget={plateCalcTarget}
        swapTarget={swapTarget}
        historyTarget={historyTarget}
        showCancelConfirm={showCancelConfirm}
        onClosePlateCalc={() => setPlateCalcTarget(null)}
        onCloseSwap={() => setSwapTarget(null)}
        onCloseHistory={() => setHistoryTarget(null)}
        onCloseCancelConfirm={() => setShowCancelConfirm(false)}
        onSetWorkout={setWorkout}
        onPatchExercise={patchExercise}
        onAvoidExercise={(oldExerciseId, reason) => {
          avoidStore.add(oldExerciseId, reason);
          setAvoidedIds(avoidStore.ids());
        }}
        onSwapInProgram={onSwapInProgram}
        onDiscard={onDiscard}
        onToast={onToast}
      />
    </div>
  );
}
