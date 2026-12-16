import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import { ArrowLeftRight, Check, RotateCcw, Sparkles } from "lucide-react";
import { DAY_NAMES } from "../domain/TrainingProgram";
import {
  LaidDupPlan,
  type LaidLift,
  type LaidSlotInfo,
  type LaidSubstitutions,
  type LaidVersion,
  type LaidWeekSlot,
} from "../domain/LaidDupPlan";
import { ExerciseAvoidStore, SubstitutionPolicy } from "../domain/SubstitutionPolicy";
import { addCalendarDays, dateLabel } from "../lib/calendar";
import { exerciseById } from "../lib/model";
import { setsWord } from "../lib/quantity";
import type { Exercise, LaidMaxes, Routine, V2TmAnchor, Workout } from "../lib/types";
import ExerciseSwapModal from "./ExerciseSwapModal";
import LaidStartReview from "./LaidStartReview";
import LaidVolumeChips from "./LaidVolumeChips";
import LaidWeekOrderEditor from "./LaidWeekOrderEditor";
import Modal from "./Modal";

type Mode = "create" | "update" | "restart";
type Props = {
  mode: Mode;
  /** Все программы: нужны, чтобы честно сказать, какие дни уже заняты. */
  routines: Routine[];
  /** Шесть программ действующего цикла (для «Обновить максимумы» и «Новый цикл»). */
  cycle?: Routine[];
  /** Лейд уже есть: окно создания сначала спрашивает, что делать. */
  existing?: boolean;
  workouts: Workout[];
  personal?: Exercise[];
  accountId?: string;
  minorMode?: boolean;
  today: string;
  onSave: (routine: Routine) => Promise<Routine>;
  onClose: () => void;
  /** Сообщение после успешного сохранения. */
  onDone: (message: string) => void;
  /** «Обновить максимумы» из окна «Создать ещё раз». */
  onSwitch?: (mode: Mode) => void;
  /** Заменить выбранные старые программы новыми (удаление старых разом после создания новых). */
  onReplaceRoutines?: (toDelete: Routine[], toCreate: Routine[]) => Promise<void>;
  /** Начальная версия при создании нового цикла (`v1` | `v2` | `v3`). */
  initialVersion?: LaidVersion;
  /** Улучшить действующий цикл до «Умного DUP v2» (одна кнопка на весь цикл). */
  onUpgradeToV2?: () => Promise<void> | void;
  /** Обновить действующий цикл до 5-дневного «DUP v3 · Hypertrophy Max». */
  onUpgradeToV3?: () => Promise<void> | void;
};

type MaxSource = V2TmAnchor["mode"];
const LIFTS: LaidLift[] = ["squat", "bench", "deadlift", "ohp"];
const LABEL: Record<LaidLift, string> = {
  squat: "1ПМ: присед",
  bench: "1ПМ: жим лёжа",
  deadlift: "1ПМ: становая",
  ohp: "1ПМ: армейский жим",
};
const LIFT_DAYS: Record<LaidLift, string> = {
  squat: "Ноги 1 · 2",
  bench: "Жим 1",
  deadlift: "Тяга 1 · 2",
  ohp: "Жим 2",
};

const SPRING_PILL = { type: "spring" as const, stiffness: 460, damping: 35 };
const SPRING_THUMB = { type: "spring" as const, stiffness: 520, damping: 32 };

/** Окно «Дэвид Лейд · DUP»: четыре максимума с заменами упражнений, компактное расписание, параметры и живой расчёт объёма. */
export default function LaidDupModal(props: Props) {
  const { mode, cycle, today } = props;
  const reduced = useReducedMotion();
  const uid = useId();
  const base = useMemo(
    () => (cycle?.length ? LaidDupPlan.cyclePeriodization(cycle) ?? cycle[0]?.periodization : undefined),
    [cycle],
  );
  const initVersion: LaidVersion = base?.version ?? props.initialVersion ?? "v1";
  const initTmFactor =
    initVersion === "v3" || initVersion === "v2"
      ? LaidDupPlan.V2_TM_FACTOR
      : LaidDupPlan.TRAINING_MAX_FACTOR;
  const sets = useMemo(() => LaidDupPlan.weeklySets(), []);
  const editedLiftsRef = useRef<Set<LaidLift>>(new Set());
  const [ask, setAsk] = useState(mode === "create" && !!props.existing);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(
    () => mode === "create" && !!props.existing,
  );
  const [v2InputModes, setV2InputModes] = useState<Partial<Record<LaidLift, MaxSource>>>({});
  const [values, setValues] = useState<Record<LaidLift, string>>(() => {
    const initialSubs = LaidDupPlan.normalizeSubstitutions(base?.substitutions);
    const initialEsts =
      mode === "create" && initVersion !== "v2"
        ? LaidDupPlan.estimates(props.workouts, today, initialSubs, initVersion)
        : null;
    return Object.fromEntries(
      LIFTS.map((l) => {
        if (base && !base.calibrationLifts?.includes(l) && !base.painFlags?.includes(l)) {
          return [l, LaidDupPlan.kg(LaidDupPlan.maxesFor(base, LaidDupPlan.weekPosition(base, LaidDupPlan.weekOf(base.startMonday, today)).week)[l])];
        }
        const est = initialEsts?.[l] ?? null;
        if (mode === "create" && est !== null) {
          return [l, LaidDupPlan.kg(LaidDupPlan.trainingMaxFrom1Rm(est, initTmFactor))];
        }
        return [l, ""];
      }),
    ) as Record<LaidLift, string>;
  });
  const [substitutions, setSubstitutions] = useState<LaidSubstitutions>(() =>
    base?.substitutions ? { ...base.substitutions } : {},
  );
  const [calibrationLifts, setCalibrationLifts] = useState<LaidLift[]>(() =>
    base?.calibrationLifts ? [...base.calibrationLifts] : [],
  );
  const [painFlags, setPainFlags] = useState<LaidLift[]>(() =>
    base?.painFlags ? [...base.painFlags] : [],
  );
  const [swapSlot, setSwapSlot] = useState<LaidSlotInfo | null>(null);
  const [appliedLift, setAppliedLift] = useState<LaidLift | null>(null);
  const [shown, setShown] = useState(false);
  const [start, setStart] = useState<"this" | "next">(() => LaidDupPlan.defaultStart(today));
  const [slots, setSlots] = useState<LaidWeekSlot[]>(() => LaidDupPlan.slotsForRhythm("3x1x3"));
  const [customOpen, setCustomOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [originalExtras, setOriginalExtras] = useState(true);
  const [v2Extras, setV2Extras] = useState(base?.extras ?? true);
  const [light, setLight] = useState(() => !!props.minorMode);
  const [version, setVersion] = useState<LaidVersion>(
    () => base?.version ?? props.initialVersion ?? "v1",
  );
  const isV3 = version === "v3";
  const isV2 = version === "v2";
  const extras = isV3 || (isV2 ? v2Extras : originalExtras);
  /** Действующий цикл уже на v2/v3: в режимах «Обновить максимумы»/«Новый цикл» переключатели больше не нужны. */
  const cycleIsV2 = base?.version === "v2";
  const cycleIsV3 = base?.version === "v3";
  const [useTrainingMax, setUseTrainingMax] = useState(
    () => mode === "create" || base?.version === "v2" || base?.version === "v3",
  );
  const [midDeload, setMidDeload] = useState(() =>
    isV3 ? true : !!base?.deloadWeeks?.includes(6),
  );
  const [rollingWeek, setRollingWeek] = useState(
    () => base?.version !== "v2" && base?.weekMode === "rolling",
  );
  const [autoEscalate, setAutoEscalate] = useState(
    () => !props.minorMode && base?.autoEscalate === true,
  );
  const avoidedIds = useMemo(
    () => (props.accountId ? new ExerciseAvoidStore(props.accountId).ids() : undefined),
    [props.accountId],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRefs = useRef<Partial<Record<LaidLift, HTMLInputElement | null>>>({});

  const activeSubs = useMemo(
    () => LaidDupPlan.normalizeSubstitutions(substitutions),
    [substitutions],
  );
  const subCount = activeSubs ? Object.keys(activeSubs).length : 0;

  const histories = useMemo(() => isV2 ? Object.fromEntries(LIFTS.map(lift => [lift,
    LaidDupPlan.v2StartHistory(props.workouts, LaidDupPlan.liftExerciseId(lift, activeSubs, "v2"), today),
  ])) as Record<LaidLift, ReturnType<typeof LaidDupPlan.v2StartHistory>> : null,
  [props.workouts, today, activeSubs, isV2]);
  const estimates = useMemo(
    () => histories ? Object.fromEntries(LIFTS.map(lift => [lift, histories[lift].estimate])) as Record<LaidLift, number | null>
      : LaidDupPlan.estimates(props.workouts, today, activeSubs, version),
    [props.workouts, today, activeSubs, version, histories],
  );
  const calWindowSince = useMemo(() => {
    const win = addCalendarDays(today, -LaidDupPlan.ESTIMATE_DAYS);
    return base?.startMonday && base.startMonday < win ? base.startMonday : win;
  }, [today, base?.startMonday]);
  const calEstimates = useMemo(
    () => isV2 ? estimates :
      Object.fromEntries(
        LIFTS.map((l) => {
          const exId = LaidDupPlan.liftExerciseId(l, activeSubs, version);
          return [l, LaidDupPlan.calibrationEstimateForLift(props.workouts, exId, calWindowSince, today)];
        }),
      ) as Record<LaidLift, number | null>,
    [props.workouts, calWindowSince, today, activeSubs, version, isV2, estimates],
  );
  const estimateFor = (lift: LaidLift) =>
    calibrationLifts.includes(lift)
      ? (calEstimates[lift] ?? estimates[lift])
      : estimates[lift];
  const estimateCount = useMemo(
    () => LIFTS.filter((l) => estimateFor(l) !== null).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [estimates, calEstimates, calibrationLifts],
  );
  const tmFactor = isV3 || isV2 ? LaidDupPlan.V2_TM_FACTOR : LaidDupPlan.TRAINING_MAX_FACTOR;
  const tmPctLabel = isV3 || isV2 ? "90 %" : "92,5 %";
  const suggestedEstimate = (est: number) =>
    isV2 ? est : useTrainingMax ? LaidDupPlan.trainingMaxFrom1Rm(est, tmFactor) : est;

  useEffect(() => {
    if (mode !== "create" || isV2) return;
    setValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const lift of LIFTS) {
        if (editedLiftsRef.current.has(lift)) continue;
        if (calibrationLifts.includes(lift) || painFlags.includes(lift)) continue;
        const est = estimates[lift] ?? calEstimates[lift];
        if (est === null) continue;
        const targetText = LaidDupPlan.kg(
          useTrainingMax ? LaidDupPlan.trainingMaxFrom1Rm(est, tmFactor) : est,
        );
        if (next[lift] !== targetText) {
          next[lift] = targetText;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [mode, estimates, calEstimates, calibrationLifts, painFlags, useTrainingMax, tmFactor, isV2]);

  const allEstimatesApplied = useMemo(
    () =>
      estimateCount > 0 &&
      LIFTS.every((l) => {
        const est = calibrationLifts.includes(l) ? (calEstimates[l] ?? estimates[l]) : estimates[l];
        if (est === null || calibrationLifts.includes(l) || painFlags.includes(l)) return true;
        if (isV2) return v2InputModes[l] === "estimated" && values[l] === LaidDupPlan.kg(est);
        const target = useTrainingMax ? LaidDupPlan.trainingMaxFrom1Rm(est, tmFactor) : est;
        return values[l] === LaidDupPlan.kg(target);
      }),
    [estimateCount, estimates, calEstimates, calibrationLifts, painFlags, values, useTrainingMax, tmFactor, isV2, v2InputModes],
  );

  const catalogSlots = useMemo(
    () => LaidDupPlan.catalogSlots(extras, activeSubs, version),
    [extras, activeSubs, version],
  );
  const liftSlots = useMemo(() => catalogSlots.filter((s) => s.role === "lift"), [catalogSlots]);
  const auxSlots = useMemo(() => catalogSlots.filter((s) => s.role !== "lift"), [catalogSlots]);

  const volumeSummary = useMemo(
    () => LaidDupPlan.weeklyMuscleVolume({ version, extras, substitutions: activeSubs }),
    [version, extras, activeSubs],
  );
  const baselineVolume = useMemo(
    () => LaidDupPlan.weeklyMuscleVolume({ version, extras }),
    [version, extras],
  );

  const rhythm = useMemo(() => LaidDupPlan.matchingRhythm(slots), [slots]);
  const weekdays = useMemo(() => LaidDupPlan.weekdaysFromSlots(slots), [slots]);
  const cycleWeekdays = useMemo(
    () => (cycle?.length ? LaidDupPlan.weekdaysFromSlots(LaidDupPlan.slotsFromCycle(cycle)) : LaidDupPlan.WEEKDAY),
    [cycle],
  );
  const checks = LIFTS.map((l) => {
    if (calibrationLifts.includes(l) || painFlags.includes(l)) {
      const parsed = LaidDupPlan.checkMax(values[l]);
      return { lift: l, value: isV2 ? base?.maxes[l] ?? 100 : parsed.value ?? 100, error: null };
    }
    const parsed = LaidDupPlan.checkMax(values[l]);
    const source = v2InputModes[l] ?? "manual";
    return { lift: l, ...parsed, value: isV2 && parsed.value !== null ? LaidDupPlan.v2TmFromAnchor({ mode: source, kg: parsed.value }) : parsed.value };

  });
  const valid = checks.every((c) => c.error === null);
  const filledCount = checks.filter((c) => c.error === null).length;
  const maxes = valid ? (Object.fromEntries(checks.map((c) => [c.lift, c.value!])) as LaidMaxes) : null;
  const v2Anchors = Object.fromEntries(LIFTS.flatMap((lift) => {
    if (!isV2 || calibrationLifts.includes(lift) || painFlags.includes(lift)) return [];
    const value = LaidDupPlan.checkMax(values[lift]).value;
    if (value === null) return [];
    return [[lift, { mode: v2InputModes[lift] ?? "manual", kg: value }]];
  })) as NonNullable<NonNullable<Routine["periodization"]>["v2TmAnchors"]>;
  const startMonday = LaidDupPlan.startMonday(today, start);
  const cycleState = useMemo(
    () => (cycle?.length ? LaidDupPlan.cycleState(cycle, props.workouts, today) : null),
    [cycle, props.workouts, today],
  );
  const position = cycleState?.position ?? null;

  const taken = useMemo(() => {
    if (mode !== "create" || replaceExisting) return [] as string[];
    const activeDays = isV3 ? [...LaidDupPlan.V3_DAYS] : [...LaidDupPlan.DAYS];
    const activeWeekdays = isV3 ? LaidDupPlan.V3_WEEKDAYS : weekdays;
    const warning = props.routines.some((r) => r.eightDayCycle)
      ? ["В календаре есть восьмидневный цикл. Его дни смещаются и могут совпасть с новым планом."] : [];
    return warning.concat(activeDays
      .sort((a, b) => activeWeekdays[a] - activeWeekdays[b])
      .flatMap((day) => {
        const weekday = activeWeekdays[day];
        const names = props.routines.filter((r) => r.days.includes(weekday)).map((r) => `«${r.name}»`);
        return names.length ? [`${DAY_NAMES[weekday]} уже занят программой ${names.join(", ")}: обе будут в плане недели.`] : [];
      }));
  }, [mode, props.routines, weekdays, replaceExisting, isV3]);

  // Neither a change of program nor a switch from 1RM to TM may reinterpret a number.
  // These drafts live only as long as this dialog; no historical journal facts are persisted.
  const versionDrafts = useRef(new Map<LaidVersion, {
    values: typeof values; edited: Set<LaidLift>; substitutions: LaidSubstitutions;
    calibrationLifts: LaidLift[]; painFlags: LaidLift[]; useTrainingMax: boolean;
  }>());
  const v2Drafts = useRef(new Map<string, { source: MaxSource; inputs: Partial<Record<MaxSource,string>>;
    calibration: boolean; pain: boolean }>());

  function changeVersion(next: LaidVersion) {
    versionDrafts.current.set(version, { values, edited: editedLiftsRef.current, substitutions,
      calibrationLifts, painFlags, useTrainingMax });
    const draft = versionDrafts.current.get(next);
    setValues(draft?.values ?? { squat: "", bench: "", deadlift: "", ohp: "" });
    editedLiftsRef.current = draft?.edited ?? new Set();
    setSubstitutions(draft?.substitutions ?? {});
    setCalibrationLifts(draft?.calibrationLifts ?? []);
    setPainFlags(draft?.painFlags ?? []);
    setUseTrainingMax(draft?.useTrainingMax ?? true);
    setAppliedLift(null);
    setShown(false);
    setVersion(next);
  }

  function rememberInput(lift: LaidLift) {
    const key = `${lift}:${LaidDupPlan.liftExerciseId(lift, activeSubs, "v2")}`;
    const source = v2InputModes[lift] ?? "manual";
    const inputs = { ...v2Drafts.current.get(key)?.inputs, [source]: values[lift] };
    v2Drafts.current.set(key, { source, inputs, calibration: calibrationLifts.includes(lift), pain: painFlags.includes(lift) });
    return inputs;
  }

  function selectSource(lift: LaidLift, source: MaxSource, fromHistory = false) {
    const cached = rememberInput(lift);
    const estimate = estimateFor(lift);
    const suggested = source === "estimated" && estimate !== null ? LaidDupPlan.kg(estimate) : "";
    const value = fromHistory ? suggested : cached[source] ?? suggested;
    editedLiftsRef.current.add(lift);
    setV2InputModes(prev => ({ ...prev, [lift]: source }));
    setValues(prev => ({ ...prev, [lift]: value }));
    if (fromHistory) setCalibrationLifts(prev => prev.filter(l => l !== lift));
  }

  function applySubstitution(originalId: string, nextId: string | null) {
    setSubstitutions((prev) => {
      const next = { ...prev };
      if (!nextId || nextId === originalId) {
        delete next[originalId];
      } else {
        next[originalId] = nextId;
      }
      return next;
    });
    const lift = LIFTS.find((l) => LaidDupPlan.baseLiftExerciseId(l, version) === originalId);
    if (lift) {
      if (isV2) {
        const id = nextId || originalId;
        rememberInput(lift);
        const draft = v2Drafts.current.get(`${lift}:${id}`);
        const source = draft?.source ?? "manual";
        const calibration = draft?.calibration ?? (id !== originalId && LaidDupPlan.v2AnchorEstimate(props.workouts, id, today) === null);
        editedLiftsRef.current.add(lift);
        setV2InputModes(prev => ({ ...prev, [lift]: source }));
        setValues(prev => ({ ...prev, [lift]: draft?.inputs[source] ?? "" }));
        setCalibrationLifts(prev => calibration ? [...new Set([...prev, lift])] : prev.filter(l => l !== lift));
        setPainFlags(prev => draft?.pain ? [...new Set([...prev, lift])] : prev.filter(l => l !== lift));
        return;
      }
      if (!nextId || nextId === originalId) {
        setCalibrationLifts((prev) => prev.filter((l) => l !== lift));
      } else {
        const ownSessions = LaidDupPlan.sessionsForExercise(props.workouts, nextId);
        const compat = SubstitutionPolicy.classify(exerciseById(originalId), exerciseById(nextId), {
          hasOwnHistory: ownSessions >= 2,
          painFlag: painFlags.includes(lift),
        });
        if (compat.prescriptionMode !== "percent_1rm") {
          setCalibrationLifts((prev) => (prev.includes(lift) ? prev : [...prev, lift]));
        }
      }
    }
  }

  function toggleCalibration(lift: LaidLift) {
    const wasCalibrating = calibrationLifts.includes(lift);
    setCalibrationLifts((prev) =>
      prev.includes(lift) ? prev.filter((l) => l !== lift) : [...prev, lift],
    );
    if (!isV2 && wasCalibrating && !values[lift].trim()) {
      const est = calEstimates[lift] ?? estimates[lift];
      const fallback = est !== null ? suggestedEstimate(est) : base?.maxes[lift] ?? null;
      if (fallback !== null) {
        setValues((prev) => ({ ...prev, [lift]: LaidDupPlan.kg(fallback) }));
      }
    }
  }

  function togglePainFlag(lift: LaidLift) {
    setPainFlags((prev) =>
      prev.includes(lift) ? prev.filter((l) => l !== lift) : [...prev, lift],
    );
  }

  function applyAllEstimates() {
    if (isV2) {
      for (const lift of LIFTS) {
        if (!calibrationLifts.includes(lift) && !painFlags.includes(lift) && estimateFor(lift) !== null) {
          selectSource(lift, "estimated", true);
        }
      }
      return;
    }
    setValues((prev) => {
      const next = { ...prev };
      for (const lift of LIFTS) {
        const est = estimateFor(lift);
        if (est !== null) {
          editedLiftsRef.current.add(lift);
          next[lift] = LaidDupPlan.kg(suggestedEstimate(est));
        }
      }
      return next;
    });
  }

  async function submit() {
    setShown(true);
    if (!maxes) {
      const firstInvalid = checks.find((c) => c.error !== null);
      if (firstInvalid) inputRefs.current[firstInvalid.lift]?.focus();
      return;
    }
    setBusy(true);
    setError("");
    let saved = 0;
    try {
      if (mode === "create") {
        const createdRoutines = LaidDupPlan.routines({
          version,
          maxes,
          extras,
          light: isV3 || isV2 ? true : light,
          startMonday,
          weekdays: isV3 ? LaidDupPlan.V3_WEEKDAYS : weekdays,
          substitutions: activeSubs,
          calibrationLifts,
          painFlags,
          autoEscalate: !props.minorMode && autoEscalate,
          v2TmAnchors: isV2 ? v2Anchors : undefined,
          weekMode: isV3 ? (rollingWeek ? "rolling" : "calendar") : isV2 ? "calendar" : rollingWeek ? "rolling" : "calendar",
          deloadWeeks: isV3 ? [LaidDupPlan.V3_DELOAD_WEEK] : isV2 ? [LaidDupPlan.V2_DELOAD_WEEK] : midDeload ? [6] : undefined,
        });
        if (replaceExisting && props.routines.length > 0 && props.onReplaceRoutines) {
          await props.onReplaceRoutines(props.routines, createdRoutines);
          saved = createdRoutines.length;
        } else {
          for (const r of createdRoutines) {
            await props.onSave(r);
            saved++;
          }
        }
        const restDay = LaidDupPlan.restWeekday(slots);
        const daysLabel =
          rhythm === "6x1"
            ? "Пн–Сб"
            : rhythm === "3x1x3"
              ? "Пн–Ср и Пт–Вс (отдых Чт)"
              : restDay !== null
                ? `свой порядок (выходной ${DAY_NAMES[restDay]})`
                : "свой порядок";
        const subText = subCount > 0 ? ` Замен упражнений: ${subCount}.` : "";
        const replaceText =
          replaceExisting && props.routines.length > 0 ? " Прежние программы заменены." : "";
        props.onDone(
          isV3
            ? `DUP v3 (Hypertrophy Max) создан: 5 дней (Пн–Ср, Пт–Сб), ${volumeSummary.totalSets} рабочих подходов в неделю, разгрузка на 6-й.${subText}${replaceText}`
            : isV2
              ? `Умный DUP v2 создан: 6 дней (${daysLabel}), ${volumeSummary.totalSets} рабочих подходов в неделю, разгрузка на 7-й.${subText}${replaceText}`
              : `Программа Лейда создана: шесть дней, ${daysLabel}.${subText}${replaceText} Расписание — в «Программах».`,
        );
      } else {
        const week = position ? position.week : 0;
        const restartId = mode === "restart" ? crypto.randomUUID() : "";
        const nextCal = calibrationLifts.length ? [...new Set(calibrationLifts)] : undefined;
        const nextPain = painFlags.length ? [...new Set(painFlags)] : undefined;
        for (const r of cycle ?? []) {
          const p = r.periodization!;
          const baseNext =
            mode === "restart"
              ? { ...p, startMonday, maxes, maxesFromWeek: 0, earlier: undefined, v2TmStages: undefined, v2TmResetWeeks: undefined,
                  ...(cycleIsV2 ? { v2TmAnchors: v2Anchors, cycleId: restartId } : {}) }
              : cycleIsV2
                ? LaidDupPlan.v2ManualMaxes(p, maxes, week, LIFTS.filter((lift) => editedLiftsRef.current.has(lift) ||
                    LaidDupPlan.liftExerciseId(lift, p.substitutions, "v2") !== LaidDupPlan.liftExerciseId(lift, activeSubs, "v2")), v2Anchors)
                : LaidDupPlan.withMaxes(p, maxes, position && !position.beforeStart ? week : 0);
          const next = {
            ...baseNext,
            ...(activeSubs ? { substitutions: activeSubs } : {}),
            ...(nextCal ? { calibrationLifts: nextCal } : {}),
            ...(nextPain ? { painFlags: nextPain } : {}),
          };
          if (!activeSubs) delete next.substitutions;
          if (mode === "restart") {
            if (cycleIsV3) next.deloadWeeks = [LaidDupPlan.V3_DELOAD_WEEK];
            else if (cycleIsV2) next.deloadWeeks = [LaidDupPlan.V2_DELOAD_WEEK];
            else if (midDeload) next.deloadWeeks = [6];
            else delete next.deloadWeeks;
          }
          if (cycleIsV2) {
            delete next.weekMode;
            next.autoEscalate = !props.minorMode && autoEscalate;
          } else {
            if (rollingWeek) next.weekMode = "rolling";
            else delete next.weekMode;
            if (!props.minorMode && autoEscalate) next.autoEscalate = true;
            else delete next.autoEscalate;
          }
          if (!nextCal) delete next.calibrationLifts;
          if (!nextPain) delete next.painFlags;
          await props.onSave({ ...r, periodization: next });
          saved++;
        }
        props.onDone(
          mode === "restart"
            ? `Новый цикл начинается ${dateLabel(startMonday)}: максимумы обновлены.`
            : position && !position.beforeStart
              ? `Максимумы обновлены: новые веса — с недели ${cycleIsV2 && base ? LaidDupPlan.rawWeekStart(base, week) + 1 : week + 1}, прошлые недели не меняются.`
              : "Максимумы обновлены.",
        );
      }
      props.onClose();
    } catch (e) {
      const expectedCount = mode === "create" ? (isV3 ? 5 : 6) : (cycle?.length ?? 6);
      setError(
        (e instanceof Error ? e.message : "Не удалось сохранить") +
          (saved ? ` Уже сохранено программ: ${saved} из ${expectedCount} — проверь список и повтори.` : ""),
      );
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "create" ? "Дэвид Лейд · DUP" : mode === "restart" ? "Новый цикл Лейда" : "Обновить максимумы";

  if (ask)
    return (
      <Modal title={title} onClose={props.onClose}>
        <m.div
          className="laid-modal"
          initial={reduced ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          <p className="laid-lead">
            Программа Лейда уже есть. Можно обновить её максимумы, заменить текущий цикл новым (все 6 дней разом) или добавить ещё один цикл.
          </p>
          <div className="laid-actions">
            <button type="button" className="button primary" onClick={() => props.onSwitch?.("update")}>
              Обновить максимумы
            </button>
            {props.onReplaceRoutines ? (
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setReplaceExisting(true);
                  setAsk(false);
                }}
              >
                Заменить текущий цикл
              </button>
            ) : null}
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setReplaceExisting(false);
                setAsk(false);
              }}
            >
              Добавить ещё один
            </button>
          </div>
        </m.div>
      </Modal>
    );

  const previewWeek = mode === "update" && position && !position.beforeStart ? position.week : 0;
  const previewWave = Math.floor(previewWeek / 3) + 1;
  const swapCurrentEx = swapSlot ? exerciseById(swapSlot.resolvedId) ?? exerciseById(swapSlot.originalId) : null;
  const swapOriginalEx = swapSlot ? exerciseById(swapSlot.originalId) : undefined;
  const swapExcludeIds = swapSlot
    ? LaidDupPlan.conflictingIdsForSubstitution(swapSlot.originalId, extras, activeSubs, version)
    : [];

  return (
    <>
      <Modal title={title} wide onClose={() => (busy ? false : props.onClose())}>
        <form
          className="product-form laid-modal laid-modal-v2"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={busy}>
            {/* Compact program summary header */}
            <div className="laid-hero-strip">
              <div className="laid-hero-pills" aria-label="Параметры цикла">
                <span className="laid-pill">
                  {isV3 || cycleIsV3
                    ? "6 нед. (5+1 · разгрузка)"
                    : isV2 || cycleIsV2 || (midDeload && mode === "create") || (base?.deloadWeeks?.length ?? 0) > 0
                      ? `${LaidDupPlan.totalWeeks(mode === "create" ? { version, deloadWeeks: isV2 || midDeload ? [LaidDupPlan.V2_DELOAD_WEEK] : undefined } : base)} недель (с разгрузкой)`
                      : "9 недель"}
                </span>
                <span className="laid-pill">{isV3 ? "5 дней/нед · PPL+UL" : "6 дней/нед"}</span>
                <span className="laid-pill">{isV3 ? "Dynamic Wave H/S + RIR Ramp" : "3 волны DUP"}</span>
                {mode === "create" && rollingWeek && !isV3 && !isV2 ? (
                  <span className="laid-pill is-accent">Плавающая неделя</span>
                ) : null}
                {isV2 && autoEscalate && !props.minorMode ? (
                  <span className="laid-pill is-accent">Автоадаптация ТМ включена</span>
                ) : null}
                {mode === "create" ? (
                  <span className="laid-pill">{volumeSummary.totalSets} подх./нед</span>
                ) : null}
                {isV3 && !subCount ? <span className="laid-pill is-accent">8 сетов сред. дельты</span> : null}
                {subCount > 0 ? (
                  <span className="laid-pill is-accent">Замен: {subCount}</span>
                ) : null}
              </div>
              <p className="laid-lead">
                {isV3
                  ? "DUP v3 · Hypertrophy & Strength Max: 5 дней (PPL + Upper/Lower), тяжёлый подход и два облегчённых, активная разгрузка на 6-й неделе."
                  : isV2
                    ? "Умный DUP v2: проценты считаются от ТМ. Укажи готовый ТМ или выбери 1ПМ — тогда возьмём 90 % от него."
                    : `1ПМ — максимум на одно повторение; вводи осторожный тренировочный максимум (92,5 % от 1ПМ). ${LaidDupPlan.LOAD_NOTICE}`}
              </p>
              {(() => {
                const v3On = mode === "create" ? isV3 : cycleIsV3;
                const canToggleV3 = mode === "create";
                const canUpgradeV3 = mode !== "create" && !cycleIsV3 && Boolean(props.onUpgradeToV3);
                if (!canToggleV3 && !canUpgradeV3 && !v3On) return null;
                return (
                  <div className={`laid-v2-banner${v3On ? " is-active" : ""}`}>
                    <div className="laid-v2-banner-head">
                      <div className="laid-v2-banner-copy">
                        <span className="laid-v2-eyebrow">
                          <Sparkles size={13} aria-hidden="true" />
                          {v3On ? "DUP v3 · Hypertrophy & Strength Max" : "Новое поколение · v3"}
                        </span>
                        <strong>
                          {v3On
                            ? "5-дневный гибрид · 14 сетов на грудь и 8 на сред. дельту"
                            : "Перейти на David Laid DUP v3 (Hypertrophy Max)"}
                        </strong>
                        <small>
                          {v3On
                            ? "Три дня подряд в начале недели, затем верх и низ тела в пятницу и субботу. Подсобные упражнения объединены в пары."
                            : "Пять занятий в неделю. Два выходных: четверг и воскресенье. Разгрузка на шестой неделе."}
                        </small>
                      </div>
                      {canToggleV3 || canUpgradeV3 ? (
                        <button
                          type="button"
                          className={`button ${v3On ? "secondary" : "primary"} laid-v2-toggle-btn`}
                          aria-pressed={canToggleV3 ? isV3 : v3On}
                          disabled={busy}
                          onClick={() => {
                            if (!canToggleV3) {
                              void (async () => {
                                setBusy(true);
                                try {
                                  await props.onUpgradeToV3?.();
                                  props.onClose();
                                } finally {
                                  setBusy(false);
                                }
                              })();
                              return;
                            }
                            const next: LaidVersion = isV3 ? "v2" : "v3";
                            changeVersion(next);
                            setSlots(next === "v3" ? LaidDupPlan.slotsForV3() : LaidDupPlan.slotsForRhythm("3x1x3"));
                            setLight(true);
                            setMidDeload(true);
                            setRollingWeek(false);
                            setAutoEscalate(false);
                          }}
                        >
                          {canToggleV3 ? (isV3 ? "Переключить на v2" : "Выбрать DUP v3") : "Обновить до DUP v3"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
              {!isV3 && !cycleIsV3 && (() => {
                // В режимах «Обновить максимумы»/«Новый цикл» версия цикла не правится этим окном:
                // действующий цикл улучшается целиком через onUpgradeToV2 (одна кнопка на весь цикл).
                const v2On = mode === "create" ? isV2 : cycleIsV2;
                const canToggle = mode === "create";
                const canUpgrade = mode !== "create" && !cycleIsV2;
                return (
                  <div className={`laid-v2-banner${v2On ? " is-active" : ""}`}>
                    <div className="laid-v2-banner-head">
                      <div className="laid-v2-banner-copy">
                        <span className="laid-v2-eyebrow">
                          <Sparkles size={13} aria-hidden="true" />
                          {v2On ? "Умный DUP v2 · Три волны" : "Другой вариант цикла"}
                        </span>
                        <strong>
                          {v2On
                            ? "Шесть тренировок в неделю"
                            : "Умный DUP v2: три волны"}
                        </strong>
                        <small>
                          {v2On
                            ? "Недели меняются по календарю, даже при пропуске. После перерыва можно начать с меньшего веса."
                            : "Шесть тренировок в неделю, тяга с трэп-грифом и тяга с упором грудью. Без одиночных повторов."}
                        </small>
                      </div>
                      {canToggle || canUpgrade ? (
                        <button
                          type="button"
                          className={`button ${v2On ? "secondary" : "primary"} laid-v2-toggle-btn`}
                          aria-pressed={canToggle ? isV2 : v2On}
                          disabled={busy}
                          onClick={() => {
                            if (!canToggle) {
                              void (async () => {
                                setBusy(true);
                                try {
                                  await props.onUpgradeToV2?.();
                                  props.onClose();
                                } finally {
                                  setBusy(false);
                                }
                              })();
                              return;
                            }
                            const next: LaidVersion = isV2 ? "v1" : "v2";
                            changeVersion(next);
                            if (next === "v2") {
                              setSlots(LaidDupPlan.slotsForRhythm("3x1x3"));
                              setLight(true);
                              setMidDeload(true);
                              setRollingWeek(false);
                              setAutoEscalate(false);
                            } else {
                              setLight(!!props.minorMode);
                              setMidDeload(false);
                              setRollingWeek(false);
                              setAutoEscalate(false);
                            }
                          }}
                        >
                          {canToggle ? (isV2 ? "Вернуться к оригиналу" : "Улучшить программу") : "Улучшить программу"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
              {props.minorMode ? (
                <p className="tiny laid-deload-hint">
                  Включён безопасный режим (до 18 лет): облегчённый формат без синглов 95–97,5 % включён по умолчанию, автоэскалация 1ПМ отключена. Рекомендуется контроль техники с тренером.
                </p>
              ) : null}
              {mode === "restart" && !isV2 && !isV3 ? <p className="tiny laid-deload-hint">{LaidDupPlan.DELOAD_NOTICE}</p> : null}
            </div>

            {/* Section 1: 1RM Inputs with inline lift replacement */}
            <section className="laid-section" aria-labelledby={`${uid}-maxes-title`}>
              <div className="laid-section-head">
                <div className="laid-section-title-group">
                  <h3 id={`${uid}-maxes-title`} className="laid-section-title">
                    {isV2 || useTrainingMax ? "Тренировочные максимумы (ТМ)" : "Рабочие максимумы (1ПМ)"}
                  </h3>
                  <span className="laid-section-counter" aria-live="polite">
                    {filledCount}/4
                  </span>
                </div>
                <div className="laid-section-head-actions">
                  {!isV2 && estimateCount > 0 ? (
                    <button
                      type="button"
                      aria-pressed={useTrainingMax}
                      className={`laid-mode-chip${useTrainingMax ? " active" : ""}`}
                      title={`Считать по ${tmPctLabel} от расчётного 1ПМ, чтобы не словить перетрен в волнах 2–3`}
                      onClick={() => setUseTrainingMax((v) => !v)}
                    >
                      {useTrainingMax ? `ТМ ${tmPctLabel} · вкл` : "100 % от 1ПМ"}
                    </button>
                  ) : null}
                  {estimateCount >= 2 && !allEstimatesApplied ? (
                    <button type="button" className="laid-fill-all-btn" onClick={applyAllEstimates}>
                      <Sparkles size={13} aria-hidden="true" />
                      <span>{isV2 ? "Заполнить из истории" : useTrainingMax ? `Заполнить ТМ (${tmPctLabel})` : "Заполнить из истории"}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="laid-fields">
                {LIFTS.map((lift, i) => {
                  const c = checks[i];
                  const estimate = estimateFor(lift);
                  const targetEst = estimate !== null ? suggestedEstimate(estimate) : null;
                  const message = shown && c.error ? c.error : "";
                  const isApplied = appliedLift === lift && targetEst !== null && values[lift] === LaidDupPlan.kg(targetEst);
                  const origId = LaidDupPlan.baseLiftExerciseId(lift, version);
                  const resolvedId = LaidDupPlan.liftExerciseId(lift, activeSubs, version);
                  const isReplaced = resolvedId !== origId;
                  const resolvedDef = exerciseById(resolvedId);
                  const origDef = exerciseById(origId);
                  const isCalibrating = calibrationLifts.includes(lift);
                  const isPain = painFlags.includes(lift);
                  const ownSessions = isReplaced ? LaidDupPlan.sessionsForExercise(props.workouts, resolvedId) : 2;
                  const compat = isReplaced
                    ? SubstitutionPolicy.classify(origDef, resolvedDef, { hasOwnHistory: ownSessions >= 2, painFlag: isPain })
                    : null;
                  const inputId = `${uid}-lift-${lift}`;
                  const noteId = `${uid}-note-${lift}`;
                  const unitText = resolvedDef?.recording.loadMode === "per_implement" ? "кг · 1 гант." : "кг";
                  const source = v2InputModes[lift] ?? "manual";
                  const v2Name = isReplaced ? resolvedDef?.name ?? resolvedId
                    : lift === "deadlift" ? "тяга трэп-грифа" : LaidDupPlan.LIFT_LABEL[lift];
                  const matchingSlot = liftSlots.find((s) => s.lift === lift);

                  return (
                    <div
                      data-lift={lift}
                      className={`laid-field${message ? " has-error" : ""}${c.value ? " is-valid" : ""}${isReplaced ? " is-replaced" : ""}`}
                      key={lift}
                    >
                      <div className="laid-field-top">
                        <label htmlFor={inputId} className="laid-field-label">
                          <span className="laid-field-name">
                            {isV2 ? `${isCalibrating || isPain ? "RIR" : source === "manual" ? "ТМ" : "1ПМ"}: ${v2Name}`
                              : isV3
                              ? lift === "ohp"
                                ? "ТМ: наклонный жим 30°"
                                : lift === "deadlift"
                                  ? "ТМ: трэп-гриф (RDL ~75%)"
                                  : LABEL[lift]
                              : LABEL[lift]}
                          </span>
                          <small className="laid-field-tag">
                            {isV3
                              ? lift === "squat"
                                ? "Ноги A"
                                : lift === "bench"
                                  ? "Жим A"
                                  : lift === "deadlift"
                                    ? "Тяга A · Низ B"
                                    : "Верх B"
                              : LIFT_DAYS[lift]}
                          </small>
                        </label>
                        {mode === "create" && matchingSlot ? (
                          <button
                            type="button"
                            className={`laid-lift-swap-btn${isReplaced ? " active" : ""}`}
                            aria-label={`Заменить упражнение: ${resolvedDef?.name ?? LaidDupPlan.LIFT_LABEL[lift]}`}
                            title={isReplaced ? "Изменить замену" : "Заменить упражнение (например, при травме)"}
                            onClick={() => setSwapSlot(matchingSlot)}
                          >
                            <ArrowLeftRight size={14} aria-hidden="true" />
                            <span>{isReplaced ? "Замена" : "Заменить"}</span>
                          </button>
                        ) : null}
                      </div>

                      {isReplaced ? (
                        <div className="laid-replaced-banner">
                          <div className="laid-replaced-copy">
                            <span className="laid-replaced-name">{resolvedDef?.name ?? resolvedId}</span>
                            {compat ? (
                              <small className={`laid-compat-tag class-${compat.subClass.toLowerCase()}`}>
                                {compat.badge}
                              </small>
                            ) : null}
                          </div>
                          {mode === "create" ? (
                            <button
                              type="button"
                              className="laid-inline-reset"
                              aria-label={`Вернуть ${LaidDupPlan.LIFT_LABEL[lift]}`}
                              onClick={() => applySubstitution(origId, null)}
                            >
                              <RotateCcw size={12} aria-hidden="true" />
                              <span>Вернуть</span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}

                      {isV2 && !isCalibrating && !isPain && (
                        <select aria-label={`Источник максимума: ${v2Name}`} value={source}
                          onChange={(e) => {
                            const input = e.target.value;
                            if (input === "manual" || input === "tested" || input === "estimated") selectSource(lift, input);
                          }}>
                          <option value="manual">Ввожу готовый ТМ</option><option value="tested">Ввожу известный 1ПМ</option><option value="estimated">Расчётный 1ПМ</option>
                        </select>
                      )}
                      <span className="laid-input">
                        <input
                          id={inputId}
                          ref={(node) => {
                            inputRefs.current[lift] = node;
                          }}
                          inputMode="decimal"
                          enterKeyHint={i < LIFTS.length - 1 ? "next" : "done"}
                          autoComplete="off"
                          aria-invalid={message ? true : undefined}
                          aria-describedby={noteId}
                          data-autofocus={i === 0 ? "" : undefined}
                          placeholder={isCalibrating || isPain ? "Калибровка по RIR" : "0"}
                          disabled={isCalibrating || isPain}
                          value={isCalibrating || isPain ? "" : values[lift]}
                          onChange={(e) => {
                            editedLiftsRef.current.add(lift);
                            setValues({ ...values, [lift]: e.target.value });
                          }}
                        />
                        <span className="laid-unit" aria-hidden="true">
                          {isCalibrating || isPain ? "RIR" : unitText}
                        </span>
                      </span>

                      <div id={noteId} className="laid-field-note">
                        <AnimatePresence initial={false}>
                          {message ? (
                            <m.p
                              key="err"
                              className="laid-error"
                              role="alert"
                              initial={reduced ? false : { opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.16 }}
                            >
                              {message}
                            </m.p>
                          ) : null}
                        </AnimatePresence>
                        {histories && !isPain ? (
                          <LaidStartReview key={resolvedId} lift={lift} source={source} history={histories[lift]}
                            current={isCalibrating ? null : c.value} calibrating={isCalibrating}
                            applied={source === "estimated" && !isCalibrating && estimate !== null && values[lift] === LaidDupPlan.kg(estimate)}
                            calendar={mode === "update" ? undefined : { startMonday, today,
                              weekdays: mode === "create" ? weekdays : cycleWeekdays, substitutions: activeSubs, accountId: props.accountId }}
                            onApply={() => selectSource(lift, "estimated", true)} />
                        ) : estimate !== null && targetEst !== null && !isPain ? (
                          <div className="laid-estimate-row">
                            <m.button
                              type="button"
                              className={`laid-estimate${isApplied ? " applied" : ""}`}
                              whileTap={reduced ? undefined : { scale: 0.97 }}
                              onClick={() => {
                                if (isCalibrating) {
                                  setCalibrationLifts((prev) => prev.filter((l) => l !== lift));
                                }
                                editedLiftsRef.current.add(lift);
                                setValues({ ...values, [lift]: LaidDupPlan.kg(targetEst) });
                                setAppliedLift(lift);
                              }}
                            >
                              {isApplied && !isCalibrating ? <Check size={13} aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
                              <span>
                                {isCalibrating
                                  ? useTrainingMax
                                    ? `По истории: ТМ ${tmPctLabel} ≈ ${LaidDupPlan.kg(targetEst)} кг (1ПМ ${LaidDupPlan.kg(estimate)}) — включить % DUP`
                                    : `по истории ≈ ${LaidDupPlan.kg(estimate)} кг — включить % DUP`
                                  : useTrainingMax
                                    ? `ТМ ${tmPctLabel} ≈ ${LaidDupPlan.kg(targetEst)} кг (1ПМ ${LaidDupPlan.kg(estimate)})`
                                    : `по истории ≈ ${LaidDupPlan.kg(estimate)} кг (Эпли)`}
                              </span>
                            </m.button>
                            <small className="laid-estimate-window">
                              {LaidDupPlan.windowText(LaidDupPlan.ESTIMATE_DAYS)}
                            </small>
                          </div>
                        ) : null}
                        <div className="laid-lift-mode-row">
                          <button
                            type="button"
                            aria-pressed={isCalibrating}
                            className={`laid-mode-chip${isCalibrating ? " active" : ""}`}
                            onClick={() => toggleCalibration(lift)}
                          >
                            {isCalibrating ? "Калибровка по RIR: вкл" : "Не знаю 1ПМ"}
                          </button>
                          {isReplaced || isPain || mode !== "create" ? (
                            <button
                              type="button"
                              aria-pressed={isPain}
                              className={`laid-mode-chip is-pain${isPain ? " active" : ""}`}
                              onClick={() => togglePainFlag(lift)}
                            >
                              {isPain ? "Щадяще (боль)" : "Травма / боль"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 2: Unified Schedule Card */}
            {mode !== "update" ? (
              <section className="laid-section laid-card-surface" aria-labelledby={`${uid}-schedule-title`}>
                <h3 id={`${uid}-schedule-title`} className="laid-section-title">
                  Расписание
                </h3>

                <div className="laid-group" role="group" aria-label="Неделя 1 начинается">
                  <p className="laid-subcaption">Неделя 1 начинается</p>
                  <div className="laid-choice">
                    {(["this", "next"] as const).map((which) => {
                      const active = start === which;
                      return (
                        <button
                          type="button"
                          key={which}
                          aria-pressed={active}
                          className={active ? "active" : ""}
                          onClick={() => setStart(which)}
                        >
                          {active ? (
                            <m.span
                              layoutId="laid-start-pill"
                              className="laid-choice-pill"
                              aria-hidden="true"
                              transition={reduced ? { duration: 0 } : SPRING_PILL}
                            />
                          ) : null}
                          <span className="laid-choice-body">
                            <span>{which === "this" ? "с понедельника этой недели" : "со следующего понедельника"}</span>
                            <small>{dateLabel(LaidDupPlan.startMonday(today, which))}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {mode === "create" && !isV3 ? (
                  <div className="laid-group" role="group" aria-label="Ритм недели">
                    <p className="laid-subcaption">Распределение дней отдыха</p>
                    <div className="laid-choice">
                      {(
                        [
                          {
                            id: "3x1x3" as const,
                            label: "3 + 1 + 3 · выходной Чт (рекомендуется)",
                            sub: "Перерыв перед вторым днём ног",
                          },
                          {
                            id: "6x1" as const,
                            label: "Пн–Сб подряд · выходной Вс",
                            sub: "Классика без паузы внутри недели",
                          },
                        ] as const
                      ).map((opt) => {
                        const active = rhythm === opt.id;
                        return (
                          <button
                            type="button"
                            key={opt.id}
                            aria-pressed={active}
                            className={active ? "active" : ""}
                            onClick={() => setSlots(LaidDupPlan.slotsForRhythm(opt.id))}
                          >
                            {active ? (
                              <m.span
                                layoutId="laid-rhythm-pill"
                                className="laid-choice-pill"
                                aria-hidden="true"
                                transition={reduced ? { duration: 0 } : SPRING_PILL}
                              />
                            ) : null}
                            <span className="laid-choice-body">
                              <span>{opt.label}</span>
                              <small>{opt.sub}</small>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <details
                      className="laid-disclosure laid-custom-order"
                      open={customOpen}
                      onToggle={(e) => setCustomOpen(e.currentTarget.open)}
                    >
                      <summary>
                        <span>Настроить порядок дней по неделе</span>
                        {rhythm === "custom" ? <span className="laid-custom-badge">Свой порядок</span> : null}
                      </summary>
                      <div className="laid-custom-order-body">
                        {customOpen ? (
                          <LaidWeekOrderEditor slots={slots} onChange={setSlots} showPresets={false} disabled={busy} />
                        ) : null}
                      </div>
                    </details>
                  </div>
                ) : null}

                <p className="tiny laid-quiet-note">
                  Недели считаются от понедельника; дни до старта пропущенными не считаются.
                </p>
              </section>
            ) : (
              <p className="tiny laid-quiet-note">
                {position && !position.beforeStart
                  ? `Новые максимумы действуют с недели ${position.week + 1} (текущей); пройденные недели остаются на прежних числах.`
                  : "Цикл ещё не начался: новые максимумы действуют с первой недели."}
              </p>
            )}

            {/* Section 3: Program Options (clean 1-button DUP v2 summary or minimal original toggles) */}
            {mode === "create" ? (
              <>
                {isV3 || isV2 ? (
                  <section className="laid-section laid-settings-card laid-v2-summary-card" aria-labelledby={`${uid}-opts-title`}>
                    <div className="laid-v2-summary-head">
                      <h3 id={`${uid}-opts-title`} className="laid-section-title">
                        {isV3 ? "Что внутри «DUP v3 · Hypertrophy Max»" : "Что внутри «Умного DUP v2»"}
                      </h3>
                      <span className="laid-v2-pill">
                        {isV3 ? `${volumeSummary.totalSets} подх. · 5 дней · 5+1` : `${volumeSummary.totalSets} подх. · 6 дней`}
                      </span>
                    </div>
                    {isV2 && (
                      <div className="laid-switches-grouped">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={extras}
                          className="laid-switch laid-switch-row"
                          onClick={() => {
                            // Discard only hidden substitutions so they cannot alias an active slot.
                            if (extras) setSubstitutions((prev) => {
                              const next = { ...prev };
                              for (const s of auxSlots) if (s.role === "added") delete next[s.originalId];
                              return next;
                            });
                            setV2Extras(!extras);
                          }}
                        >
                          <span className="laid-switch-text">
                            Икры и пресс
                            <small>В базовом варианте блока: 12 подходов на икры и 8 на пресс.</small>
                            <small aria-live="polite">Итого за неделю: {volumeSummary.totalSets} {setsWord(volumeSummary.totalSets)}.</small>
                          </span>
                          <span className="laid-switch-control" aria-hidden="true">
                            <span className="laid-switch-state">{extras ? "Вкл" : "Выкл"}</span>
                            <span className="laid-switch-track">
                              <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                            </span>
                          </span>
                        </button>
                      </div>
                    )}
                    <ul className="laid-v2-bullets">
                      {(isV3 ? LaidDupPlan.V3_SUMMARY_BULLETS : LaidDupPlan.V2_SUMMARY_BULLETS).map((item) => (
                        <li key={item.title}>
                          <Check size={14} aria-hidden="true" />
                          <span>
                            <b>{item.title}:</b> {item.detail}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {props.routines.length > 0 && props.onReplaceRoutines ? (
                      <div className="laid-switches-grouped" style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={replaceExisting}
                          className="laid-switch laid-switch-row"
                          onClick={() => setReplaceExisting(!replaceExisting)}
                        >
                          <span className="laid-switch-text">
                            Заменить текущие программы ({props.routines.length})
                            <small>
                              {replaceExisting
                                ? "Старые программы удалятся разом, история тренировок останется."
                                : `Текущие программы останутся, к ним добавятся ${isV3 ? "5 дней DUP v3" : "6 дней DUP v2"}.`}
                            </small>
                          </span>
                          <span className="laid-switch-control" aria-hidden="true">
                            <span className="laid-switch-state">{replaceExisting ? "Заменить" : "Добавить"}</span>
                            <span className="laid-switch-track">
                              <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                            </span>
                          </span>
                        </button>
                      </div>
                    ) : null}
                  </section>
                ) : (
                  <section className="laid-section laid-settings-card" aria-labelledby={`${uid}-opts-title`}>
                    <h3 id={`${uid}-opts-title`} className="laid-section-title">
                      Параметры оригинала
                    </h3>
                    <div className="laid-switches-grouped">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={extras}
                        className="laid-switch laid-switch-row"
                        onClick={() => setOriginalExtras(!extras)}
                      >
                        <span className="laid-switch-text">
                          Добавить к оригиналу: задняя дельта, отведения, икры, пресс
                          <small>
                            {extras
                              ? `+${sets.added} ${setsWord(sets.added)} в неделю (${sets.base + sets.added} всего); добавленное помечено.`
                              : `Без добавок: ${sets.base} ${setsWord(sets.base)} в неделю.`}
                          </small>
                        </span>
                        <span className="laid-switch-control" aria-hidden="true">
                          <span className="laid-switch-state">{extras ? "Вкл" : "Выкл"}</span>
                          <span className="laid-switch-track">
                            <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={light}
                        className="laid-switch laid-switch-row"
                        onClick={() => setLight(!light)}
                      >
                        <span className="laid-switch-text">
                          Облегчённо: вместо одного повторения — три
                          <small>Синглы (95–97,5 %) → тройки (90–92,5 %), двойки тяги → 4 × 4.</small>
                        </span>
                        <span className="laid-switch-control" aria-hidden="true">
                          <span className="laid-switch-state">{light ? "Вкл" : "Выкл"}</span>
                          <span className="laid-switch-track">
                            <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                          </span>
                        </span>
                      </button>

                      {props.routines.length > 0 && props.onReplaceRoutines ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={replaceExisting}
                          className="laid-switch laid-switch-row"
                          onClick={() => setReplaceExisting(!replaceExisting)}
                        >
                          <span className="laid-switch-text">
                            Заменить текущие программы ({props.routines.length})
                            <small>
                              {replaceExisting
                                ? "Старые программы удалятся разом, история тренировок останется."
                                : "Текущие программы останутся, к ним добавятся 6 дней Лейда."}
                            </small>
                          </span>
                          <span className="laid-switch-control" aria-hidden="true">
                            <span className="laid-switch-state">{replaceExisting ? "Заменить" : "Добавить"}</span>
                            <span className="laid-switch-track">
                              <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                            </span>
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </section>
                )}

                {/* Section 4: Exercise Substitutions Disclosure (injuries / gym adaptation) */}
                <details
                  className="laid-disclosure laid-subs-disclosure"
                  open={subsOpen}
                  onToggle={(e) => setSubsOpen(e.currentTarget.open)}
                >
                  <summary>
                    <span className="laid-disclosure-label">
                      <span>Заменить упражнения на весь цикл</span>
                      <small>Подбери варианты под оборудование и сравни объём по мышцам</small>
                    </span>
                    <span className={`laid-custom-badge${subCount > 0 ? " is-filled" : ""}`}>
                      {subCount > 0 ? `Замен: ${subCount}` : isV3 ? "Все 5 дней" : "Все 6 дней"}
                    </span>
                  </summary>
                  {subsOpen ? (
                    <div className="laid-subs-body">
                      <div className="laid-volume-strip" aria-label="Плановый объём цикла">
                      <div className="laid-volume-strip-head">
                        <span>Плановый объём в неделю</span>
                        <span className="laid-volume-axial">
                          Осевые упражнения: <b>{volumeSummary.axialSets}</b> подх.
                          {volumeSummary.axialSets !== baselineVolume.axialSets ? (
                            <small>
                              {" "}
                              ({volumeSummary.axialSets - baselineVolume.axialSets > 0 ? "+" : ""}
                              {volumeSummary.axialSets - baselineVolume.axialSets})
                            </small>
                          ) : null}
                        </span>
                      </div>
                      <LaidVolumeChips volume={volumeSummary} baseline={baselineVolume} />
                    </div>

                    <div className="laid-subs-group">
                      <p className="laid-subcaption">Базовые движения (волновая периодизация DUP)</p>
                      <ul className="laid-subs-list">
                        {liftSlots.map((slot) => {
                          const origName = exerciseById(slot.originalId)?.name ?? slot.originalId;
                          const curName = exerciseById(slot.resolvedId)?.name ?? slot.resolvedId;
                          return (
                            <li key={slot.originalId} className={`laid-subs-item${slot.replaced ? " is-replaced" : ""}`}>
                              <div className="laid-subs-item-info">
                                <b>{curName}</b>
                                <small>
                                  {slot.days.map((d) => LaidDupPlan.SHORT[d]).join(" · ")} · {slot.weeklySets} подх./нед
                                  {slot.replaced ? ` · вместо «${origName}»` : ""}
                                </small>
                              </div>
                              <div className="laid-subs-item-actions">
                                {slot.replaced ? (
                                  <button
                                    type="button"
                                    className="laid-subs-reset-btn"
                                    aria-label={`Вернуть ${origName}`}
                                    onClick={() => applySubstitution(slot.originalId, null)}
                                  >
                                    <RotateCcw size={14} aria-hidden="true" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="laid-subs-swap-btn"
                                  onClick={() => setSwapSlot(slot)}
                                >
                                  <ArrowLeftRight size={14} aria-hidden="true" />
                                  <span>Заменить</span>
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="laid-subs-group">
                      <p className="laid-subcaption">Подсобные упражнения</p>
                      <ul className="laid-subs-list">
                        {auxSlots.map((slot) => {
                          const origName = exerciseById(slot.originalId)?.name ?? slot.originalId;
                          const curName = exerciseById(slot.resolvedId)?.name ?? slot.resolvedId;
                          return (
                            <li key={slot.originalId} className={`laid-subs-item${slot.replaced ? " is-replaced" : ""}`}>
                              <div className="laid-subs-item-info">
                                <b>{curName}</b>
                                <small>
                                  {slot.days.map((d) => LaidDupPlan.SHORT[d]).join(" · ")} · {slot.weeklySets} подх./нед
                                  {slot.role === "wave-aux" ? " · волна повт." : ""}
                                  {slot.replaced ? ` · вместо «${origName}»` : ""}
                                </small>
                              </div>
                              <div className="laid-subs-item-actions">
                                {slot.replaced ? (
                                  <button
                                    type="button"
                                    className="laid-subs-reset-btn"
                                    aria-label={`Вернуть ${origName}`}
                                    onClick={() => applySubstitution(slot.originalId, null)}
                                  >
                                    <RotateCcw size={14} aria-hidden="true" />
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="laid-subs-swap-btn"
                                  onClick={() => setSwapSlot(slot)}
                                >
                                  <ArrowLeftRight size={14} aria-hidden="true" />
                                  <span>Заменить</span>
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                  ) : null}
                </details>

                <AnimatePresence initial={false}>
                  {taken.length ? (
                    <m.ul
                      className="laid-taken"
                      aria-label="Занятые дни"
                      initial={reduced ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                    >
                      {taken.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </m.ul>
                  ) : null}
                </AnimatePresence>
              </>
            ) : cycleIsV2 || cycleIsV3 ? null : (
              <details className="laid-disclosure laid-update-opts" open={mode === "restart"}>
                <summary>
                  <span className="laid-disclosure-label">
                    <span>Дополнительные параметры цикла</span>
                    <small>
                      {rollingWeek ? "Плавающая неделя" : "Календарные недели"}
                      {!props.minorMode ? (autoEscalate ? " · авто +5 %" : " · 1ПМ вручную") : ""}
                    </small>
                  </span>
                </summary>
                <div className="laid-switches-grouped laid-update-opts-body">
                  {mode === "restart" ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={midDeload}
                      className="laid-switch laid-switch-row"
                      onClick={() => setMidDeload(!midDeload)}
                    >
                      <span className="laid-switch-text">
                        Разгрузка после волны 2 (неделя 7)
                        <small>Вставляет разгрузочную неделю (55–65 %, половина подходов, RIR 3–4).</small>
                      </span>
                      <span className="laid-switch-control" aria-hidden="true">
                        <span className="laid-switch-state">{midDeload ? "Вкл" : "Выкл"}</span>
                        <span className="laid-switch-track">
                          <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                        </span>
                      </span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rollingWeek}
                    className="laid-switch laid-switch-row"
                    onClick={() => setRollingWeek(!rollingWeek)}
                  >
                    <span className="laid-switch-text">
                      Плавающая неделя (по факту 6 тренировок)
                      <small>
                        Новая неделя DUP начинается после выполнения 6 тренировок цикла — пропуск дня не «сжигает» волну.
                      </small>
                    </span>
                    <span className="laid-switch-control" aria-hidden="true">
                      <span className="laid-switch-state">{rollingWeek ? "Вкл" : "Выкл"}</span>
                      <span className="laid-switch-track">
                        <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                      </span>
                    </span>
                  </button>
                  {!props.minorMode ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoEscalate}
                      className="laid-switch laid-switch-row"
                      onClick={() => setAutoEscalate(!autoEscalate)}
                    >
                      <span className="laid-switch-text">
                        Автоповышение 1ПМ внутри цикла (+5 %)
                        <small>
                          {autoEscalate
                            ? "Веса волн растут автоматически при росте расчётного 1ПМ на ≥5 %."
                            : "Выкл: при росте 1ПМ появится подсказка с кнопкой, без скрытых изменений."}
                        </small>
                      </span>
                      <span className="laid-switch-control" aria-hidden="true">
                        <span className="laid-switch-state">{autoEscalate ? "Вкл" : "Выкл"}</span>
                        <span className="laid-switch-track">
                          <m.span className="laid-switch-thumb" layout transition={reduced ? { duration: 0 } : SPRING_THUMB} />
                        </span>
                      </span>
                    </button>
                  ) : null}
                </div>
              </details>
            )}

            {isV2 && !props.minorMode && (
              <label className="laid-switch-row">
                <input type="checkbox" checked={autoEscalate} onChange={(event) => setAutoEscalate(event.target.checked)} />
                <span>Автокоррекция ТМ после двух сопоставимых топ-сетов <small>Отметь разминку, запусти замер паузы и запиши фактический RIR. Без галочки — только предложение. Без силового дня в паре прибавку всегда подтверждаешь сам.</small></span>
              </label>
            )}

            {/* Section 5: Compact Preview */}
            <AnimatePresence initial={false}>
              {maxes ? (
                <m.div
                  key="preview"
                  className="laid-preview"
                  aria-label={`Неделя ${previewWeek + 1} по этим максимумам`}
                  initial={reduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.22 }}
                >
                  <div className="laid-preview-head">
                    <p className="field-caption">
                      {isV3 || cycleIsV3
                        ? `Неделя ${previewWeek + 1} из 6 · Dynamic Wave DUP v3`
                        : `Неделя ${previewWeek + 1} по этим максимумам · волна ${previewWave}`}
                    </p>
                    <span className="laid-preview-meta">
                      {isV3 || cycleIsV3
                        ? "отдых: база 2,5–3,5 мин · суперсеты 60–75 с"
                        : "отдых: база 3–5 мин · подсобка 1–3 мин"}
                    </span>
                  </div>
                  <ul className="laid-preview-grid">
                    {(() => {
                      const effVersion = mode === "create" ? version : base?.version;
                      const previewDays = effVersion === "v3" ? [...LaidDupPlan.V3_DAYS] : [...LaidDupPlan.DAYS];
                      const previewWeekdays =
                        mode === "create"
                          ? effVersion === "v3"
                            ? LaidDupPlan.V3_WEEKDAYS
                            : weekdays
                          : cycleWeekdays;
                      return previewDays
                        .sort((a, b) => previewWeekdays[a] - previewWeekdays[b])
                        .map((day) => {
                          const plan = LaidDupPlan.day(day, previewWeek, maxes, {
                            version: effVersion,
                            light: mode === "create" ? (isV3 || isV2 ? true : light) : (base?.light ?? false),
                            substitutions: activeSubs,
                            calibrationLifts,
                            painFlags,
                            deloadWeeks:
                              mode === "create"
                                ? isV3
                                  ? [LaidDupPlan.V3_DELOAD_WEEK]
                                  : isV2
                                    ? [LaidDupPlan.V2_DELOAD_WEEK]
                                    : midDeload
                                      ? [6]
                                      : undefined
                                : base?.deloadWeeks,
                            accountId: props.accountId,
                          });
                          const weekday = previewWeekdays[day];
                          const replacedLiftName =
                            plan.liftExerciseId !== plan.originalLiftExerciseId
                              ? exerciseById(plan.liftExerciseId)?.name
                              : null;
                          return (
                            <li key={day}>
                              <span className="laid-preview-day">
                                <b>{LaidDupPlan.dayShort(day, effVersion)}</b>
                                <small>{DAY_NAMES[weekday]}</small>
                              </span>
                              <span className="laid-preview-detail">
                                {replacedLiftName ? <small className="laid-preview-sub-lift">{replacedLiftName}</small> : null}
                                <span className="laid-preview-line">{LaidDupPlan.line(plan)}</span>
                              </span>
                            </li>
                          );
                        });
                    })()}
                  </ul>
                </m.div>
              ) : null}
            </AnimatePresence>

            {!isV2 && !isV3 && <p className="tiny laid-quiet-note">{LaidDupPlan.NOTICE}</p>}
            {error ? (
              <p className="error-banner" role="alert">
                {error}
              </p>
            ) : null}

            <div className="laid-actions laid-sticky-footer">
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Сохраняем…" : mode === "create" ? "Создать программу" : mode === "restart" ? "Начать новый цикл" : "Обновить максимумы"}
              </button>
              <button type="button" className="button secondary" onClick={props.onClose} disabled={busy}>
                Отмена
              </button>
            </div>
          </fieldset>
        </form>
      </Modal>

      {swapSlot && swapCurrentEx ? (
        <ExerciseSwapModal
          title={swapSlot.role === "lift" ? "Заменить базовое движение" : "Заменить упражнение в цикле"}
          subtitle={`Замена применится на всех ${isV3 || cycleIsV3 ? LaidDupPlan.V3_WEEKS : isV2 || cycleIsV2 || midDeload ? 10 : 9} неделях цикла (${swapSlot.days.map((d) => LaidDupPlan.dayShort(d, version)).join(" · ")}). Объём по мышцам и периодизация пересчитаются автоматически.`}
          currentExercise={swapCurrentEx}
          originalExercise={swapOriginalEx}
          showCompatibilityFor={swapSlot.role === "lift" ? swapOriginalEx : undefined}
          workouts={props.workouts}
          today={today}
          personal={props.personal}
          avoidedIds={avoidedIds}
          excludeIds={swapExcludeIds}
          requireWeighted={swapSlot.role === "lift"}
          onSwap={(nextEx) => applySubstitution(swapSlot.originalId, nextEx.id)}
          onReset={() => applySubstitution(swapSlot.originalId, null)}
          onClose={() => setSwapSlot(null)}
        />
      ) : null}
    </>
  );
}
