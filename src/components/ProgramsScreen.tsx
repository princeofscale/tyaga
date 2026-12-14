import { m, useReducedMotion } from "motion/react";
import { Suspense, useState, useEffect, useMemo, useRef } from "react";
import { ArrowLeftRight, ArrowDown, ArrowUp, ChevronDown, Play, Plus, Save, Search, Trash2 } from "lucide-react";
import { TrainingProgram, DAY_NAMES } from "../domain/TrainingProgram";
import { targetVolumeRoles } from "../domain/TargetVolumeRoles";
import { PickerAdditions } from "../domain/PickerAdditions";
import { PlanLine } from "../domain/PlanLine";
import { TrainingCalendar, type ScheduledTraining } from "../domain/TrainingCalendar";
import WorkoutPreviewCard from "./WorkoutPreviewCard";
import {
  localDate,
  exerciseForEntry,
  exerciseById,
  entryName,
  makeExerciseEntry,
  makeSets,
  fmt,
} from "../lib/model";
import ExerciseInfo from "./ExerciseInfo";
import ExerciseSwapModal from "./ExerciseSwapModal";
import type { Exercise, Muscle, Routine, Settings, Workout } from "../lib/types";
import { ApiError } from "../services/ApiClient";
import Modal from "./Modal";
import Select from "./Select";
import { ClearableNumberInput } from "./ClearableNumberInput";
import { ExerciseLibrary } from "./chunks";
import { DeloadPlan, type DeloadPlanRecord } from "../domain/DeloadPlan";
import { dateLabel } from "../lib/calendar";
import { quantity } from "../lib/quantity";
import { LaidDupPlan, type LaidVersion } from "../domain/LaidDupPlan";
import { inferEnergyAndBodyweight } from "../domain/SmartCoach";
import { useLaidCycleActions } from "../features/programs/useLaidCycleActions";
import type { EnergyStatus } from "../domain/LaidDupV3";
import LaidDupModal from "./LaidDupModal";
import { LaidDupCard, LaidDupSchedule, LaidSubstitutionsModal, LaidWeekScheduleModal } from "./LaidDupPanel";
import ScheduleOccurrenceModal from "./ScheduleOccurrenceModal";
import ProgramRoutineCard from "./ProgramRoutineCard";
import ProgramWeek, { type ProgramWeekNavigation } from "./ProgramWeek";
import ProgramsOverview from "./ProgramsOverview";
import ProgramStarterCatalog, { type ProgramTemplateId } from "./ProgramStarterCatalog";
import "../styles/programs.css";
import "../styles/programs/overview-and-library.css";
import "../styles/programs/routine-editor.css";

type Props = {
  routines: Routine[];
  workouts: Workout[];
  timeZone: string;
  accountId?: string;
  minorMode?: boolean;
  volumeReferences?: Settings["volumeReferences"];
  personal: Exercise[];
  favorites: string[];
  onFavorite: (id: string) => void;
  onSave: (r: Routine, options?: { notify?: boolean }) => Promise<Routine>;
  onDelete: (r: Routine) => Promise<void>;
  onDeleteMany?: (routines: Routine[]) => Promise<void>;
  onReplaceRoutines?: (toDelete: Routine[], toCreate: Routine[]) => Promise<void>;
  onStart: (r: Routine, slot?: ScheduledTraining) => void;
  onOpenWorkout?: (workout: Workout) => void;
  /** Действующая разгрузка на неделю (R04-REQ02) и её отмена. */
  deload?: DeloadPlanRecord | null;
  onCancelDeload?: () => void;
  initial?: Routine | null;
  onInitialUsed?: () => void;
};
type OccurrenceDestination = string | null | undefined;
type CalendarUndo = {
  routineId: string;
  originalDate: string;
  savedRevision: number;
  applied: OccurrenceDestination;
  previous: OccurrenceDestination;
};
const laidCopyNotice = (week: number) => "Копия сохранена. Веса из недели " + week + ", без периодизации.";

const planQuery = (text: string) => text.trim().toLocaleLowerCase("ru-RU").replaceAll("ё", "е");

function jumpToSection(heading: HTMLHeadingElement | null) {
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "start" });
}

export default function ProgramsScreen(props: Props) {
  const [editor, setEditor] = useState<Routine | null>(() => props.initial ? structuredClone(props.initial) : null);
  const [editorBaseline, setEditorBaseline] = useState(() => props.initial ? JSON.stringify(props.initial) : null);
  const [editorDate, setEditorDate] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<Routine | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<{ title: string; routines: Routine[]; returnTo?: HTMLButtonElement } | null>(null);
  function cancelGroupDeletion() {
    const opener = deletingGroup?.returnTo;
    setDeletingGroup(null);
    if (opener) requestAnimationFrame(() => opener.focus({ preventScroll: true }));
  }
  const [templateChoice, setTemplateChoice] = useState<{
    id: Parameters<typeof TrainingProgram.starter>[0] | "v2";
    name: string;
  } | null>(null);
  const [picker, setPicker] = useState<PickerAdditions | null>(null);
  /** R10: окно Лейда (создать / обновить максимумы / новый цикл), расписание на 9 недель и настройка дней недели; цикл — по общему cycleId. */
  const [laid, setLaid] = useState<{
    mode: "create" | "update" | "restart";
    cycleId?: string;
    initialVersion?: LaidVersion;
  } | null>(null);
  const [schedule, setSchedule] = useState<string | null>(null);
  const [weekEditor, setWeekEditor] = useState<string | null>(null);
  const [subsEditor, setSubsEditor] = useState<{ cycleId: string; focusOriginalId?: string } | null>(null);
  const [swapIndex, setSwapIndex] = useState<number | null>(null);
  const [adjustment, setAdjustment] = useState<Pick<ScheduledTraining, "routine" | "originalDate"> | null>(null);
  const [calendarFeedback, setCalendarFeedback] = useState<{ notice: string; undo?: CalendarUndo }>({ notice: "" });
  const [undoingCalendar, setUndoingCalendar] = useState(false);
  const undoingCalendarRequest = useRef(false);
  const calendarHeading = useRef<HTMLHeadingElement>(null);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const personalHeading = useRef<HTMLHeadingElement>(null);
  const weekNavigation = useRef<ProgramWeekNavigation>(null);
  const personalSearchInput = useRef<HTMLInputElement>(null);
  const [personalSearch, setPersonalSearch] = useState("");
  const templatesHeading = useRef<HTMLHeadingElement>(null);
  const focusCalendarAfterSave = useRef(false);
  useEffect(() => {
    if (!adjustment && focusCalendarAfterSave.current) {
      focusCalendarAfterSave.current = false;
      calendarHeading.current?.focus();
    }
  }, [adjustment]);
  const [notice, setNotice] = useState("");
  /** Уведомление, которое покажется после сохранения копии программы Лейда. */
  const [pendingNote, setPendingNote] = useState("");
  const [removed, setRemoved] = useState<{
    entry: Routine["exercises"][number];
    index: number;
  } | null>(null);
  const [info, setInfo] = useState<Exercise | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{ routine: Routine; date: string; slot?: ScheduledTraining } | null>(null);
  const [previewMuscle, setPreviewMuscle] = useState<Muscle | null>(null);
  const [askClose, setAskClose] = useState(false);
  const [orderNotice, setOrderNotice] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const lastFieldRef = useRef<HTMLElement | null>(null);
  const restoreOpener = useRef(false);
  const afterPrompt = useRef<"resume" | "submit" | null>(null);
  const saveInFlight = useRef(false);
  const focusExercise = useRef<{ id: string; direction?: -1 | 1 } | "undo" | null>(null);
  const editorRef = useRef<Routine | null>(editor);
  editorRef.current = editor;
  const editing = editor !== null;
  const dirty = !!editor && JSON.stringify(editor) !== editorBaseline;
  const currentExercises = editor?.exercises;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (editing || !restoreOpener.current) return;
    restoreOpener.current = false;
    const opener = openerRef.current;
    openerRef.current = null;
    const target = opener?.isConnected ? opener : personalHeading.current ?? libraryHeading.current;
    target?.focus({ preventScroll: true });
  }, [editing]);
  useEffect(() => {
    if (askClose || !editing) return;
    const action = afterPrompt.current;
    afterPrompt.current = null;
    if (action === "submit") {
      // The confirmation is gone, so native validation can focus the field.
      formRef.current?.requestSubmit();
    } else if (action === "resume") {
      const field = lastFieldRef.current;
      if (field && formRef.current?.contains(field)) field.focus({ preventScroll: true });
      else formRef.current?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    }
  }, [askClose, editing]);
  useEffect(() => {
    const next = focusExercise.current;
    if (!next || !currentExercises) return;
    focusExercise.current = null;
    const form = formRef.current;
    const card = next === "undo" ? undefined : [...(form?.querySelectorAll<HTMLElement>("[data-editor-exercise]") ?? [])]
      .find((element) => element.dataset.editorExercise === next.id);
    // Keep the same arrow for repeated presses, unless it has hit an end.
    const action = next !== "undo" && next.direction
      ? card?.querySelector<HTMLElement>(`[data-move="${next.direction}"]:not(:disabled)`) ?? card?.querySelector<HTMLElement>("[data-move]:not(:disabled)")
      : undefined;
    const target = next === "undo" ? form?.querySelector<HTMLElement>("[data-editor-undo]") : action ?? card?.querySelector<HTMLElement>("h3");
    target?.focus({ preventScroll: true });
    if (next !== "undo") target?.scrollIntoView({ block: "nearest" });
  }, [currentExercises]);
  useEffect(() => {
    if (!editing || !error) return;
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [editing, error]);
  const weightHintsKey = editor
    ? `${editor.id}|${editor.progression}|${editor.repMin}|${editor.repMax}|${editor.incrementKg}|${editor.cycle ? "c" : ""}|${editor.exercises.map((e) => `${e.exerciseId}:${e.machineInstanceId ?? ""}:${e.equipmentNote ?? ""}:${e.sets.length}`).join(",")}`
    : "";
  const weightHints = useMemo(
    () => (editorRef.current ? new TrainingProgram(editorRef.current).weightHints(props.workouts, props.timeZone) : []),
    // Пересчёт только при изменении структуры упражнений/прогрессии, не на каждый ввод названия или заметок.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [weightHintsKey, props.workouts, props.timeZone],
  );
  const closeEditor = () => {
    restoreOpener.current = true;
    afterPrompt.current = null;
    focusExercise.current = null;
    lastFieldRef.current = null;
    setEditor(null);
    setEditorBaseline(null);
    setEditorDate(null);
    setAskClose(false);
    setRemoved(null);
    setOrderNotice("");
    setConflict(null);
    setError("");
    props.onInitialUsed?.();
  };
  const dismissClosePrompt = (action: "resume" | "submit") => {
    afterPrompt.current = action;
    setAskClose(false);
  };
  const { initial, onInitialUsed } = props;
  useEffect(() => {
    if (initial) onInitialUsed?.();
  }, [initial, onInitialUsed]);
  const [conflict, setConflict] = useState<{ current: Routine | null } | null>(
    null,
  );
  const today = localDate(new Date(), props.timeZone);
  const { todaySlots, upcoming, todayCount } = useMemo(() => {
    const slots = new Map<string, ScheduledTraining>();
    const pending = TrainingCalendar.onDate(props.routines, today).filter((slot) => !TrainingCalendar.completed(slot, props.workouts));
    for (const slot of pending) {
      if (!slots.has(slot.routine.id)) slots.set(slot.routine.id, slot);
    }
    return {
      todaySlots: slots,
      todayCount: pending.length,
      upcoming: pending[0] ?? TrainingCalendar.next(props.routines, today, props.workouts),
    };
  }, [props.routines, props.workouts, today]);
  const laidCycles = useMemo(() => LaidDupPlan.cycles(props.routines), [props.routines]);
  const personalPlans = useMemo(() => {
    const historyByRoutine = new Map<string, Workout[]>();
    for (const workout of props.workouts) {
      if (!workout.routineId) continue;
      const history = historyByRoutine.get(workout.routineId);
      if (history) history.push(workout);
      else historyByRoutine.set(workout.routineId, [workout]);
    }
    return props.routines.filter((r) => !LaidDupPlan.periodizationOf(r)).map((routine) => ({
      routine,
      slot: todaySlots.get(routine.id) ?? TrainingCalendar.next([routine], today, historyByRoutine.get(routine.id)),
    })).sort((a, b) => a.slot && b.slot ? a.slot.date.localeCompare(b.slot.date) : Number(!a.slot) - Number(!b.slot));
  }, [props.routines, props.workouts, today, todaySlots]);
  const hasPersonalPlans = personalPlans.length > 0;
  useEffect(() => {
    if (!hasPersonalPlans) setPersonalSearch("");
  }, [hasPersonalPlans]);
  const query = hasPersonalPlans ? planQuery(personalSearch) : "";
  const visiblePersonalPlans = query ? personalPlans.filter(({ routine }) => planQuery(routine.name).includes(query)) : personalPlans;
  const laidRoutines = useMemo(
    () => LaidDupPlan.ordered(props.routines.filter((r) => !!LaidDupPlan.periodizationOf(r))),
    [props.routines],
  );
  const cycleById = (id?: string) => laidCycles.find((c) => c[0].periodization!.cycleId === id) ?? laidCycles[0];
  /** isDeload walks the whole history per routine, so it stays off the keystroke path. */
  const deloadRoutineIds = useMemo(
    () =>
      new Set(
        props.routines
          .filter((r) => new TrainingProgram(r).isDeload(props.workouts, today))
          .map((r) => r.id),
      ),
    [props.routines, props.workouts, today],
  );
  const laidEdited = editor ? LaidDupPlan.periodizationOf(editor) : undefined;
  /** R11-REQ04 / QA-R11-05: в копии Лейда подпись «Начнёшь с веса из истории» скрыта, только когда этот вес и так стоит в поле; иначе она объясняет, почему старт не с числа в поле. */
  const laidCopy = pendingNote !== "";
  const laidEditedCycle = editor && laidEdited ? LaidDupPlan.cycleOf(props.routines, editor) : [];
  const laidCanonical = laidEditedCycle.length ? LaidDupPlan.cyclePeriodization(laidEditedCycle) : undefined;
  const laidMergedSubs = laidEdited?.substitutions ?? laidCanonical?.substitutions;
  /** Основной лифт программы Лейда: его подходы и веса считаются по неделе, плоской схемой не редактируются. */
  const laidLift = laidEdited
    ? LaidDupPlan.dayLiftExerciseId(
        laidEdited.day,
        laidMergedSubs,
        laidEdited.version,
      )
    : null;
  const laidPlanDate = editorDate ?? today;
  const laidPlan =
    editor && laidEdited
      ? LaidDupPlan.planFor(editor, laidPlanDate, {
          workouts: props.workouts,
          cycle: laidEditedCycle,
          accountId: props.accountId,
          today,
        })
      : null;
  const open = (routine: Routine, date?: string) => {
    if (!editor && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    const next = structuredClone(routine);
    lastFieldRef.current = null;
    focusExercise.current = null;
    setPendingNote("");
    setEditor(next);
    setEditorBaseline(JSON.stringify(next));
    setEditorDate(date ?? null);
    setRemoved(null);
    setOrderNotice("");
    setAskClose(false);
    setError("");
    setConflict(null);
    props.onInitialUsed?.();
  };
  async function save(asCopy = false) {
    if (!editor?.exercises.length || saveInFlight.current) return;
    saveInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      TrainingProgram.validateRanges(editor);
      // Копия Лейда — обычная программа с весами плана на текущую неделю, а не недельным шаблоном при создании цикла.
      const plan = asCopy
        ? LaidDupPlan.planFor(editor, laidPlanDate, {
            workouts: props.workouts,
            cycle: laidEditedCycle,
            accountId: props.accountId,
            today,
          })
        : null;
      const copied = plan
        ? editor.exercises.map((e) => (e.exerciseId === plan.liftExerciseId ? { ...e, sets: LaidDupPlan.liftSets(plan) } : e))
        : editor.exercises;
      // Периодизация с битой структурой: сервер её не примет, поэтому при сохранении поле убирается — программа становится обычной.
      const broken = !asCopy && LaidDupPlan.isBroken(editor);
      await props.onSave(
        asCopy
          ? {
              ...editor,
              exercises: copied,
              periodization: undefined,
              occurrenceOverrides: undefined,
              id: crypto.randomUUID(),
              revision: 0,
              name: (editor.name + " (копия)").slice(0, 120),
            }
          : broken
            ? { ...editor, periodization: undefined }
            : editor,
      );
      if (!asCopy && !broken && laidEdited && laidEditedCycle.length > 1) {
        const origCycleSubs = LaidDupPlan.normalizeSubstitutions(laidCanonical?.substitutions);
        const nextSubs = LaidDupPlan.normalizeSubstitutions(laidEdited.substitutions);
        if (JSON.stringify(origCycleSubs ?? {}) !== JSON.stringify(nextSubs ?? {})) {
          for (const sibling of laidEditedCycle) {
            if (sibling.id === editor.id || !sibling.periodization) continue;
            const nextP = { ...sibling.periodization, ...(nextSubs ? { substitutions: nextSubs } : {}) };
            if (!nextSubs) delete nextP.substitutions;
            if (nextP.version === "v2") delete nextP.weekMode;
            await props.onSave({ ...sibling, periodization: nextP });
          }
        }
      }
      setNotice(
        broken
          ? "Периодизация программы повреждена и убрана — программа сохранена как обычная."
          : plan
            ? laidCopyNotice(plan.position.week + 1)
            : pendingNote,
      );
      if (!asCopy) setCalendarFeedback((feedback) => feedback.undo?.routineId === editor.id ? { notice: "" } : feedback);
      setPendingNote("");
      closeEditor();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409)
        setConflict({ current: e.data.currentRoutine ?? null });
      setError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  }
  const editOccurrence = (routine: Routine, originalDate: string) => {
    if (!undoingCalendarRequest.current) setAdjustment({ routine, originalDate });
  };

  function updateOccurrence(routine: Routine, originalDate: string, destination: OccurrenceDestination) {
    if (typeof destination === "string" && TrainingCalendar.v2DeloadCollision(props.routines, routine, originalDate, destination, props.workouts)) {
      throw new Error("На разгрузке рядом уже есть подходы этого движения. Пропусти тяжёлый день или выбери дату без соседней тренировки.");
    }
    return props.onSave(TrainingCalendar.withOverride(routine, originalDate, destination, props.workouts), { notify: false });
  }

  async function saveOccurrence(destination: OccurrenceDestination) {
    if (!adjustment) return;
    const { routine, originalDate } = adjustment;
    const previous = routine.occurrenceOverrides?.find((item) => item.from === originalDate)?.to;
    const saved = await updateOccurrence(routine, originalDate, destination);
    setCalendarFeedback({
      notice: destination === undefined ? "Тренировка возвращена в план."
        : destination === null ? "Тренировка пропущена."
        : `Тренировка перенесена на ${dateLabel(destination, true)}.`,
      undo: { routineId: saved.id, originalDate, savedRevision: saved.revision, applied: destination, previous },
    });
    focusCalendarAfterSave.current = true;
    setAdjustment(null);
  }

  async function undoOccurrence() {
    const { undo } = calendarFeedback;
    if (!undo || undoingCalendarRequest.current) return;
    const current = props.routines.find((routine) => routine.id === undo.routineId);
    const changed = "Не удалось отменить: план уже изменился.";
    const finish = (notice: string) => {
      setCalendarFeedback({ notice });
      calendarHeading.current?.focus();
    };
    if (!current || current.revision !== undo.savedRevision ||
      current.occurrenceOverrides?.find((item) => item.from === undo.originalDate)?.to !== undo.applied) {
      finish(changed);
      return;
    }
    if (TrainingCalendar.completed({ routine: current, originalDate: undo.originalDate, date: undo.applied ?? undo.originalDate }, props.workouts)) {
      finish("Не удалось отменить: тренировка уже записана в истории.");
      return;
    }
    undoingCalendarRequest.current = true;
    setUndoingCalendar(true);
    try {
      await updateOccurrence(current, undo.originalDate, undo.previous);
      finish("Последняя правка плана отменена.");
    } catch (e) {
      // The write uses the revision returned by the first save; a different device
      // can race the local check but cannot have its template silently overwritten.
      if (e instanceof ApiError && e.status === 409) finish(changed + " Обнови страницу.");
      else setCalendarFeedback({
        undo,
        notice: e instanceof Error ? e.message : "Не удалось отменить правку плана. Попробуй снова.",
      });
    } finally {
      undoingCalendarRequest.current = false;
      setUndoingCalendar(false);
    }
  }
  const adjustmentCycleId = adjustment ? LaidDupPlan.periodizationOf(adjustment.routine)?.cycleId : undefined;
  const liveEnergyStatus: EnergyStatus = useMemo(
    () => inferEnergyAndBodyweight(props.accountId, today, props.timeZone).energyStatus,
    [props.accountId, props.timeZone, today],
  );

  async function deleteRoutinesBatch(routinesToDelete: Routine[]) {
    if (props.onDeleteMany) {
      await props.onDeleteMany(routinesToDelete);
    } else {
      for (const r of routinesToDelete) await props.onDelete(r);
    }
  }
  async function replaceRoutinesBatch(toDelete: Routine[], toCreate: Routine[]) {
    if (props.onReplaceRoutines) {
      await props.onReplaceRoutines(toDelete, toCreate);
    } else {
      for (const r of toCreate) await props.onSave(r);
      for (const r of toDelete) await props.onDelete(r);
    }
  }
  const {
    saveLaidWeekdays,
    saveLaidSubstitutions,
    applyTmAutoreg,
    recalc,
    graduateLaidCalibration,
    upgradeLaidCycleToV2,
    upgradeLaidCycleToV3,
    toggleLaidDeloadWeek,
    rewindLaidCycleStart,
  } = useLaidCycleActions({
    workouts: props.workouts,
    today,
    minorMode: props.minorMode,
    accountId: props.accountId,
    energyStatus: liveEnergyStatus,
    manualDeload: !!props.deload && props.deload.until >= today,
    onSave: props.onSave,
    replaceRoutinesBatch,
    setBusy,
    setError,
    setNotice,
  });
  async function starter(
    kind: Parameters<typeof TrainingProgram.starter>[0] | "v2",
    mode: "add" | "replace" = "add",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const routines =
        kind === "v2"
          ? TrainingProgram.programV2()
          : TrainingProgram.starter(kind);
      if (mode === "replace" && props.routines.length > 0) {
        await replaceRoutinesBatch(props.routines, routines);
        setNotice(`Программа заменена: установлено тренировок — ${routines.length}. История тренировок сохранена.`);
      } else {
        // Same names are skipped, so a repeated click adds what is missing only.
        for (const r of routines)
          if (!props.routines.some((old) => old.name === r.name))
            await props.onSave(r);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось добавить пример");
    } finally {
      setBusy(false);
    }
  }
  function chooseTemplate(id: ProgramTemplateId, name: string) {
    setError("");
    if (id === "laid" || id === "laid-v3") {
      setNotice("");
      setLaid({ mode: "create", initialVersion: id === "laid-v3" ? "v3" : "v1" });
    } else if (props.routines.length > 0) {
      setTemplateChoice({ id, name });
    } else {
      void starter(id, "add");
    }
  }
  const updateExercise = (
    i: number,
    patch: Partial<Routine["exercises"][number]>,
  ) =>
    setEditor((r) =>
      r
        ? {
            ...r,
            exercises: r.exercises.map((e, j) =>
              i === j ? { ...e, ...patch } : e,
            ),
          }
        : r,
    );
  /**
   * A movement range is stored as a pair: the API accepts two bounds or none.
   * The first edit fills a missing opposite bound from the routine. Clearing
   * keeps the other field intact; clearing both restores the routine range.
   */
  const setRepRange = (
    index: number,
    entry: Routine["exercises"][number],
    side: "min" | "max",
    raw: string,
  ) => {
    if (!editor) return;
    updateExercise(index, TrainingProgram.editRange(editor, entry, side, raw));
  };
  const removeExercise = (index: number) => {
    if (!editor) return;
    const entry = editor.exercises[index];
    if (!entry) return;
    focusExercise.current = "undo";
    setRemoved({ entry, index });
    setEditor({ ...editor, exercises: editor.exercises.filter((_, i) => i !== index) });
  };
  const canRestore = !!removed && !!editor && editor.exercises.length < 30 &&
    !editor.exercises.some((entry) => entry.exerciseId === removed.entry.exerciseId);
  const restoreExercise = () => {
    if (!removed || !editor || !canRestore) return;
    const exercises = [...editor.exercises];
    exercises.splice(Math.min(removed.index, exercises.length), 0, removed.entry);
    focusExercise.current = { id: removed.entry.exerciseId };
    setEditor({ ...editor, exercises });
    setRemoved(null);
  };
  const addEditorExercise = (id: string) => {
    if (!editor || !picker) return;
    const entry = makeExerciseEntry(id);
    setPicker((added) => added && added.record(editor, entry));
    setEditor((draft) => draft && draft.id === editor.id && draft.exercises.length < 30 && !draft.exercises.some((e) => e.exerciseId === id)
      ? { ...draft, exercises: [...draft.exercises, entry] }
      : draft);
  };
  const closePicker = () => {
    // Adding and undoing the same movement must not discard a prior editor deletion.
    if (removed && editor?.exercises.some((e) => e.exerciseId === removed.entry.exerciseId)) setRemoved(null);
    setPicker(null);
  };
  const move = (index: number, direction: -1 | 1) => {
    const position = index + direction;
    if (!editor || position < 0 || position >= editor.exercises.length) return;
    const exercises = [...editor.exercises];
    const moved = exercises[index];
    [exercises[index], exercises[position]] = [exercises[position], moved];
    focusExercise.current = { id: moved.exerciseId, direction };
    setOrderNotice(`«${entryName(moved)}»: позиция ${position + 1} из ${exercises.length}.`);
    setEditor({ ...editor, exercises });
  };
  return (
    <div className="programs-screen programs-ledger">
      <ProgramsOverview
        slot={upcoming}
        today={today}
        todayCount={todayCount}
        hasSaved={props.routines.length > 0}
        onCalendar={() => jumpToSection(calendarHeading.current)}
        onLibrary={() => jumpToSection(libraryHeading.current)}
        onTemplates={() => jumpToSection(templatesHeading.current)}
        onSlot={(slot) => weekNavigation.current?.goToDate(slot.date)}
      />
      {props.deload ? (
        <div className="deload-active-banner" role="status">
          <span>
            <b>Разгрузка активна до {dateLabel(props.deload.until).replace(/\.$/, "")}.</b>{" "}
            {DeloadPlan.parameters(props.deload.mode, props.deload.sets)}: программы запускаются уменьшенными, сами они не изменены.
          </span>
          {props.onCancelDeload ? (
            <button type="button" className="button secondary" onClick={props.onCancelDeload}>
              Отменить
            </button>
          ) : null}
        </div>
      ) : null}
      <ProgramWeek
        routines={props.routines}
        workouts={props.workouts}
        today={today}
        notice={calendarFeedback.notice}
        onUndo={calendarFeedback.undo ? () => void undoOccurrence() : undefined}
        undoing={undoingCalendar}
        headingRef={calendarHeading}
        navigationRef={weekNavigation}
        onAdjust={editOccurrence}
        onPreviewDay={(slot) => {
          setPreviewMuscle(null);
          setPreviewTarget({ routine: slot.routine, date: slot.originalDate, slot });
        }}
        onStart={props.onStart}
        onOpenWorkout={props.onOpenWorkout}
      />
      {adjustment ? (
        <ScheduleOccurrenceModal
          name={adjustment.routine.name}
          originalDate={adjustment.originalDate}
          today={today}
          override={adjustment.routine.occurrenceOverrides?.find((o) => o.from === adjustment.originalDate)}
          onSave={saveOccurrence}
          onEditTemplate={() => {
            if (adjustmentCycleId) setWeekEditor(adjustmentCycleId);
            else open(adjustment.routine, adjustment.originalDate);
          }}
          onEditCycleSubstitutions={adjustmentCycleId ? () => setSubsEditor({ cycleId: adjustmentCycleId }) : undefined}
          onClose={() => setAdjustment(null)}
        />
      ) : null}
      <section className="program-library" aria-labelledby="saved-programs-title">
        <header className="section-heading routine-heading">
          <div className="program-library-title">
            <h2 id="saved-programs-title" className="program-section-anchor" ref={libraryHeading} tabIndex={-1}>Сохранённые программы</h2>
            {laidCycles.length || personalPlans.length ? (
              <p className="program-library-meta">
                {[
                  laidCycles.length ? quantity(laidCycles.length, "цикл", "цикла", "циклов") : "",
                  personalPlans.length ? quantity(personalPlans.length, "отдельная программа", "отдельные программы", "отдельных программ") : "",
                ].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
          <div className="routine-heading-actions">
            {laidCycles.length > 0 && personalPlans.length > 0 ? (
              <button type="button" className="program-section-jump" onClick={() => jumpToSection(personalHeading.current)}>
                <ArrowDown size={16} aria-hidden="true" />
                К отдельным
              </button>
            ) : null}
            <m.button
              type="button"
              className="button secondary"
              whileTap={reduceMotion ? undefined : { scale: 0.98 }}
              onClick={() => open({ ...TrainingProgram.empty(), name: "" })}
            >
              <Plus size={18} aria-hidden="true" />
              Создать программу
            </m.button>
          </div>
        </header>
        {error && !editor && !deleting && !deletingGroup ? <p className="error-banner" role="alert">{error}</p> : null}
        {notice && !editor ? <p className="progression-note laid-notice" role="status">{notice}</p> : null}
        {laidCycles.map((cycle) => {
          const state = LaidDupPlan.cycleState(cycle, props.workouts, today);
          const plan = state.first;
          const isFinished = !state.isCurrentDeload && state.position.finished;
          return (
            <LaidDupCard
              key={plan.cycleId}
              cycle={cycle}
              workouts={props.workouts}
              today={today}
              accountId={props.accountId}
              busy={busy}
              todaySlots={todaySlots}
              onSchedule={() => setSchedule(plan.cycleId)}
              onEditDays={() => setWeekEditor(plan.cycleId)}
              onEditSubstitutions={(focusOriginalId) => setSubsEditor({ cycleId: plan.cycleId, focusOriginalId })}
              onUpdate={() => setLaid({
                mode: isFinished ? "restart" : "update",
                cycleId: plan.cycleId,
              })}
              onRecalc={() => void recalc(cycle)}
              onStartDay={(r) => props.onStart(r, todaySlots.get(r.id))}
              onPreviewDay={(r) => {
                setPreviewMuscle(null);
                setPreviewTarget({ routine: r, date: today });
              }}
              onEditDay={(r) => open(r)}
              onGraduateCalibration={(grads, fromWeek) => void graduateLaidCalibration(cycle, grads, fromWeek)}
              onToggleDeloadWeek={(w, enable) => void toggleLaidDeloadWeek(cycle, w, enable)}
              onUpgradeToV2={() => void upgradeLaidCycleToV2(cycle)}
              onUpgradeToV3={() => void upgradeLaidCycleToV3(cycle)}
              energyStatus={liveEnergyStatus}
              manualDeload={!!props.deload && props.deload.until >= today}
              onRewindStart={(newStart, targetWeek) => void rewindLaidCycleStart(cycle, newStart, targetWeek)}
              onApplyTmUpdates={(updates) => void applyTmAutoreg(cycle, updates)}
              onDeleteCycle={() => {
                setError("");
                setDeletingGroup({
                  title: `цикл «Дэвид Лейд · DUP» (${cycle.length} дн.)`,
                  routines: cycle,
                });
              }}
            />
          );
        })}
        {props.routines.length ? (
          <>
            {personalPlans.length > 0 ? (
              <div className="program-personal">
                {laidCycles.length > 0 ? (
                  <h3 className="program-group-title program-section-anchor" ref={personalHeading} tabIndex={-1}>Отдельные программы</h3>
                ) : null}
                {personalPlans.length >= 4 || personalSearch ? (
                  <div className="program-plan-search">
                    <label>
                      <Search size={16} aria-hidden="true" />
                      <input
                        type="search"
                        ref={personalSearchInput}
                        aria-label="Поиск отдельных программ по названию"
                        value={personalSearch}
                        placeholder="Найти по названию"
                        onChange={(event) => setPersonalSearch(event.target.value)}
                      />
                    </label>
                    <span role="status">{query ? `Найдено: ${visiblePersonalPlans.length} из ${personalPlans.length}` : ""}</span>
                  </div>
                ) : null}
                {query && !visiblePersonalPlans.length ? (
                  <div className="program-empty">
                    <p>Программ с таким названием нет.</p>
                    <button type="button" className="program-section-jump" onClick={() => {
                      setPersonalSearch("");
                      personalSearchInput.current?.focus();
                    }}>
                      Сбросить поиск
                    </button>
                  </div>
                ) : null}
                <div className="routine-grid">
                  {visiblePersonalPlans.map(({ routine: r, slot }) => (
                    <ProgramRoutineCard
                      key={r.id}
                      routine={r}
                      workouts={props.workouts}
                      timeZone={props.timeZone}
                      today={today}
                      deload={deloadRoutineIds.has(r.id)}
                      dueToday={slot?.date === today}
                      nextSlot={slot}
                      onEdit={() => open(r)}
                      onStart={() => props.onStart(r, todaySlots.get(r.id))}
                      onPreview={() => {
                        setPreviewMuscle(null);
                        const todaySlot = todaySlots.get(r.id);
                        setPreviewTarget({ routine: r, date: todaySlot?.originalDate ?? today, slot: todaySlot });
                      }}
                      onCopy={() => {
                        open({
                          ...r,
                          periodization: undefined,
                          occurrenceOverrides: undefined,
                          id: crypto.randomUUID(),
                          revision: 0,
                          name: (r.name + " (копия)").slice(0, 120),
                        });
                        setPendingNote("");
                      }}
                      onDelete={() => { setDeleting(r); setError(""); }}
                    />
                  ))}
                </div>
              </div>
            ) : null}
            {laidRoutines.length > 0 ? (
              <details className="laid-routines-disclosure">
                <summary className="laid-routines-summary">
                  <span className="laid-routines-summary-label">Отдельные дни цикла Лейда (шаблоны и копирование)</span>
                  <span className="laid-routines-summary-count">{laidRoutines.length} дн.</span>
                </summary>
                <div className="laid-routines-disclosure-body">
                  <div className="routine-grid">
                    {laidRoutines.map((r) => (
                      <ProgramRoutineCard
                        key={r.id}
                        routine={r}
                        workouts={props.workouts}
                        timeZone={props.timeZone}
                        today={today}
                        deload={deloadRoutineIds.has(r.id)}
                        dueToday={todaySlots.has(r.id)}
                        onEdit={() => open(r)}
                        onStart={() => props.onStart(r, todaySlots.get(r.id))}
                        onCopy={() => {
                          const cycle = LaidDupPlan.cycleOf(props.routines, r);
                          const plan = LaidDupPlan.planFor(r, today, { workouts: props.workouts, cycle, today });
                          open({
                            ...r,
                            exercises: plan
                              ? r.exercises.map((e) => (e.exerciseId === plan.liftExerciseId ? { ...e, sets: LaidDupPlan.liftSets(plan) } : e))
                              : r.exercises,
                            periodization: undefined,
                            occurrenceOverrides: undefined,
                            id: crypto.randomUUID(),
                            revision: 0,
                            name: (r.name + " (копия)").slice(0, 120),
                          });
                          setPendingNote(plan ? laidCopyNotice(plan.position.week + 1) : "");
                        }}
                        onDelete={() => { setDeleting(r); setError(""); }}
                      />
                    ))}
                  </div>
                </div>
              </details>
            ) : null}
            {props.routines.length >= 2 && !query ? (
              <details className="program-library-footer">
                <summary className="program-library-manage">
                  Управление списком
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <button
                  type="button"
                  className="laid-utility-btn is-danger bulk-delete-btn"
                  disabled={busy}
                  onClick={(event) => {
                    setError("");
                    setDeletingGroup({
                      title: `все программы (${props.routines.length})`,
                      routines: props.routines,
                      returnTo: event.currentTarget,
                    });
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Удалить все программы ({props.routines.length})
                </button>
              </details>
            ) : null}
          </>
        ) : (
          <div className="program-empty">
            <p>Нет сохранённых программ. Создай свою или выбери шаблон.</p>
            <button type="button" className="program-section-jump" onClick={() => jumpToSection(templatesHeading.current)}>
              К шаблонам
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </section>
      <ProgramStarterCatalog
        headingRef={templatesHeading}
        busy={busy}
        hasSaved={props.routines.length > 0}
        onChoose={chooseTemplate}
      />
      {laid ? (
        <LaidDupModal
          key={`${laid.mode}-${laid.initialVersion ?? "default"}`}
          mode={laid.mode}
          initialVersion={laid.initialVersion}
          routines={props.routines}
          cycle={laid.mode === "create" ? undefined : cycleById(laid.cycleId)}
          existing={laid.mode === "create" && laidCycles.length > 0}
          workouts={props.workouts}
          personal={props.personal}
          accountId={props.accountId}
          minorMode={props.minorMode}
          today={today}
          onSave={props.onSave}
          onReplaceRoutines={replaceRoutinesBatch}
          onUpgradeToV2={
            laid.mode === "create" ? undefined : () => upgradeLaidCycleToV2(cycleById(laid.cycleId))
          }
          onUpgradeToV3={
            laid.mode === "create" ? undefined : () => upgradeLaidCycleToV3(cycleById(laid.cycleId))
          }
          onClose={() => setLaid(null)}
          onDone={setNotice}
          onSwitch={(mode) => setLaid({ mode, cycleId: laidCycles[0]?.[0].periodization!.cycleId })}
        />
      ) : null}
      {schedule && cycleById(schedule) ? (
        <LaidDupSchedule
          cycle={cycleById(schedule)}
          workouts={props.workouts}
          today={today}
          accountId={props.accountId}
          busy={busy}
          onClose={() => setSchedule(null)}
          onEditDays={() => {
            const id = cycleById(schedule)[0].periodization!.cycleId;
            setSchedule(null);
            setWeekEditor(id);
          }}
          onEditSubstitutions={(focusOriginalId) => {
            const id = cycleById(schedule)[0].periodization!.cycleId;
            setSchedule(null);
            setSubsEditor({ cycleId: id, focusOriginalId });
          }}
          onUpdate={() => {
            const cycle = cycleById(schedule);
            const state = LaidDupPlan.cycleState(cycle, props.workouts, today);
            setSchedule(null);
            setLaid({
              mode: state.position.finished ? "restart" : "update",
              cycleId: cycle[0].periodization!.cycleId,
            });
          }}
          onRecalc={() => void recalc(cycleById(schedule))}
        />
      ) : null}
      {weekEditor && cycleById(weekEditor) ? (
        <LaidWeekScheduleModal
          cycle={cycleById(weekEditor)}
          allRoutines={props.routines}
          today={today}
          accountId={props.accountId}
          onSave={(weekdays) => saveLaidWeekdays(cycleById(weekEditor), weekdays)}
          onClose={() => setWeekEditor(null)}
        />
      ) : null}
      {subsEditor && cycleById(subsEditor.cycleId) ? (
        <LaidSubstitutionsModal
          cycle={cycleById(subsEditor.cycleId)}
          workouts={props.workouts}
          personal={props.personal}
          accountId={props.accountId}
          minorMode={props.minorMode}
          today={today}
          initialFocusOriginalId={subsEditor.focusOriginalId}
          onSave={(subs, maxes, opts) => saveLaidSubstitutions(cycleById(subsEditor.cycleId), subs, maxes, opts)}
          onClose={() => setSubsEditor(null)}
        />
      ) : null}
      {previewTarget ? (() => {
        const { routine: previewRoutine, date: previewDate, slot: previewSlot } = previewTarget;
        const displayedPreviewDate = previewSlot?.date ?? previewDate;
        const cycle = LaidDupPlan.periodizationOf(previewRoutine)
          ? LaidDupPlan.cycleOf(props.routines, previewRoutine)
          : undefined;
        const previewLaidPlan = cycle
          ? LaidDupPlan.planFor(previewRoutine, previewDate, {
              workouts: props.workouts,
              cycle,
              accountId: props.accountId,
              today,
            })
          : null;
        const planned = new TrainingProgram(previewRoutine).start(
          props.workouts,
          props.timeZone,
          today,
          previewDate,
          {
            ...(cycle ? { cycle } : {}),
            accountId: props.accountId,
            manualDeload: !!props.deload && props.deload.until >= previewDate,
          },
        );
        return (
          <Modal
            title={
              displayedPreviewDate !== today
                ? `Превью · ${previewRoutine.name} (${dateLabel(displayedPreviewDate)})`
                : `Превью · ${previewRoutine.name}`
            }
            wide
            onClose={() => {
              setPreviewTarget(null);
              setPreviewMuscle(null);
            }}
          >
            <div className="program-preview-modal">
              {displayedPreviewDate !== previewDate ? (
                <p className="tiny">Перенесено с {dateLabel(previewDate, true)}. План и веса считаются по исходной дате.</p>
              ) : null}
              {previewLaidPlan && previewRoutine.periodization ? (
                <p className="progression-note">
                  {previewLaidPlan.position.beforeStart
                    ? `Старт ${dateLabel(previewRoutine.periodization.startMonday)}`
                    : LaidDupPlan.weekLabel(previewLaidPlan.position, {
                        isDeload: previewLaidPlan.isDeload,
                        totalWeeks: LaidDupPlan.totalWeeks(previewRoutine.periodization),
                        version: previewRoutine.periodization.version,
                      })}{" "}
                  · {LaidDupPlan.line(previewLaidPlan)}
                </p>
              ) : null}
              <WorkoutPreviewCard
                planned={planned}
                history={props.workouts}
                today={previewDate}
                volumeReferences={props.volumeReferences}
                timeZone={props.timeZone}
                accountId={props.accountId}
                selectedMuscle={previewMuscle}
                onSelectMuscle={setPreviewMuscle}
              />
              <ol className="plan-exercises program-preview-list">
                {planned.exercises.map((ex, idx) => {
                  const def = exerciseForEntry(ex);
                  const firstW = ex.sets.find((s) => !s.warmup);
                  const roles = targetVolumeRoles(def);
                  const hits = previewMuscle !== null &&
                    (roles.primary.includes(previewMuscle) || roles.secondary.includes(previewMuscle));
                  const dim = previewMuscle !== null && !hits;
                  return (
                    <li
                      key={`${ex.exerciseId}:${idx}`}
                      className={hits ? "is-muscle-hit" : dim ? "is-muscle-dim" : undefined}
                    >
                      <span className="plan-number" aria-hidden="true">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="plan-exercise-name">{entryName(ex)}</span>
                      <b>
                        {PlanLine.sets(ex)}
                        {firstW?.weight ? ` · ${fmt(firstW.weight)} кг` : ""}
                      </b>
                    </li>
                  );
                })}
              </ol>
              {previewSlot && previewSlot.date > today ? (
                <p className="tiny">Если начнёшь сейчас, тренировка запишется сегодняшней датой.</p>
              ) : null}
              <div className="program-preview-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    const target = previewRoutine;
                    setPreviewTarget(null);
                    setPreviewMuscle(null);
                    open(target, previewDate);
                  }}
                >
                  Изменить программу
                </button>
                <button
                  type="button"
                  className="button primary"
                  onClick={() => {
                    const target = previewRoutine;
                    setPreviewTarget(null);
                    setPreviewMuscle(null);
                    // Keep the selected occurrence even when the user trains ahead of schedule.
                    const slot = previewSlot
                      ? { ...previewSlot, date: previewSlot.date > today ? today : previewSlot.date }
                      : TrainingCalendar.onDate([target], previewDate).find(
                        (item) => !TrainingCalendar.completed(item, props.workouts),
                      );
                    props.onStart(target, slot);
                  }}
                >
                  <Play size={16} fill="currentColor" aria-hidden="true" />
                  Начать тренировку
                </button>
              </div>
            </div>
          </Modal>
        );
      })() : null}
      {editor ? (
        <Modal
          title={
            editor.revision ? "Редактировать программу" : "Новая программа"
          }
          wide
          onClose={() => {
            if (busy || saveInFlight.current) return false;
            if (dirty) {
              setAskClose(true);
              return false;
            }
            closeEditor();
          }}
        >
          <form
            key={`${editor.id}:${editor.revision}`}
            ref={formRef}
            className="product-form routine-editor"
            onFocusCapture={(event) => {
              if (event.target instanceof HTMLElement) lastFieldRef.current = event.target;
            }}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <fieldset className="routine-editor-fields" disabled={busy}>
              {editorDate && !laidEdited ? (
                <p className="tiny">Ты правишь шаблон: изменения применятся к следующим тренировкам, история не изменится.</p>
              ) : null}
              <label>
                Название программы
                <input
                  required
                  maxLength={120}
                  placeholder="Например, Мой push"
                  data-autofocus={editor.revision === 0 && editor.name === "" ? "" : undefined}
                  value={editor.name}
                  onChange={(e) =>
                    setEditor({ ...editor, name: e.target.value })
                  }
                />
              </label>
              <div className="routine-editor-schedule">
                <div className="routine-editor-section-title">
                  <p className="field-caption">Дни недели</p>
                  <span>{editor.days.length ? quantity(editor.days.length, "день", "дня", "дней") : "Без расписания"}</span>
                </div>
                <div className="day-picker" role="group" aria-label="Тренировочные дни">
                  {DAY_NAMES.map((d, i) => (
                    <button
                      type="button"
                      key={d}
                      aria-pressed={editor.days.includes(i)}
                      className={editor.days.includes(i) ? "active" : ""}
                      onClick={() =>
                        setEditor({
                          ...editor,
                          days: editor.days.includes(i)
                            ? editor.days.filter((x) => x !== i)
                            : [...editor.days, i].sort(),
                        })
                      }
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-grid routine-editor-preferences">
                <label>
                  Отдых, секунды
                  <ClearableNumberInput
                    key={`${editor.id}-rest`}
                    min={15}
                    max={600}
                    required
                    value={editor.restSeconds}
                    emptyValue={0}
                    zeroAsEmpty
                    onValueChange={(next) =>
                      setEditor({
                        ...editor,
                        restSeconds: next ?? 0,
                      })
                    }
                  />
                </label>
                <label>
                  Правило прогрессии
                  <Select
                    value={editor.progression}
                    onChange={(v) =>
                      setEditor({
                        ...editor,
                        progression: v as Routine["progression"],
                      })
                    }
                    options={[
                      { value: "repeat", label: "Повторять веса и повторы" },
                      { value: "double", label: "Двойная прогрессия" },
                    ]}
                  />
                </label>
              </div>
              {editor.progression === "double" ? (
                <>
                  <div className="form-grid three">
                    <label>
                      Повторы от
                      <ClearableNumberInput
                        key={`${editor.id}-repMin`}
                        min={1}
                        max={200}
                        required
                        value={editor.repMin}
                        emptyValue={0}
                        zeroAsEmpty
                        onValueChange={(next) =>
                          setEditor({
                            ...editor,
                            repMin: next ?? 0,
                          })
                        }
                      />
                    </label>
                    <label>
                      Повторы до
                      <ClearableNumberInput
                        key={`${editor.id}-repMax`}
                        min={editor.repMin || 1}
                        max={200}
                        required
                        value={editor.repMax}
                        emptyValue={0}
                        zeroAsEmpty
                        onValueChange={(next) =>
                          setEditor({
                            ...editor,
                            repMax: next ?? 0,
                          })
                        }
                      />
                    </label>
                    <label>
                      Шаг веса, кг
                      <ClearableNumberInput
                        key={`${editor.id}-incrementKg`}
                        min={0.25}
                        max={50}
                        step={0.25}
                        required
                        value={editor.incrementKg}
                        emptyValue={0}
                        zeroAsEmpty
                        onValueChange={(next) =>
                          setEditor({
                            ...editor,
                            incrementKg: next ?? 0,
                          })
                        }
                      />
                    </label>
                  </div>
                  <p className="tiny">
                    Прибавка предлагается для проверенных свободных весов, когда
                    все запланированные рабочие подходы выполнены на верхней
                    границе. Для остальных вариантов сохраняется прежний вес.
                  </p>
                </>
              ) : null}
              <div className="routine-editor-exercises">
                <div className="routine-editor-section-title">
                  <h3>Упражнения</h3>
                  <span>{editor.exercises.length} / 30</span>
                </div>
                {editor.exercises.length ? (
                  <p className="tiny routine-editor-help">Диапазон упражнения можно настроить в «Ещё».</p>
                ) : (
                  <p className="tiny routine-editor-empty">Добавь хотя бы одно упражнение, чтобы сохранить программу.</p>
                )}
                <p className="sr-only" role="status">{orderNotice}</p>
                {editor.exercises.map((entry, index) => {
                  const exercise = exerciseForEntry(entry)!,
                    spec = exercise.recording;
                  return (
                    <article
                      className="routine-editor-exercise"
                      data-editor-exercise={entry.exerciseId}
                      key={entry.exerciseId}
                    >
                      <div className="routine-editor-head">
                        <div>
                          <span className="eyebrow">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <h3 tabIndex={-1}>{entryName(entry)}</h3>
                        </div>
                        <div className="routine-order-controls">
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Заменить ${entryName(entry)}`}
                            title="Заменить упражнение"
                            onClick={() => setSwapIndex(index)}
                          >
                            <ArrowLeftRight size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            data-move={-1}
                            aria-label={`Выше: ${entryName(entry)}`}
                            title="Переместить выше"
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            data-move={1}
                            aria-label={`Ниже: ${entryName(entry)}`}
                            title="Переместить ниже"
                            disabled={index === editor.exercises.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Убрать из программы ${entryName(entry)}`}
                            onClick={() => removeExercise(index)}
                          >
                            <Trash2 size={17} />
                          </button>
                        </div>
                      </div>
                      {laidLift === entry.exerciseId ? (
                        <p className="laid-editor-note" data-testid="laid-editor-note">
                          Схема Лейда: веса и подходы считаются по неделе цикла; меняются максимумы и дни.
                          {laidPlan ? (
                            <span>
                              {" "}
                              {editorDate && editorDate !== today ? `План на ${dateLabel(editorDate)}` : "Сейчас"}:{" "}
                              {LaidDupPlan.line(laidPlan)}.
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                      <div className="routine-fields" hidden={laidLift === entry.exerciseId} aria-hidden={laidLift === entry.exerciseId ? true : undefined}>
                        <label>
                          Подходы
                          <ClearableNumberInput
                            key={`${editor.id}-${entry.exerciseId}-sets`}
                            min={1}
                            max={30}
                            required
                            value={entry.sets.length}
                            emptyValue={undefined}
                            onValueChange={(next) => {
                              if (next === undefined || next === null) return;
                              const count = Math.max(1, Math.min(30, Math.round(next)));
                              updateExercise(index, {
                                sets: Array.from(
                                  { length: count },
                                  (_, i) =>
                                    entry.sets[i] ?? {
                                      ...makeSets(
                                        1,
                                        entry.sets[0]?.weight,
                                        entry.sets[0]?.reps,
                                      )[0],
                                      ...(spec.type === "duration"
                                        ? {
                                            rir: null,
                                            durationSeconds:
                                              entry.sets[0]?.durationSeconds ??
                                              30,
                                          }
                                        : {}),
                                      ...(spec.loadMode === "assisted_bodyweight" &&
                                      entry.sets[0]?.assistanceKg !== undefined
                                        ? { assistanceKg: entry.sets[0].assistanceKg }
                                        : {}),
                                    },
                                ),
                              });
                            }}
                          />
                        </label>
                        <label>
                          {spec.type === "duration" ? "Секунды" : "Повторы"}
                          <ClearableNumberInput
                            key={`${editor.id}-${entry.exerciseId}-${spec.type === "duration" ? "duration" : "reps"}`}
                            min={1}
                            max={spec.type === "duration" ? 86400 : 200}
                            required
                            value={
                              spec.type === "duration"
                                ? entry.sets[0].durationSeconds
                                : entry.sets[0].reps
                            }
                            emptyValue={spec.type === "duration" ? undefined : 0}
                            zeroAsEmpty
                            onValueChange={(next) =>
                              updateExercise(index, {
                                sets: entry.sets.map((s) => ({
                                  ...s,
                                  ...(spec.type === "duration"
                                    ? { durationSeconds: next ?? undefined }
                                    : { reps: next ?? 0 }),
                                })),
                              })
                            }
                          />
                        </label>
                        <label>
                          {spec.loadMode === "assisted_bodyweight"
                            ? "Помощь, кг"
                            : "Вес, кг"}
                          <ClearableNumberInput
                            key={`${editor.id}-${entry.exerciseId}-${spec.loadMode === "assisted_bodyweight" ? "assistance" : "weight"}`}
                            aria-label={
                              spec.loadMode === "assisted_bodyweight"
                                ? "Помощь, кг"
                                : "Начальный вес, кг"
                            }
                            min={0}
                            max={1000}
                            step={0.5}
                            disabled={spec.loadMode === "bodyweight"}
                            value={
                              spec.loadMode === "assisted_bodyweight"
                                ? entry.sets[0].assistanceKg
                                : entry.sets[0].weight
                            }
                            emptyValue={
                              spec.loadMode === "assisted_bodyweight" ? undefined : 0
                            }
                            zeroAsEmpty={spec.loadMode !== "assisted_bodyweight"}
                            onValueChange={(next) =>
                              updateExercise(index, {
                                sets: entry.sets.map((s) => ({
                                  ...s,
                                  ...(spec.loadMode === "assisted_bodyweight"
                                    ? {
                                        assistanceKg: next ?? undefined,
                                        weight: 0,
                                      }
                                    : { weight: next ?? 0 }),
                                })),
                              })
                            }
                          />
                        </label>
                      </div>
                      <details className="routine-more" hidden={laidLift === entry.exerciseId}>
                        <summary>
                          <span>Ещё</span>
                            {spec.loadMode !== "bodyweight" && weightHints[index] && !(laidCopy && weightHints[index].source === "history" && weightHints[index].weightKg === (entry.sets.find((s) => !s.warmup)?.weight ?? 0)) ? (
                              <span className={`weight-source ${weightHints[index].source}`} data-source={weightHints[index].source}>
                                {weightHints[index].source === "history"
                                  ? `Начнёшь с веса из истории: ${fmt(weightHints[index].weightKg!)} кг`
                                  : weightHints[index].source === "plan"
                                    ? `Вес по плану: ${fmt(weightHints[index].weightKg!)} кг`
                                    : "Вес не задан — введи его или впиши в тренировке"}
                              </span>
                            ) : null}
                        </summary>
                        <div className="form-grid">
                          <label>
                            Повторы от
                            <input
                              type="number"
                              min={1}
                              max={200}
                              inputMode="numeric"
                              placeholder={String(editor.repMin)}
                              value={entry.repMin ?? ""}
                              onChange={(e) =>
                                setRepRange(index, entry, "min", e.target.value)
                              }
                            />
                          </label>
                          <label>
                            Повторы до
                            <input
                              type="number"
                              min={1}
                              max={200}
                              inputMode="numeric"
                              placeholder={String(editor.repMax)}
                              value={entry.repMax ?? ""}
                              onChange={(e) =>
                                setRepRange(index, entry, "max", e.target.value)
                              }
                            />
                          </label>
                        </div>
                        <p className="tiny">Пустые поля берут диапазон программы.</p>
                        {["machine_stack", "assisted_bodyweight"].includes(
                          spec.loadMode,
                        ) ? (
                          <label>
                            Тренажёр / блок
                            <input
                              maxLength={120}
                              value={entry.equipmentNote ?? ""}
                              onChange={(e) =>
                                updateExercise(index, {
                                  equipmentNote: e.target.value,
                                })
                              }
                              placeholder="Название или расположение машины"
                            />
                          </label>
                        ) : null}
                      </details>
                    </article>
                  );
                })}
              </div>

              <label>
                Заметки к программе
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={editor.notes}
                  onChange={(e) =>
                    setEditor({ ...editor, notes: e.target.value })
                  }
                />
              </label>
              {error ? (
                <p className="error-banner" ref={errorRef} tabIndex={-1} role="alert">
                  {error}
                </p>
              ) : null}
              {conflict ? (
                <div className="conflict-actions">
                  {conflict.current ? (
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => open(conflict.current!, editorDate ?? undefined)}
                    >
                      Загрузить актуальную версию
                    </button>
                  ) : null}
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() => {
                      if (formRef.current?.reportValidity()) void save(true);
                    }}
                  >
                    Сохранить отдельную копию
                  </button>
                </div>
              ) : null}
            </fieldset>
            <footer className="routine-editor-footer">
              {removed ? (
                <div className="routine-editor-undo" role="status">
                  <span>
                    Упражнение убрано: {entryName(removed.entry)}
                    {editor.exercises.length >= 30 ? " · Нет свободного места" : ""}
                  </span>
                  <button type="button" data-editor-undo disabled={busy || !canRestore} onClick={restoreExercise}>
                    Отменить
                  </button>
                </div>
              ) : null}
              <p className={dirty ? "is-dirty" : undefined} role="status">
                {busy ? "Сохраняем программу…" : dirty ? "Есть несохранённые правки" : editor.revision ? "Нет несохранённых правок" : "Новая программа ещё не сохранена"}
              </p>
              <div className="routine-editor-actions">
                <button
                  type="button"
                  className="button secondary"
                  aria-label="Добавить упражнение в программу"
                  disabled={busy || editor.exercises.length >= 30}
                  onClick={() => setPicker(new PickerAdditions())}
                >
                  <Plus size={17} aria-hidden="true" />
                  Добавить упражнение
                </button>
                <button className="button primary" type="submit" disabled={busy || !editor.exercises.length}>
                  <Save size={17} aria-hidden="true" />
                  {busy ? "Сохраняем…" : "Сохранить программу"}
                </button>
              </div>
            </footer>
          </form>
        </Modal>
      ) : null}
      {editor && swapIndex !== null && editor.exercises[swapIndex] && exerciseForEntry(editor.exercises[swapIndex]) ? (
        <ExerciseSwapModal
          currentExercise={exerciseForEntry(editor.exercises[swapIndex])!}
          workouts={props.workouts}
          today={today}
          personal={props.personal}
          excludeIds={editor.exercises.filter((_, i) => i !== swapIndex).map((e) => e.exerciseId)}
          requireWeighted={laidLift === editor.exercises[swapIndex].exerciseId}
          subtitle={
            laidEdited
              ? "Замена изменит этот день; чтобы заменить упражнение во всех днях цикла сразу, открой «Замены» на карточке Лейда."
              : undefined
          }
          onSwap={(nextEx) => {
            const target = editor.exercises[swapIndex];
            const isDuration = nextEx.recording.type === "duration";
            const fresh = makeExerciseEntry(nextEx.id);
            const nextEntry = {
              ...fresh,
              sets: target.sets.map((s) => ({
                ...s,
                id: crypto.randomUUID(),
                weight: 0,
                done: false,
                ...(isDuration ? { reps: 0, durationSeconds: s.durationSeconds ?? 45 } : {}),
              })),
              ...(isDuration ? {} : { repMin: target.repMin, repMax: target.repMax }),
            };
            const nextExercises = editor.exercises.map((e, i) => (i === swapIndex ? nextEntry : e));
            let nextPeriodization = editor.periodization;
            if (laidEdited) {
              const origLift = LaidDupPlan.dayLiftExerciseId(laidEdited.day, undefined, laidEdited.version);
              const currentLift = LaidDupPlan.dayLiftExerciseId(laidEdited.day, laidMergedSubs, laidEdited.version);
              if (target.exerciseId === currentLift) {
                const merged = LaidDupPlan.normalizeSubstitutions({
                  ...(laidMergedSubs ?? {}),
                  [origLift]: nextEx.id,
                });
                nextPeriodization = { ...laidEdited, ...(merged ? { substitutions: merged } : {}) };
                if (!merged) delete nextPeriodization.substitutions;
              }
            }
            setEditor({ ...editor, exercises: nextExercises, periodization: nextPeriodization });
            setRemoved((last) => last?.entry.exerciseId === nextEx.id ? null : last);
            setSwapIndex(null);
          }}
          onClose={() => setSwapIndex(null)}
        />
      ) : null}
      {picker && editor ? (
        <Modal
          title="Упражнения для программы"
          wide
          onClose={closePicker}
        >
          <Suspense fallback={<p>Открываем библиотеку…</p>}>
            <ExerciseLibrary
              picker
              accountId={props.accountId}
              personal={props.personal}
              favorites={props.favorites}
              onFavorite={props.onFavorite}
              onDetail={(id) => setInfo(exerciseById(id) ?? null)}
              selectedIds={editor.exercises.map((e) => e.exerciseId)}
              limitReached={editor.exercises.length >= 30}
              onAdd={addEditorExercise}
              undoableIds={picker.undoableIds(editor)}
              onUndoAdd={(id) => setEditor((latest) => latest && picker.undo(latest, id))}
            />
          </Suspense>
          <button
            className="button primary full-width"
            onClick={closePicker}
          >
            Готово
          </button>
        </Modal>
      ) : null}
      {info && editor ? (
        <Modal title={info.name} onClose={() => setInfo(null)}>
          <ExerciseInfo
            exercise={info}
            disabled={
              editor.exercises.some((e) => e.exerciseId === info.id) ||
              editor.exercises.length >= 30
            }
            onAdd={() => {
              addEditorExercise(info.id);
              setInfo(null);
            }}
          />
        </Modal>
      ) : null}
      {editor && askClose ? (
        <Modal title="Сохранить программу?" onClose={() => dismissClosePrompt("resume")}>
          <p>В программе «{editor.name || "без названия"}» есть несохранённые правки.</p>
          {!editor.exercises.length ? (
            <p className="tiny">Чтобы сохранить, добавь хотя бы одно упражнение.</p>
          ) : null}
          <div className="modal-actions">
            <button
              className="button primary"
              disabled={busy || !editor.exercises.length}
              onClick={() => dismissClosePrompt("submit")}
            >
              Сохранить
            </button>
            <button className="button danger" disabled={busy} onClick={closeEditor}>
              Не сохранять
            </button>
            <button className="button secondary" data-autofocus="" onClick={() => dismissClosePrompt("resume")}>
              Продолжить правку
            </button>
          </div>
        </Modal>
      ) : null}
      {deleting ? (
        <Modal
          title="Удалить программу?"
          onClose={() => {
            if (busy) return false;
            setDeleting(null);
          }}
        >
          <p>
            «{deleting.name}» исчезнет из плана. Сохранённые тренировки
            останутся.
          </p>
          {error ? (
            <p className="error-banner" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button
              type="button"
              className="button secondary"
              data-autofocus=""
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await props.onDelete(deleting);
                  setDeleting(null);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Ошибка удаления");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Удаляем…" : "Удалить программу"}
            </button>
          </div>
        </Modal>
      ) : null}
      {deletingGroup ? (
        <Modal
          title="Удалить программы разом?"
          onClose={() => {
            if (busy) return false;
            cancelGroupDeletion();
          }}
        >
          <p>
            Будут удалены {deletingGroup.title}. Вся сохранённая история тренировок останется на месте.
          </p>
          <ul className="bulk-delete-list" aria-label="Удаляемые программы">
            {deletingGroup.routines.map((r) => (
              <li key={r.id}>{r.name}</li>
            ))}
          </ul>
          {error ? (
            <p className="error-banner" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button
              type="button"
              className="button secondary"
              data-autofocus=""
              disabled={busy}
              onClick={cancelGroupDeletion}
            >
              Отмена
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const count = deletingGroup.routines.length;
                  await deleteRoutinesBatch(deletingGroup.routines);
                  setDeletingGroup(null);
                  setNotice(`Удалено программ: ${count}. История тренировок сохранена.`);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Ошибка удаления программ");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Удаляем…" : `Удалить (${deletingGroup.routines.length})`}
            </button>
          </div>
        </Modal>
      ) : null}
      {templateChoice ? (
        <Modal
          title={`Установить «${templateChoice.name}»?`}
          onClose={() => {
            if (busy) return false;
            setTemplateChoice(null);
          }}
        >
          <p>
            У тебя уже есть сохранённые программы ({props.routines.length}). Можно заменить их разом на «{templateChoice.name}» или добавить шаблон к текущим. История тренировок сохранится.
          </p>
          {error ? (
            <p className="error-banner" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={async () => {
                const chosen = templateChoice;
                setTemplateChoice(null);
                await starter(chosen.id, "replace");
              }}
            >
              Заменить текущие ({props.routines.length})
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={async () => {
                const chosen = templateChoice;
                setTemplateChoice(null);
                await starter(chosen.id, "add");
              }}
            >
              Добавить к текущим
            </button>
            <button
              type="button"
              className="button secondary"
              data-autofocus=""
              disabled={busy}
              onClick={() => setTemplateChoice(null)}
            >
              Отмена
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
