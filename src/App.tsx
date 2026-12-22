import { profilePath, profileId } from "./features/navigation/profileRoute";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import {
  CalendarDays,
  Download,
  Dumbbell,
  Info,
  Sparkles,
  X,
} from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import {
  DEFAULT_SETTINGS,
  addCalendarDays,
  browserTimeZone,
  demoWorkouts,
  differentTimeZones,
  entryName,
  exerciseCatalog,
  localDate,
  makeExerciseEntry,
  makeWorkout,
  muscleLoad,
  repeatWorkout,
  weekStart,
  type Exercise,
  type Muscle,
  type ProductData,
  type Routine,
  type Settings,
  type Workout,
} from "./lib/model";
import { BodyweightProvider } from "./state/BodyweightContext";
import { useBodyweight } from "./state/bodyweightStore";
import { useLiveRoom } from "./lib/liveRoomContext";
import { useLiveBroadcast } from "./lib/useLiveBroadcast";
import { useDraftTabs } from "./lib/useDraftTabs";
import { useLiveClock } from "./lib/useNow";
import { usePowerSaver } from "./device/powerSaver";
import { useAndroidWidget } from "./hooks/useAndroidWidget";
import { useHistoryNavigation } from "./hooks/useHistoryNavigation";
import { useJournalExport } from "./hooks/useJournalExport";
import { usePendingWorkouts } from "./hooks/usePendingWorkouts";
import { usePreferencesSync } from "./hooks/usePreferencesSync";
import { useFriendPresence } from "./hooks/useFriendPresence";
import { useRestNotifications } from "./hooks/useRestNotifications";
import { useLockScreenSets } from "./hooks/useLockScreenSets";
import { useTrainingTools } from "./lib/webmcp";
import { offlineSnapshot } from "./lib/offlineSnapshot";
import { OfflineMutationQueue } from "./lib/offlineMutationQueue";
import { acknowledgeRoomInvite, pendingRoomInvite } from "./lib/invite";
import { LiveFinished } from "./lib/liveFinished";
import { quantity } from "./lib/quantity";
import {
  DRAFT_KEY,
  checkpointDraft,
  elapsedMs,
  newDraft,
  readDraft,
  type Draft,
} from "./lib/draft";
import type { AccountProfile } from "./lib/account";
import type { InstallableRelease } from "./device/release";
import { api, ApiError } from "./services/ApiClient";
import { productService } from "./services/ProductService";
import { importService } from "./services/ImportService";
import { friendsApi } from "./services/FriendsApi";
import { BodyMass } from "./domain/BodyMass";
import { BackdatedWorkout } from "./domain/BackdatedWorkout";
import { DeloadEngine } from "./domain/DeloadEngine";
import { DeloadHint } from "./domain/DeloadHint";
import { DeloadPlan, type DeloadPlanRecord } from "./domain/DeloadPlan";
import { ImportUndo, type ImportRecord } from "./domain/ImportUndo";
import { ImportUndoMessage } from "./domain/ImportUndoMessage";
import { GymInventoryStore } from "./domain/GymInventory";
import { LaidDupPlan, LAID_WEEKS, type LaidAutoUpdate } from "./domain/LaidDupPlan";
import { inferEnergyAndBodyweight } from "./domain/SmartCoach";
import { LiveBroadcastPolicy, LiveStateBuilder } from "./domain/LiveSession";
import { TimeZoneChoices } from "./domain/TimeZoneChoices";
import { MuscleCoverage } from "./domain/MuscleCoverage";
import { PendingWorkouts, type PendingDecision } from "./domain/PendingWorkouts";
import PendingConflictModal from "./components/PendingConflictModal";
import { SupplementsStore, type SupplementsState } from "./domain/Supplements";
import { TrainingCalendar, calendarWeekday, type ScheduledTraining } from "./domain/TrainingCalendar";
import { DAY_NAMES, TrainingProgram } from "./domain/TrainingProgram";
import { AnalyticsFacts } from "./domain/AnalyticsFacts";
import { WorkoutIdleClock } from "./domain/WorkoutIdleClock";
import { IdleClockReview } from "./components/workout/IdleClockReview";
import { WorkoutSession } from "./domain/WorkoutSession";
import { PickerAdditions } from "./domain/PickerAdditions";
import { WorkoutInput } from "./domain/WorkoutInput";
import TodayDashboard from "./components/TodayDashboard";
import SessionCard from "./components/SessionCard";
import TabErrorBoundary from "./components/TabErrorBoundary";
import {
  AppModals,
  AthletePage,
  ExerciseLibrary,
  FriendsScreen,
  HistoryScreen,
  ProgramsScreen,
  ProgressScreen,
  SupplementsScreen,
  WorkoutView,
} from "./components/chunks";
import type { ProgressTab } from "./features/progress/ProgressScreen";
import {
  AppOverlays,
  AppSidebar,
  AppTopbar,
  type ProductView,
} from "./features/navigation/AppChrome";
import type { AppModalId } from "./features/modals/AppModals";

const onDevice = import.meta.env.MODE === "device";

type AppProps = {
  account: AccountProfile;
  onAccountChange: (p: AccountProfile) => void;
  onLogout: () => void;
};

export default function App(props: AppProps) {
  return (
    <BodyweightProvider accountId={props.account.id} timeZone={props.account.timeZone}>
      <JournalApp {...props} />
    </BodyweightProvider>
  );
}

function JournalApp({ account, onAccountChange, onLogout }: AppProps) {
  GymInventoryStore.setActiveAccount(account.id);
  const weights = useBodyweight();
  const draftKey = `tyaga-draft-account:${account.id}`;
  const live = useLiveRoom();
  const [roomInvite, setRoomInvite] = useState(pendingRoomInvite);
  useEffect(() => {
    if (roomInvite) acknowledgeRoomInvite(roomInvite);
  }, [roomInvite]);
  const [athleteId, setAthleteId] = useState(() => profileId(location.pathname));
  const [view, setView] = useState<ProductView>(() =>
    athleteId ? "profile" :
    roomInvite || new URLSearchParams(location.search).has("friend") ? "friends" : "overview",
  );
  const [product, setProduct] = useState<ProductData>({
    routines: [],
    customExercises: [],
    favorites: [],
  });
  const [personalEditor, setPersonalEditor] = useState<Exercise | undefined>();
  const [personalInitialName, setPersonalInitialName] = useState<string | undefined>();
  const [personalAddToWorkout, setPersonalAddToWorkout] = useState(false);
  const [initialRoutine, setInitialRoutine] = useState<Routine | null>(null);
  const pendingFavorites = useRef(new Set<string>());
  const [importBusy, setImportBusy] = useState(false);
  const [stored, setWorkouts] = useState<Workout[]>([]);
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULT_SETTINGS, timeZone: account.timeZone }));
  useEffect(() => {
    weights.setTimeZone(settings.timeZone ?? account.timeZone);
  }, [weights, settings.timeZone, account.timeZone]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [demo, setDemo] = useState(false);
  const [offlineData, setOfflineData] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(draftKey));
  const releasedDraftId = useLiveBroadcast(draft, draftKey);

  const systemMotion = useReducedMotion();
  const reduceMotion = usePowerSaver() || systemMotion;
  const enter = (delay: number) =>
    reduceMotion
      ? {}
      : {
          initial: { opacity: 0.82, y: 4 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.2,
            delay: Math.min(delay, 0.08),
            ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
          },
        };

  const [legacyDraft, setLegacyDraft] = useState(() => readDraft(DRAFT_KEY));
  const [conflict, setConflict] = useState<{ current: Workout | null } | null>(null);
  const [mapping, setMapping] = useState<"recorded" | "current">("recorded");
  const [progressTab, setProgressTab] = useState<ProgressTab>("analytics");
  const [supplements, setSupplements] = useState<SupplementsState>(() =>
    SupplementsStore.load(account.id),
  );
  useEffect(() => {
    GymInventoryStore.setActiveAccount(account.id);
    setSupplements(SupplementsStore.load(account.id));
  }, [account.id]);
  const updateSupplements = useCallback(
    (next: SupplementsState) => {
      setSupplements(next);
      if (!SupplementsStore.save(account.id, next)) {
        setNotice({ text: "Не удалось сохранить план добавок на этом устройстве", tone: "warn" });
      }
    },
    [account.id],
  );

  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "warn" }>({
    text: "",
    tone: "ok",
  });
  const toast = notice.text;
  const setToast = (text: string) => setNotice({ text, tone: "ok" });
  const warn = (text: string) => setNotice({ text, tone: "warn" });
  const [modal, setModal] = useState<AppModalId>(null);
  const [detailSelection, setDetailSelection] = useState<{ workout: Workout; sourceSetId?: string } | null>(null);
  const detail = detailSelection?.workout ?? null;
  const setDetail = useCallback((workout: Workout | null) => setDetailSelection(workout ? { workout } : null), []);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const [progressPick, setProgressExercise] = useState<string | null>(null);

  const pending = usePendingWorkouts(
    account.id,
    (saved) =>
      setWorkouts((ws) =>
        [saved, ...ws.filter((w) => w.id !== saved.id)].sort((a, b) =>
          b.date.localeCompare(a.date),
        ),
      ),
    (text) => setNotice({ text, tone: "ok" }),
  );
  const [pendingConflictKey, setPendingConflictKey] = useState<string | null>(null);
  const conflicts = pending.items.filter((i) => i.conflict);
  const selectedConflict = conflicts.find((i) => i.conflict?.copyId === pendingConflictKey);
  const sendable = pending.items.filter((i) => !i.conflict);
  const pendingError = sendable.find((i) => i.error)?.error ?? "";
  const resolvePending = (choice: PendingDecision) => {
    if (!selectedConflict?.conflict) return "stale";
    const result = pending.queue.resolve(selectedConflict, choice);
    if (result === "failed") return result;
    pending.sync();
    if (result === "stale") { warn("Эта правка уже изменилась в другом окне."); return result; }
    const id = selectedConflict.workout.id;
    const current = selectedConflict.conflict.current;
    const reconcile = (rows: Workout[]) => {
      const existing = rows.find((w) => w.id === id);
      if (current && existing && (existing.revision ?? 0) > (current.revision ?? 0)) return rows;
      const others = rows.filter((w) => w.id !== id);
      return current ? [current, ...others].sort((a, b) => b.date.localeCompare(a.date)) : others;
    };
    setWorkouts(reconcile);
    const snapshot = offlineSnapshot.data(account.id);
    if (snapshot) offlineSnapshot.saveData(account.id, { ...snapshot, workouts: reconcile(snapshot.workouts) });
    if (choice === "copy") {
      setToast("Копия сохранена на устройстве и ждёт отправки.");
      void pending.flush();
    } else setToast(current ? "Оставлена версия сервера." : "Запись оставлена удалённой.");
    return result;
  };
  const mutationQueue = useMemo(() => new OfflineMutationQueue(account.id), [account.id]);
  const [queuedMutations, setQueuedMutations] = useState(() => mutationQueue.read().length);
  const hasLoadedRef = useRef(false);
  const loadRef = useRef<(signal?: AbortSignal, options?: { background?: boolean }) => Promise<void>>(async () => {});
  const flushMutations = useCallback(async () => {
    const res = await mutationQueue.flush((path, method, body, meta) =>
      api(path, method, body, undefined, meta?.opId ? { "X-Tyaga-Op-Id": meta.opId } : undefined),
    );
    setQueuedMutations(res.remaining);
    if (res.storageError) {
      setNotice({ text: "Не удалось обновить офлайн-очередь на устройстве", tone: "warn" });
    } else if (res.conflicts > 0) {
      setNotice({ text: "Часть офлайн-изменений конфликтует с сервером — обновляем журнал", tone: "warn" });
      void loadRef.current(undefined, { background: true });
    } else if (res.failed > 0) {
      setNotice({
        text: res.dropped[0]?.message || "Часть офлайн-изменений не удалось применить",
        tone: "warn",
      });
    } else if (res.sent > 0) {
      setNotice({ text: "Офлайн-изменения синхронизированы", tone: "ok" });
    }
    return res;
  }, [mutationQueue]);
  const workouts = useMemo(
    () => PendingWorkouts.merge(stored, pending.items),
    [stored, pending.items],
  );
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // The service worker caches chunks for offline use. Import them only on demand:
  // eager imports also parse every screen and attach its CSS to the current page.
  const importUndo = useMemo(
    () =>
      new ImportUndo(typeof localStorage === "undefined" ? null : localStorage, account.id),
    [account.id],
  );
  const [lastImport, setLastImport] = useState<ImportRecord | null>(() => importUndo.read());
  const [lastImportRun, setLastImportRun] = useState<{
    runId: string;
    at: string;
    total: number;
    activeCount: number;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ runId: string; total: number } | null>(null);
  const [undoAsk, setUndoAsk] = useState(false);
  const [lastNoop, setLastNoop] = useState<{ at: string; kind: "import" | "restore" } | null>(null);
  const [muscleFilter, setMuscleFilter] = useState<Muscle | "all">("all");
  const [startMarking, setStartMarking] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [settingsDraft, setSettingsDraft] = useState<Settings>(DEFAULT_SETTINGS);
  const [exerciseDetail, setExerciseDetail] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal, options?: { background?: boolean }) => {
      const background = options?.background ?? hasLoadedRef.current;
      if (!background) setLoading(true);
      setLoadError("");
      try {
        const [data, productData] = await Promise.all([
          api<{ workouts: Workout[]; settings: Settings }>("/api/data", "GET", undefined, signal),
          productService.read(signal),
        ]);
        if (signal?.aborted) return;
        hasLoadedRef.current = true;
        exerciseCatalog.register([
          ...productData.customExercises,
          ...(productData.favoriteDefinitions ?? []),
          ...data.workouts.flatMap((w) =>
            w.exercises.flatMap((e) => (e.externalDefinition ? [e.externalDefinition] : [])),
          ),
        ]);
        setProduct(productData);
        setWorkouts(data.workouts);
        importService
          .runs()
          .then((result) => {
            setLastImportRun(result.runs[0] ?? null);
            setPendingImport(
              result.pending?.[0]
                ? { runId: result.pending[0].runId, total: result.pending[0].total }
                : null,
            );
          })
          .catch(() => {
            setLastImportRun(null);
            setPendingImport(null);
          });
        const calendarSettings = { ...data.settings, timeZone: data.settings.timeZone ?? account.timeZone ?? browserTimeZone() };
        setSettings(calendarSettings);
        setDemo(false);
        setOfflineData(false);
        offlineSnapshot.saveData(account.id, {
          workouts: data.workouts,
          settings: calendarSettings,
          product: productData,
        });
      } catch (e) {
        if (!signal?.aborted && e instanceof Error && e.name !== "AbortError") {
          const copy = e instanceof ApiError ? null : offlineSnapshot.data(account.id);
          if (copy) {
            hasLoadedRef.current = true;
            exerciseCatalog.register([
              ...copy.product.customExercises,
              ...(copy.product.favoriteDefinitions ?? []),
              ...copy.workouts.flatMap((w) =>
                w.exercises.flatMap((x) => (x.externalDefinition ? [x.externalDefinition] : [])),
              ),
            ]);
            setProduct(copy.product);
            setWorkouts(copy.workouts);
            setSettings({ ...copy.settings, timeZone: copy.settings.timeZone ?? account.timeZone ?? browserTimeZone() });
            setDemo(false);
            setOfflineData(true);
          } else {
            setLoadError(onDevice && !(e instanceof ApiError)
              ? "Не удалось загрузить журнал с телефона. Повтори загрузку. Не очищай данные приложения."
              : e.message);
          }
        }
      } finally {
        if (!signal?.aborted && !background) setLoading(false);
      }
    },
    [account.id, account.timeZone],
  );
  loadRef.current = load;

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!offlineData || onDevice) return;
    const back = () => void load();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [offlineData, load]);

  const flushPending = pending.flush;
  useEffect(() => {
    if (!loading && !offlineData && !demo) {
      void flushPending();
      void flushMutations();
    }
  }, [loading, offlineData, demo, flushPending, flushMutations]);
  useEffect(() => {
    const onOnline = () => {
      void flushMutations();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flushMutations]);

  useEffect(() => {
    if (loading || loadError || demo || offlineData) return;
    offlineSnapshot.saveData(account.id, { workouts: stored, settings, product });
  }, [loading, loadError, demo, offlineData, stored, settings, product, account.id]);

  const [update, setUpdate] = useState<InstallableRelease | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<number | null>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const installingUpdate = useRef(false);
  useEffect(() => {
    if (import.meta.env.MODE !== "device") return;
    let active = true;
    let stop: (() => void) | undefined;
    void import("./device/appUpdate").then((m) => {
      if (active) stop = m.watchForUpdate(setUpdate);
    }).catch(() => {});
    return () => {
      active = false;
      stop?.();
    };
  }, []);

  const installUpdate = () => {
    if (import.meta.env.MODE !== "device" || !update || installingUpdate.current) return;
    installingUpdate.current = true;
    setUpdateProgress(0);
    void import("./device/appUpdate")
      .then((m) => m.installUpdate(update, setUpdateProgress))
      .catch((e) => warn(e instanceof Error ? e.message : "Не удалось установить обновление"))
      .finally(() => {
        installingUpdate.current = false;
        setUpdateProgress(null);
      });
  };

  useEffect(() => {
    const reload = () => void load(undefined, { background: true });
    window.addEventListener("tyaga:synced", reload);
    return () => window.removeEventListener("tyaga:synced", reload);
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  const demoData = useMemo(
    () => demo ? demoWorkouts(new Date(), settings.timeZone) : null,
    [demo, settings.timeZone],
  );
  const displayed = demoData ?? workouts;
  const liveNow = useLiveClock();
  const today = localDate(liveNow, settings.timeZone);
  const currentWeekStart = weekStart(liveNow, settings.timeZone);
  const currentWindow = useMemo(() => ({ from: currentWeekStart, through: today, mapping }), [currentWeekStart, today, mapping]);
  const familyKey = useMemo(
    () =>
      `${exerciseCatalog.adoptFamilies(product.customExercises)}:${product.customExercises.map((e) => e.id).join("|")}`,
    [product.customExercises],
  );
  const needsCatalog = view === "library" || modal === "picker";
  const catalogGaps = useMemo(
    () => needsCatalog ? MuscleCoverage.catalogGaps(displayed, { timeZone: settings.timeZone }) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [needsCatalog, displayed, settings.timeZone, familyKey],
  );
  const currentLoads = useMemo(
    () => muscleLoad(displayed, settings, currentWindow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayed, settings, currentWindow, familyKey],
  );
  const realLoads = useMemo(
    () => demo ? muscleLoad(workouts, settings, currentWindow) : currentLoads,
    [workouts, settings, currentWindow, demo, currentLoads],
  );
  const deloadStore = useMemo(() => new DeloadPlan(undefined, account.id), [account.id]);
  const [deload, setDeload] = useState<DeloadPlanRecord | null>(null);
  useEffect(() => setDeload(deloadStore.read(today)), [deloadStore, today]);
  usePreferencesSync(account.id, (current) => {
    setSupplements(current.supplements);
    setDeload(deloadStore.read(today));
  });

  const timeZone = settings.timeZone ?? account.timeZone ?? browserTimeZone();
  const deviceZone = browserTimeZone();
  const zoneMismatch = useMemo(() => differentTimeZones(timeZone, deviceZone), [timeZone, deviceZone]);
  const laidAutoBusy = useRef(false);
  useEffect(() => {
    if (loading || demo || offlineData || laidAutoBusy.current) return;
    const cycles = LaidDupPlan.cycles(product.routines);
    if (!cycles.length) return;
    const { energyStatus } = inferEnergyAndBodyweight(account.id, today, timeZone);
    const due: {
      cycle: Routine[];
      nextRoutines: Routine[];
      notices: string[];
    }[] = [];
    for (const cycle of cycles) {
      const p = LaidDupPlan.cyclePeriodization(cycle);
      // DUP v2 can gather calibrated estimates independently; changing TM without a tap is opt-in.
      if (!p || (!p.autoEscalate && p.version !== "v2")) continue;
      let workingCycle = cycle;
      const notices: string[] = [];
      let changed = false;

      const v2Frozen = p.version === "v2" && (cycle.some((r) => r.id === draft?.workout.routineId) || !!deload && deload.until >= today ||
        LaidDupPlan.cycleReturnState(cycle, workouts, today).plan.active);
      if (!settings.minorMode && !v2Frozen && p.calibrationLifts?.length) {
        const readyCal = LaidDupPlan.calibrationReady(p, workouts, today);
        if (readyCal.length > 0) {
          const st = LaidDupPlan.cycleState(workingCycle, workouts, today);
          const calWeek = st.position.beforeStart
            ? 0
            : Math.min(LAID_WEEKS - 1, st.position.week + (st.isCurrentDeload ? 1 : 0));
          const graduated = LaidDupPlan.graduateCalibration(workingCycle, readyCal, calWeek);
          if (graduated.length) {
            workingCycle = graduated;
            changed = true;
            const summary = readyCal
              .map((g) => `${g.exerciseName}: ТМ ${LaidDupPlan.kg(g.suggestedTm)} кг`)
              .join(", ");
            const shownWeek = LaidDupPlan.rawWeekStart(graduated[0].periodization!, calWeek) + 1;
            notices.push(`Калибровка завершена (${summary}). Проценты DUP включены с недели ${shownWeek}.`);
          }
        }
      }

      const workingP = LaidDupPlan.cyclePeriodization(workingCycle) ?? p;
      // тот же расчёт, что и в подсказке на карточке: пользователь видит ровно те числа,
      // которые приложение применит само (иначе автопересчёт молча занижал бы результат)
      const v2Paused = v2Frozen || workingP.version === "v2" && workingP.autoEscalate !== true;
      const next: LaidAutoUpdate | null = v2Paused ? null : LaidDupPlan.autoMaxes(workingP, workouts, today, {
        minorMode: settings.minorMode,
        energyStatus,
        accountId: account.id,
      });
      if (next) {
        changed = true;
        workingCycle = workingCycle.map((routine) => ({
          ...routine,
          periodization: {
            ...LaidDupPlan.applyAutoMaxes(routine.periodization!, next),
            ...(workingP.substitutions ? { substitutions: workingP.substitutions } : {}),
          },
        }));
        notices.push(
          LaidDupPlan.autoNotice(next, workingP.substitutions, workingP.version),
        );
      }
      if (changed) {
        due.push({ cycle, nextRoutines: workingCycle, notices });
      }
    }
    if (!due.length) return;
    laidAutoBusy.current = true;
    void (async () => {
      try {
        const saved: Routine[] = [];
        for (const item of due)
          for (const routine of item.nextRoutines)
            saved.push((await productService.saveRoutine(routine)).routine);
        setProduct((p) => ({
          ...p,
          routines: [...saved, ...p.routines.filter((r) => !saved.some((s) => s.id === r.id))],
        }));
        setNotice({
          text: due.flatMap((item) => item.notices).join(" "),
          tone: "ok",
        });
      } catch {
        setNotice({
          text: "Максимумы Лейда не обновились автоматически: проверь связь или обнови их вручную.",
          tone: "warn",
        });
      } finally {
        laidAutoBusy.current = false;
      }
    })();
  }, [workouts, product.routines, loading, demo, offlineData, today, settings.minorMode, account.id, timeZone, deload, draft?.workout.routineId]);

  const programWorkout = useCallback(
    (routine: Routine, slot?: ScheduledTraining) => {
      const program = new TrainingProgram(routine);
      const date = slot?.date ?? today;
      const phaseDate = slot?.originalDate ?? date;
      const base = deload ? DeloadEngine.regular(workouts) : workouts;
      const laidCycle = LaidDupPlan.cycleOf(product.routines, routine);
      const laidPlan = LaidDupPlan.planFor(routine, phaseDate, {
        workouts: base,
        cycle: laidCycle,
        accountId: account.id,
        today,
      });
      return DeloadPlan.workout(
        program.start(base, timeZone, date, slot?.originalDate, {
          cycle: laidCycle,
          accountId: account.id,
          manualDeload: !!deload && deload.until >= date,
          bodyMassKg: laidPlan?.version === "v2" ? weights.massAt(date, null, 30) ?? undefined : undefined,
        }),
        deload && deload.until >= date ? deload : null,
        program.isDeload(workouts, phaseDate) || !!laidPlan?.isDeload,
      );
    },
    [deload, workouts, product.routines, timeZone, today, account.id, weights],
  );
  const todaySlots = useMemo(
    () => TrainingCalendar.onDate(product.routines, today),
    [product.routines, today],
  );
  const todaySlot = todaySlots.find((slot) => !TrainingCalendar.completed(slot, workouts));
  const completedToday =
    !todaySlot && todaySlots.length ? TrainingCalendar.completed(todaySlots[0], workouts) : undefined;
  const nextSlot = useMemo(
    () => TrainingCalendar.next(product.routines, today, workouts),
    [product.routines, today, workouts],
  );
  const todayPlan = useMemo(
    () => (todaySlot ? programWorkout(todaySlot.routine, todaySlot) : null),
    [todaySlot, programWorkout],
  );
  const todaySources = useMemo(
    () =>
      todaySlot
        ? new TrainingProgram(todaySlot.routine).weightSources(workouts, timeZone, today)
        : [],
    [todaySlot, workouts, timeZone, today],
  );
  const weekDone = currentLoads.reduce(
    (n, load) => n + Math.min(load.direct, load.goal),
    0,
  );
  const weekGoal = currentLoads.reduce((n, load) => n + load.goal, 0);
  const monthWorkouts = useMemo(
    () => new AnalyticsFacts(displayed, {
      from: addCalendarDays(today, -27), through: today, timeZone, setKind: "all",
    }).workouts(),
    [displayed, today, timeZone],
  );

  const openAthlete = (id: string) => {
    if (view === "profile") {
      history.replaceState(history.state, "", profilePath(id));
    } else {
      history.replaceState({ ...history.state, returnFromProfile: view }, "");
      history.pushState({ profileEntry: true }, "", profilePath(id));
    }
    setAthleteId(id);
    setView("profile");
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const go = (v: ProductView, progress?: ProgressTab) => {
    if (v === "profile") return openAthlete("me");
    if (view === "profile") {
      history.replaceState(null, "", "/");
      setAthleteId(null);
    }
    if (v === "progress") {
      setProgressTab((tab) => progress ?? (tab === "coach" ? "analytics" : tab));
    }
    setView(v);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openStrength = (key: string) => {
    setDetail(null);
    setProgressExercise(key);
    go("progress", "strength");
  };

  const tabs = useDraftTabs({
    draft,
    setDraft,
    draftKey,
    accountId: account.id,
    notify: warn,
    onClosed: () => setView((v) => (v === "workout" ? "overview" : v)),
  });
  const persistence = tabs.persistence;
  const restoredLegacyId = useRef<string | null>(null);
  useEffect(() => {
    const id = restoredLegacyId.current;
    if (!id || draft?.workout.id !== id || tabs.role !== "owner" || persistence !== "saved") return;
    const saved = readDraft(draftKey);
    if (saved?.workout.id !== id || saved.owner !== tabs.tab) return;
    try {
      if (readDraft(DRAFT_KEY)?.workout.id === id) localStorage.removeItem(DRAFT_KEY);
    } catch {
      return;
    }
    restoredLegacyId.current = null;
    setLegacyDraft(null);
  }, [draft?.workout.id, draftKey, tabs.role, tabs.tab, persistence]);

  const canEditWorkout = tabs.canEdit;
  const hasDraft = !!draft;
  const workoutReadOnly = hasDraft && tabs.role !== "owner";
  useFriendPresence(account.id, draft, settings.timeZone ?? account.timeZone, releasedDraftId, demo, tabs.role === "owner");
  const workoutFrame = useRef<HTMLElement>(null);
  const updateWorkoutDraft = useCallback(
    (change: SetStateAction<Draft | null>) => {
      if (canEditWorkout()) setDraft(change);
    },
    [canEditWorkout],
  );

  const editTimedDraft = useCallback((change: SetStateAction<Draft | null>) => {
    const now = Date.now();
    updateWorkoutDraft((previous) => {
      if (!previous) return previous;
      const next = typeof change === "function" ? change(previous) : change;
      return next && next !== previous && next.workout.id === previous.workout.id && next.startedAt === previous.startedAt
        ? WorkoutIdleClock.edited(previous, next, now) : previous;
    });
  }, [updateWorkoutDraft]);

  useEffect(() => {
    if (!hasDraft || workoutReadOnly) return;
    const checkpoint = () =>
      updateWorkoutDraft((d) => (d ? checkpointDraft(d, Date.now(), false) : d));
    const id = setInterval(checkpoint, 15000);
    document.addEventListener("visibilitychange", checkpoint);
    window.addEventListener("pageshow", checkpoint);
    window.addEventListener("focus", checkpoint);
    window.addEventListener("pagehide", checkpoint);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", checkpoint);
      window.removeEventListener("pageshow", checkpoint);
      window.removeEventListener("focus", checkpoint);
      window.removeEventListener("pagehide", checkpoint);
    };
  }, [hasDraft, workoutReadOnly, updateWorkoutDraft]);

  useEffect(() => {
    if (view !== "workout" || !workoutReadOnly) return;
    setModal((value) => (value === "picker" || value === "personal" ? null : value));
    setExerciseDetail(null);
    setConflict(null);
  }, [view, workoutReadOnly]);

  const dismissTabNote = tabs.dismissNote;
  useEffect(() => {
    if (view !== "workout") dismissTabNote();
  }, [view, dismissTabNote]);

  useEffect(() => {
    if (view !== "library") setStartMarking(false);
  }, [view]);

  const markExercises = (saved: Exercise[]) => {
    exerciseCatalog.register(saved);
    setProduct((p) => {
      const families = new Set(saved.map((e) => e.custom?.familyId));
      const oldIds = p.customExercises
        .filter((e) => families.has(e.custom?.familyId))
        .map((e) => e.id);
      const favored = new Set(p.favorites.filter((id) => oldIds.includes(id)));
      const nextFavorite = saved
        .filter((e) =>
          p.customExercises.some(
            (o) => o.custom?.familyId === e.custom?.familyId && favored.has(o.id),
          ),
        )
        .map((e) => e.id);
      return {
        ...p,
        customExercises: [...saved, ...p.customExercises.filter((e) => !oldIds.includes(e.id))],
        favorites: [...p.favorites.filter((id) => !oldIds.includes(id)), ...nextFavorite],
      };
    });
  };

  const restNotification = useRestNotifications(
    account.id,
    draft,
    editTimedDraft,
    () => {
      setModal((current) => current === "rest_notifications" || current === "tools" ? null : current);
      go("workout");
    },
    view === "workout" && !workoutReadOnly,
    tabs.role === "owner",
    tabs.commitExternal,
    warn,
    !loading && !demo && !loadError,
  );

  const [selectedLockSet, setSelectedLockSet] = useState<string | null>(null);
  const lockSetOptions = useMemo(() => ({ settings, history: workouts, routines: product.routines, selectedSetId: selectedLockSet }), [settings, workouts, product.routines, selectedLockSet]);
  const lockSets = useLockScreenSets({ accountId: account.id, draft, owner: tabs.role === "owner", loaded: !loading && !demo && !loadError,
    durable: persistence === "saved", timer: restNotification.state, options: lockSetOptions, commit: tabs.commitExternal, warn });

  const start = (ids: string[] = [], name?: string, template?: Workout, retro = false) => {
    if (draft) {
      go("workout");
      warn("У тебя уже есть черновик. Продолжи или отмени его.");
      setModal(null);
      return;
    }
    if (tabs.takeStored()) {
      go("workout");
      setModal(null);
      return;
    }
    const startedAt = new Date();
    const workout = template ?? makeWorkout(ids, DeloadEngine.regular(workouts), timeZone, true, startedAt);
    workout.exercises = BodyMass.workout(
      workout,
      workout.exercises.some((e) => e.sets.some((s) => s.laidV2?.plan)) ? weights.massAt(workout.date, null, 30) : weights.massAt(workout.date, account.bodyMassKg),
    ).exercises;
    if (name) workout.name = name;
    AppModals.preload();
    setDraft({ ...newDraft(WorkoutInput.proposal(workout), false, startedAt.getTime()), ...(retro ? { retro: true } : {}) });
    setConflict(null);
    setDemo(false);
    setSaveError("");
    setModal(null);
    go("workout");
  };

  useHistoryNavigation({
    profile: view === "profile",
    onPopProfile: (id, previous) => {
      setAthleteId(id);
      setView(id ? "profile" : previous === "workout" && !draft ? "overview" : previous);
    },
    layered:
      (view !== "overview" && view !== "profile") ||
      !!(modal || detail || exerciseDetail || deleteId || selectedConflict || (conflict && draft)),
    draft,
    onStartEmpty: () => start([]),
    onSetView: setView,
    onSetProgressTab: setProgressTab,
    onCloseTopLayer: () => {
      if (selectedConflict) setPendingConflictKey(null);
      else if (conflict && draft) setConflict(null);
      else if (exerciseDetail) setExerciseDetail(null);
      else if (deleteId) setDeleteId(null);
      else if (detail) setDetail(null);
      else if (modal && !((modal === "import" || modal === "restore") && importBusy)) setModal(null);
      else if (view === "programs" && document.querySelector(".programs-screen > dialog[open] > .routine-editor")) {
        // The program editor owns its close confirmation, including local child sheets.
        const dialogs = document.querySelectorAll<HTMLDialogElement>(".programs-screen > dialog[open]");
        dialogs.item(dialogs.length - 1)?.dispatchEvent(new Event("cancel", { cancelable: true }));
      }
      else if (view !== "overview") go("overview");
    },
  });

  const [pickerAdditions, setPickerAdditions] = useState(() => new PickerAdditions());
  const addExercise = (id: string) => {
    if (!draft) {
      start([id]);
      return;
    }
    if (!canEditWorkout()) return;
    const { workout, startedAt } = draft;
    if (workout.exercises.some((e) => e.exerciseId === id) || workout.exercises.length >= 30) return;
    // Generate the set IDs once, outside the state updater (also used by the detail sheet).
    const entry = BodyMass.entry(
      makeExerciseEntry(
        id,
        DeloadEngine.isDeloadName(workout.name) ? workouts : DeloadEngine.regular(workouts),
        workout.date,
        settings.timeZone,
        true,
      ),
      weights.massAt(workout.date, account.bodyMassKg),
    );
    if (modal === "picker") setPickerAdditions((added) => added.record(draft, entry));
    editTimedDraft((d) => {
      if (!d || d.workout.id !== workout.id || d.startedAt !== startedAt) return d;
      const next = new WorkoutSession(d.workout).add(entry);
      return next === d.workout ? d : { ...d, workout: WorkoutInput.proposal(next, d.workout) };
    });
  };

  const favoriteExercise = async (id: string) => {
    if (pendingFavorites.current.has(id)) return;
    pendingFavorites.current.add(id);
    const add = !product.favorites.includes(id);
    setProduct((p) => ({
      ...p,
      favorites: add ? [...p.favorites, id] : p.favorites.filter((x) => x !== id),
    }));
    try {
      await productService.favorite(id, add);
    } catch (e) {
      if (OfflineMutationQueue.isRetryable(e) && mutationQueue.enqueue({
        key: `favorite:${id}`,
        path: "/api/favorites",
        method: "PUT",
        body: { exerciseId: id, favorite: add },
      })) {
        setQueuedMutations(mutationQueue.read().length);
        setToast("Сохранено на устройстве · уйдёт при появлении связи");
      } else {
        setProduct((p) => ({
          ...p,
          favorites: add ? p.favorites.filter((x) => x !== id) : [...p.favorites, id],
        }));
        setToast(e instanceof Error ? e.message : "Не удалось обновить избранное");
      }
    } finally {
      pendingFavorites.current.delete(id);
    }
  };

  const saveRoutine = async (routine: Routine, options?: { notify?: boolean }) => {
    const result = await productService.saveRoutine(routine);
    setProduct((p) => ({
      ...p,
      routines: [result.routine, ...p.routines.filter((r) => r.id !== result.routine.id)],
    }));
    if (options?.notify !== false) setToast("Программа сохранена");
    return result.routine;
  };

  const saveWorkoutAsTemplate = async (workout: Workout) => {
    if (!workout.exercises.length) return;
    const routine: Routine = {
      ...TrainingProgram.fromWorkout(workout),
      name: workout.name.trim() || "Моя программа",
    };
    try {
      await saveRoutine(routine);
    } catch (e) {
      if (
        OfflineMutationQueue.isRetryable(e) &&
        mutationQueue.enqueue({
          key: `routine:${routine.id}`,
          path: "/api/routines",
          method: "PUT",
          body: routine,
        })
      ) {
        setProduct((p) => ({
          ...p,
          routines: [routine, ...p.routines.filter((r) => r.id !== routine.id)],
        }));
        setQueuedMutations(mutationQueue.read().length);
        setToast(`Шаблон «${routine.name}» сохранён на устройстве`);
        return;
      }
      throw e;
    }
  };

  const deleteRoutine = async (routine: Routine) => {
    await productService.deleteRoutine(routine);
    setProduct((p) => ({
      ...p,
      routines: p.routines.filter((r) => r.id !== routine.id),
    }));
    setToast("Программа удалена");
  };

  const deleteRoutines = async (routinesToDelete: Routine[]) => {
    const deletedIds = new Set<string>();
    try {
      for (const routine of routinesToDelete) {
        await productService.deleteRoutine(routine);
        deletedIds.add(routine.id);
      }
    } finally {
      if (deletedIds.size > 0) {
        setProduct((p) => ({
          ...p,
          routines: p.routines.filter((r) => !deletedIds.has(r.id)),
        }));
      }
    }
    if (deletedIds.size > 0) {
      setToast(
        deletedIds.size === 1
          ? "Программа удалена"
          : `Удалено программ: ${deletedIds.size}`,
      );
    }
  };

  const replaceRoutines = async (toDelete: Routine[], toCreate: Routine[]) => {
    if (product.routines.length + toCreate.length > 50) {
      const over = product.routines.length + toCreate.length - 50;
      throw new Error(
        `Нельзя безопасно заменить программы при лимите 50: сначала удали хотя бы ${quantity(over, "программу", "программы", "программ")}.`,
      );
    }
    const deletedIds = new Set<string>();
    const created: Routine[] = [];
    try {
      for (const r of toCreate) {
        const res = await productService.saveRoutine(r);
        created.push(res.routine);
      }
      for (const r of toDelete) {
        await productService.deleteRoutine(r);
        deletedIds.add(r.id);
      }
    } finally {
      if (created.length > 0 || deletedIds.size > 0) {
        setProduct((p) => {
          const createdIds = new Set(created.map((r) => r.id));
          return {
            ...p,
            routines: [
              ...created,
              ...p.routines.filter((r) => !deletedIds.has(r.id) && !createdIds.has(r.id)),
            ],
          };
        });
      }
    }
    setToast("Программа заменена");
  };

  const createPersonal = (initialName?: string, addToWorkout = false) => {
    setPersonalEditor(undefined);
    setPersonalInitialName(initialName);
    setPersonalAddToWorkout(addToWorkout);
    setModal("personal");
  };

  const editPersonal = (exercise: Exercise) => {
    setPersonalEditor(exercise);
    setPersonalInitialName(undefined);
    setPersonalAddToWorkout(false);
    setModal("personal");
  };

  const openPicker = () => {
    if (draft && !canEditWorkout()) return;
    if (!draft) {
      if (tabs.takeStored()) {
        go("workout");
        return;
      }
      start();
    }
    setPickerAdditions(new PickerAdditions());
    setMuscleFilter("all");
    setModal("picker");
  };

  // The phone's central action, launcher and card must agree on which
  // session to resume. Never replace a draft, even one recovered by openPicker.
  const startFree = () => {
    if (draft) go("workout");
    else if (import.meta.env.MODE === "device") openPicker();
    else start();
  };
  const startToday = () => {
    if (!draft && todaySlot) start([], undefined, programWorkout(todaySlot.routine, todaySlot));
    else startFree();
  };
  useAndroidWidget({
    accountId: account.id, ready: !loading && !demo && !loadError, draft, todayPlan, today, timeZone,
    blocked: Boolean(modal || detail || exerciseDetail || selectedConflict || conflict || deleteId || saving),
    onBlocked: () => warn("Сначала закончи ввод или закрой окно, затем нажми ярлык ещё раз."),
    onToday: startToday, onWorkout: startFree,
    onWeight: () => go("progress", "bodyweight"), onProgress: () => go("progress", "analytics"),
  });

  const discardDraft = () => {
    if (!tabs.closeDraft()) return;
    setConflict(null);
    setSaveError("");
    setModal(null);
    go("overview");
  };

  const saveWorkout = async () => {
    if (!draft || saving) return;
    if (draft.idleReview || WorkoutIdleClock.due(draft, Date.now())) {
      updateWorkoutDraft((d) => d ? WorkoutIdleClock.pause(d) : d);
      go("workout");
      return;
    }
    const stillEditing = tabs.guardEdit();
    if (!stillEditing) return;
    setSaving(true);
    setSaveError("");
    const manual = BackdatedWorkout.manualDuration(draft, settings.timeZone);
    const minutes = manual
      ? draft.editing || draft.workout.duration
        ? draft.workout.duration
        : BackdatedWorkout.estimateMinutes(draft.workout)
      : Math.max(1, Math.round(elapsedMs(draft) / 60000));
    if (manual && !draft.editing && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) {
      setSaveError("Укажи длительность от 1 до 1440 минут или оставь поле пустым.");
      setSaving(false);
      return;
    }
    try {
      // Validate before trimming so a repair message uses the editor's visible row number.
      const completed = new WorkoutSession(draft.workout).completedWithDuration(minutes);
      const { workout, removed } = new WorkoutSession(completed).withoutUnperformed();
      let result: { workout: Workout };
      try {
        result = await api<{ workout: Workout }>("/api/workouts", "PUT", workout);
      } catch (e) {
        if (!stillEditing()) {
          warn(
            "Черновик изменился, пока сохранялась тренировка. Проверь подходы и нажми «Завершить» снова.",
          );
          return;
        }
        if (onDevice) {
          if (e instanceof ApiError) throw e;
          throw new Error("Не удалось записать тренировку на телефоне. Черновик остался на месте; повтори сохранение.", { cause: e });
        }
        const needSignIn = PendingWorkouts.needsSignIn(e);
        if ((PendingWorkouts.isRetryable(e) || needSignIn) && pending.enqueue(workout)) {
          if (!tabs.closeDraft()) {
            warn("Тренировка сохранена в очереди, но текущий черновик изменился в другом окне.");
            return;
          }
          setConflict(null);
          setSaveError("");
          setDemo(false);
          setJustSavedId(workout.id);
          go("history");
          warn(
            needSignIn
              ? "Сессия истекла: тренировка сохранена на устройстве и отправится после входа."
              : "Нет связи: тренировка сохранена на устройстве и ждёт отправки. Уйдёт сама, когда появится связь.",
          );
          return;
        }
        throw e;
      }
      const savedWhileEditing = stillEditing() && tabs.closeDraft();
      if (savedWhileEditing) {
        pending.queue.remove(workout.id);
        pending.sync();
      }
      setWorkouts((ws) =>
        [result.workout, ...ws.filter((w) => w.id !== result.workout.id)].sort((a, b) =>
          b.date.localeCompare(a.date),
        ),
      );
      if (!savedWhileEditing) {
        warn("Запись сохранена. Более свежий черновик не изменён.");
        return;
      }
      setConflict(null);
      setDemo(false);
      setJustSavedId(result.workout.id);
      if (!draft.editing) {
        LiveFinished.write(account.id, result.workout.id);
        live.finish(
          LiveStateBuilder.fromWorkout(result.workout, {
            now: Date.now(),
            nameOf: entryName,
            finished: true,
          }),
        );
      } else {
        const next = LiveBroadcastPolicy.afterEdit(
          live.room?.members.find((member) => member.isMe),
          result.workout,
          LiveFinished.read(account.id),
          Date.now(),
          entryName,
        );
        if (next) live.finish(next);
      }
      if (draft.meetupId && !draft.editing) {
        const meetupId = draft.meetupId,
          gym = draft.meetupGym ?? "";
        void (async () => {
          if (import.meta.env.MODE === "device")
            await (await import("./device/cloudSync")).syncCloud();
          await friendsApi.request(`/api/friends/meetups/${meetupId}`, "PUT", {
            action: "finish",
            workoutId: result.workout.id,
            gym,
          });
          setToast("Тренировка сохранена, общий итог обновлён");
        })().catch(() =>
          setToast("Тренировка сохранена. Добавь общий итог в разделе друзей, когда появится связь."),
        );
      }
      go("history");
      const savedText = draft.editing ? "Изменения сохранены" : "Тренировка сохранена";
      setToast(
        removed
          ? `${savedText} · убрано ${quantity(removed, "упражнение", "упражнения", "упражнений")} без подходов`
          : savedText,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 409)
        setConflict({ current: e.data.current ?? null });
      setSaveError(e instanceof Error ? e.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  const editWorkout = (w: Workout) => {
    if (demo) return;
    if (pending.ids.has(w.id)) {
      setDetail(null);
      warn("Тренировка ещё не отправлена. Править её можно после отправки.");
      return;
    }
    if (draft || tabs.takeStored()) {
      setDetail(null);
      go("workout");
      warn("Сначала заверши или отмени текущий черновик.");
      return;
    }
    setDraft(newDraft(structuredClone(w), true));
    setConflict(null);
    setSaveError("");
    setDetail(null);
    go("workout");
  };

  const deleteWorkout = async () => {
    if (!deleteId || saving) return;
    if (pending.ids.has(deleteId)) {
      const observed = pending.items.find((i) => i.workout.id === deleteId)!;
      const result = pending.queue.remove(deleteId, observed.queuedAt);
      if (result === "failed") { warn("Не удалось удалить запись из очереди на устройстве."); return; }
      pending.sync();
      setDeleteId(null);
      setDetail(null);
      if (result === "stale") {
        const linked = pending.queue.list().find((i) => i.workout.id === deleteId)?.conflict;
        if (linked) setPendingConflictKey(linked.copyId);
        else warn("Запись уже изменилась. Проверь историю.");
        return;
      }
      setToast("Тренировка удалена");
      return;
    }
    setSaving(true);
    try {
      const revision = workouts.find((w) => w.id === deleteId)?.revision ?? 0;
      await api("/api/workouts/" + encodeURIComponent(deleteId), "DELETE", { revision });
      setWorkouts((ws) => ws.filter((w) => w.id !== deleteId));
      setDeleteId(null);
      setDetail(null);
      setToast("Тренировка удалена");
    } catch (e) {
      const revision = workouts.find((w) => w.id === deleteId)?.revision ?? 0;
      if (OfflineMutationQueue.isRetryable(e) && mutationQueue.enqueue({
        key: `workout-delete:${deleteId}`,
        path: "/api/workouts/" + encodeURIComponent(deleteId),
        method: "DELETE",
        body: { revision },
      })) {
        setQueuedMutations(mutationQueue.read().length);
        setWorkouts((ws) => ws.filter((w) => w.id !== deleteId));
        setDeleteId(null);
        setDetail(null);
        setToast("Удаление поставлено в очередь · применится при появлении связи");
      } else {
        if (e instanceof ApiError && e.status === 409 && e.data.current) {
          const current = e.data.current;
          setWorkouts((ws) => ws.map((w) => (w.id === current.id ? current : w)));
          setDetail(current);
          setDeleteId(null);
        }
        setToast(e instanceof Error ? e.message : "Ошибка удаления");
      }
    } finally {
      setSaving(false);
    }
  };

  const undoImport = async (run: string | undefined) => {
    if (!run || saving) return;
    setSaving(true);
    try {
      const result = await importService.undo(run);
      if (run === lastImportRun?.runId) {
        importUndo.clear();
        setLastImport(null);
        setLastImportRun(null);
        setLastNoop(null);
      }
      if (run === pendingImport?.runId) setPendingImport(null);
      setUndoAsk(false);
      await load();
      setToast(ImportUndoMessage.describe(result));
    } catch (e) {
      await load().catch(() => undefined);
      warn(
        e instanceof Error
          ? `Не удалось отменить импорт: ${e.message}. Нажми ещё раз.`
          : "Не удалось отменить импорт",
      );
    } finally {
      setSaving(false);
    }
  };

  const { exportHistory, exportCsv, exportDraft, checkpoint } = useJournalExport({
    autoBackupReady: !loading && !demo && !loadError && !offlineData && !importBusy,
    account,
    workouts,
    settings,
    product,
    draft,
    getWeightsBackup: () => ({ entries: weights.tracker.getEntries(), goal: weights.tracker.getGoal() }),
    getMassAt: (dateIso, fallback) => weights.massAt(dateIso, fallback),
    onToast: setToast,
  });

  const saveSettings = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const result = await api<{ settings: Settings }>("/api/settings", "PUT", settingsDraft);
      setSettings(result.settings);
      setModal(null);
      setToast("Ориентиры обновлены");
    } catch (e) {
      if (OfflineMutationQueue.isRetryable(e) && mutationQueue.enqueue({
        key: "settings",
        path: "/api/settings",
        method: "PUT",
        body: settingsDraft,
      })) {
        setQueuedMutations(mutationQueue.read().length);
        setSettings(settingsDraft);
        setModal(null);
        setToast("Ориентиры сохранены локально · уйдут при появлении связи");
      } else {
        if (e instanceof ApiError && e.status === 409 && e.data.settings) setSettings(e.data.settings);
        setSaveError(e instanceof Error ? e.message : "Ошибка сохранения");
      }
    } finally {
      setSaving(false);
    }
  };

  const openSettings = () => {
    setSettingsDraft(structuredClone(settings));
    setSaveError("");
    setModal("settings");
  };

  useTrainingTools({
    draft,
    workouts,
    loads: realLoads,
    settings,
    stage: (workout) => start([], undefined, workout),
  });

  const exerciseCards = (picker = false) => (
    <Suspense
      fallback={
        <div className="catalog-loading" role="status">
          Открываем библиотеку…
        </div>
      }
    >
      <ExerciseLibrary
        picker={picker}
        accountId={account.id}
        onAdd={addExercise}
        undoableIds={picker && draft && !workoutReadOnly ? pickerAdditions.undoableIds(draft) : undefined}
        onUndoAdd={picker ? (id) => editTimedDraft((d) => d && pickerAdditions.undo(d, id)) : undefined}
        onDetail={setExerciseDetail}
        selectedIds={draft?.workout.exercises.map((e) => e.exerciseId) ?? []}
        limitReached={(draft?.workout.exercises.length ?? 0) >= 30}
        defaultMuscle={muscleFilter}
        personal={product.customExercises}
        favorites={product.favorites}
        workouts={workouts}
        onFavorite={(id) => void favoriteExercise(id)}
        onCreate={(initialName) => createPersonal(initialName, picker)}
        onEdit={editPersonal}
        onMarked={markExercises}
        catalogGaps={catalogGaps}
        startMarking={startMarking && !picker}
      />
    </Suspense>
  );

  const currentYear = today.slice(0, 4);
  const sessionItem = (w: Workout, expanded = false, index = 0, records?: string[], onRepeatWorkout?: (w: Workout) => void) => (
    <SessionCard
      key={w.id}
      workout={w}
      expanded={expanded}
      index={index}
      records={records}
      currentYear={currentYear}
      pendingIds={pending.ids}
      hasConflict={conflicts.some((i) => i.workout.id === w.id)}
      enter={enter}
      onOpen={(workout) => {
        const linked = conflicts.find((i) => i.workout.id === workout.id)?.conflict;
        if (linked) setPendingConflictKey(linked.copyId);
        else setDetail(workout);
      }}
      onRepeat={onRepeatWorkout}
    />
  );

  return (
    <div
      className={`app-shell ${view === "workout" && draft ? "in-workout" : ""} ${draft && view !== "workout" && view !== "overview" ? "has-resume" : ""}`}
    >
      <AppSidebar
        view={view}
        onStartWorkout={startToday}
        hasDraft={hasDraft}
        workoutDisabled={loading || !!loadError}
        reduceMotion={reduceMotion}
        onNavigate={go}
        onOpenTools={() => setModal("tools")}
      />
      <main className="main-content">
        <AppTopbar
          account={account}
          view={view}
          onNavigate={go}
          onOpenTools={() => setModal("tools")}
        />
        <TabErrorBoundary resetKey={view}>
          <m.div
            className="page-content"
            data-view={view}
            key={view}
            initial={reduceMotion ? false : { opacity: 0.45, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            {!loading && zoneMismatch && (view === "overview" || view === "progress") ? (
              <p className="tiny journal-zone-note">
                Даты тренировок — по поясу журнала: {TimeZoneChoices.label(timeZone, liveNow)}.
                {" "}На устройстве: {TimeZoneChoices.label(deviceZone, liveNow)}. История не сдвигается.
                {" "}<button className="text-button" type="button" onClick={openSettings}>Настроить пояс</button>
              </p>
            ) : null}
            {update && update.versionCode !== dismissedUpdate && view !== "workout" ? (
              <div className="update-banner" role="status">
                <Download size={18} aria-hidden="true" />
                <span>
                  <b>Доступно обновление</b>
                  {update.versionName ? `Версия ${update.versionName} · ` : ""}сборка {update.versionCode}. Тренировки и настройки сохранятся.
                </span>
                <button
                  className="button primary"
                  type="button"
                  disabled={updateProgress !== null}
                  onClick={installUpdate}
                >
                  {updateProgress === null ? "Установить" : updateProgress === 0 ? "Скачиваем…" : `${updateProgress}%`}
                </button>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Напомнить позже"
                  disabled={updateProgress !== null}
                  onClick={() => setDismissedUpdate(update.versionCode)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            ) : null}
            {persistence === "failed" && !draft ? (
              <div className="error-banner" role="alert">
                <Info size={18} />
                <span>
                  Не удалось удалить локальный черновик. Сохранённая история на месте; проверь
                  черновик после перезапуска.
                </span>
              </div>
            ) : null}
            {offlineData ? (
              <div className="offline-banner" role="status">
                <Info size={18} />
                <span>
                  {onDevice ? "Не удалось загрузить журнал с телефона. Показана последняя сохранённая копия." : (
                    <>
                      Нет связи: показаны данные с этого устройства.
                      {draft
                        ? " Начатая тренировка хранится на устройстве; нажми «Завершить» — без связи она встанет в очередь и уйдёт сама."
                        : ""}
                    </>
                  )}
                </span>
                <button className="text-button" onClick={() => void load()}>
                  {onDevice ? "Повторить загрузку" : "Обновить"}
                </button>
              </div>
            ) : null}
            {selectedConflict && <PendingConflictModal key={pendingConflictKey} item={selectedConflict} onDecide={resolvePending} onClose={() => setPendingConflictKey(null)} />}
            {conflicts.map((item) => (
              <div className="error-banner pending-banner" role="status" key={item.workout.id}>
                <Info size={18} />
                <span>{item.workout.name} · {item.workout.date}. {item.conflict?.current ? "Запись изменена на сервере." : "Запись удалена на сервере."} Местная правка сохранена.</span>
                <button className="text-button" aria-label={`Сравнить версии: ${item.workout.name}, ${item.workout.date}`} onClick={() => setPendingConflictKey(item.conflict!.copyId)}>Сравнить версии</button>
              </div>
            ))}
            {pending.storageError && <p className="error-banner" role="alert">Не удалось обновить очередь на устройстве. Проверь доступ к хранилищу и повтори отправку.</p>}
            {sendable.length ? (
              <div
                className={
                  pendingError ? "error-banner pending-banner" : "offline-banner pending-banner"
                }
                role="status"
              >
                <Info size={18} />
                <span>
                  {sendable.length === 1
                    ? "Ждёт отправки: 1 тренировка."
                    : `Ждут отправки: ${sendable.length}.`}{" "}
                  {pendingError
                    ? `Сервер не принял: ${pendingError.replace(/[.\s]+$/, "")}. Тренировка осталась на устройстве.`
                    : "Она сохранена на устройстве и уйдёт сама, когда появится связь."}
                </span>
                <button
                  className="text-button"
                  disabled={saving}
                  onClick={() => void pending.flush(true)}
                >
                  Отправить сейчас
                </button>
              </div>
            ) : null}
            {loadError ? (
              <div className="error-banner" role="alert">
                <Info size={18} />
                <span>{loadError}</span>
                <button className="text-button" onClick={() => void load()}>
                  Повторить
                </button>
              </div>
            ) : null}
            {loading ? (
              <div className="loading-state" role="status">
                <span className="loader" />
                Загружаем твой журнал…
              </div>
            ) : (
              <>
                {demo && view !== "workout" ? (
                  <div className="demo-banner">
                    <span>
                      <Sparkles size={16} />
                      <b>Пример данных</b>
                      <span className="demo-explanation">
                        Так будет выглядеть твой прогресс. Эти тренировки не сохранены.
                      </span>
                    </span>
                    <button onClick={() => setDemo(false)}>
                      Мои данные
                      <X size={14} />
                    </button>
                  </div>
                ) : null}
                {!draft && legacyDraft && (
                  <div className="intro-banner">
                    <Dumbbell size={18} />
                    <span>На устройстве есть черновик прежней версии.</span>
                    <button
                      className="text-button"
                      onClick={() => {
                        if (tabs.takeStored()) {
                          go("workout");
                          return;
                        }
                        restoredLegacyId.current = legacyDraft.workout.id;
                        setDraft(legacyDraft);
                        setDemo(false);
                        go("workout");
                      }}
                    >
                      Продолжить старый черновик
                    </button>
                  </div>
                )}

                {view === "overview" ? (
                  <>
                    <header className="today-head">
                      <h1>Сегодня</h1>
                      <time className="today-date" dateTime={today}>
                        <CalendarDays size={16} aria-hidden="true" />
                        {new Date(today + "T12:00:00")
                          .toLocaleDateString("ru-RU", {
                            weekday: "long",
                            day: "numeric",
                            month: "long",
                          })
                          .replace(/^./u, (letter) => letter.toLocaleUpperCase("ru-RU"))}
                      </time>
                    </header>
                    <TodayDashboard
                      demo={demo}
                      timeZone={timeZone}
                      volumeReferences={settings.volumeReferences}
                      accountId={account.id}
                      bodyMassKg={weights.massAt(today, account.bodyMassKg)}
                      workouts={workouts}
                      routines={product.routines}
                      supplements={supplements}
                      today={today}
                      now={liveNow}
                      recent={displayed
                        .slice(0, 2)
                        .map((workout, index) => sessionItem(workout, false, index))}
                      hasRecent={displayed.length > 0}
                      draft={draft?.workout}
                      draftObj={draft}
                      plan={todayPlan}
                      completed={completedToday}
                      sources={todaySources}
                      hasPrograms={product.routines.length > 0}
                      nextProgram={
                        nextSlot
                          ? { label: `${DAY_NAMES[calendarWeekday(nextSlot.date)]} · ${nextSlot.routine.name}`, date: nextSlot.date }
                          : undefined
                      }
                      deloadLine={DeloadHint.line(deload, today)}
                      deload={deload}
                      load={{
                        done: weekDone,
                        goal: weekGoal,
                        totalZones: currentLoads.length,
                      }}
                      onStart={startToday}
                      favorites={product.favorites}
                      onRepeat={(workout) => start([], undefined, repeatWorkout(workout, settings.timeZone))}
                      onStartExercise={(exerciseId) => start([exerciseId])}
                      onRestoreJournal={() => setModal("device")}
                      onOpenWorkout={setDetail}
                      onEmpty={startFree}
                      onPrograms={() => go("programs")}
                      onProgress={() => {
                        setWeekOffset(0);
                        go("progress", "balance");
                      }}
                      onProgressOverview={() => go("progress", "analytics")}
                      onOpenCoach={() => go("progress", "coach")}
                      onOpenSupplements={() => go("supplements")}
                      onHistory={() => go("history")}
                    />
                  </>
                ) : null}

                {view === "supplements" ? (
                  <Suspense fallback={<p role="status">Открываем добавки…</p>}>
                    <SupplementsScreen
                      state={supplements}
                      today={today}
                      onChange={updateSupplements}
                    />
                  </Suspense>
                ) : null}

                {view === "workout" ? (
                  <>
                    {draft && tabs.banner ? (
                      <div
                        className={`draft-follower ${workoutReadOnly ? "is-follower" : "is-owner"}`}
                      >
                        <span className="draft-follower-text" role="status">
                          <span>
                            {workoutReadOnly
                              ? "Эта тренировка открыта в другом окне — здесь только просмотр."
                              : "Это окно основное — изменения сохраняются"}
                          </span>
                        </span>
                        <div className="draft-follower-actions" inert={!workoutReadOnly}>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => go("overview")}
                          >
                            К журналу
                          </button>
                          <button
                            type="button"
                            className="button primary"
                            onClick={() => {
                              if (tabs.openHere() === "claimed")
                                requestAnimationFrame(() =>
                                  workoutFrame.current?.focus({ preventScroll: true }),
                                );
                            }}
                          >
                            Продолжить здесь
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {draft?.idleReview && !workoutReadOnly && (
                      <IdleClockReview key={`${draft.workout.id}:${draft.activity?.at}`} elapsedMs={draft.clock.elapsedMs}
                        onResolve={(minutes, resume) => updateWorkoutDraft((d) => d ? WorkoutIdleClock.resolve(d, minutes, resume, Date.now()) : d)} />
                    )}
                    <section
                      className="workout-edit-frame"
                      ref={workoutFrame}
                      inert={workoutReadOnly || !!draft?.idleReview}
                      tabIndex={-1}
                      aria-label="Редактор тренировки"
                    >
                      <Suspense fallback={<p role="status">Открываем тренировку…</p>}>
                        <WorkoutView
                        deloadMode={deload?.mode}
                        deloadPlan={deload}
                        routines={product.routines}
                        focusRequest={restNotification.focus}
                        notificationError={lockSets.error || restNotification.error}
                        notificationState={restNotification.state}
                        onOpenRestNotifications={() => setModal("rest_notifications")}
                        onLockSelection={restNotification.state?.lockSetsSupported ? setSelectedLockSet : undefined}
                        draft={draft}
                        readOnly={workoutReadOnly}
                        update={editTimedDraft}
                        commitSet={(expected, next) => tabs.commitDraft(expected, WorkoutIdleClock.edited(expected, next, Date.now()))}
                        canEdit={canEditWorkout}
                        settings={settings}
                        history={workouts}
                        saving={saving}
                        error={saveError}
                        persistence={persistence}
                        onExport={exportDraft}
                        onPick={openPicker}
                        onSave={() => void lockSets.finish(saveWorkout)}
                        onSaveAsTemplate={saveWorkoutAsTemplate}
                        onDiscard={discardDraft}
                        onMinimize={() => go("overview")}
                        onOpenTogether={() => go("friends")}
                        onToast={setToast}
                        accountId={account.id}
                        onSwapInProgram={(routineId, oldExerciseId, newExercise, scope, avoidReason) => {
                          const targetRoutine = product.routines.find((r) => r.id === routineId);
                          if (!targetRoutine) return;
                          const p = LaidDupPlan.periodizationOf(targetRoutine);
                          if (p) {
                            const cycle = LaidDupPlan.cycleOf(product.routines, targetRoutine);
                            if (!cycle.length) return;
                            const canonical = LaidDupPlan.cyclePeriodization(cycle) ?? p;
                            const curSubs = { ...(canonical.substitutions ?? {}) };
                            // Находим исходный слот (если упражнение уже было заменой)
                            const origSlot =
                              Object.entries(curSubs).find(([, v]) => v === oldExerciseId)?.[0] ?? oldExerciseId;
                            curSubs[origSlot] = newExercise.id;
                            const lift = (["squat", "bench", "deadlift", "ohp"] as const).find(
                              (l) =>
                                LaidDupPlan.baseLiftExerciseId(l, p.version) === origSlot ||
                                (p.version === "v3" && l === "deadlift" && origSlot === "rdl"),
                            );
                            const painFlags =
                              lift && avoidReason === "pain"
                                ? [...new Set([...(p.painFlags ?? []), lift])]
                                : p.painFlags;
                            const state = LaidDupPlan.cycleState(cycle, workouts, today);
                            const updated = LaidDupPlan.withSubstitutions(cycle, curSubs, {
                              fromWeek: state.position.beforeStart ? 0 : state.position.week,
                              painFlags,
                            });
                            void (async () => {
                              try {
                                const saved: Routine[] = [];
                                for (const r of updated) saved.push((await productService.saveRoutine(r)).routine);
                                setProduct((prev) => ({
                                  ...prev,
                                  routines: [...saved, ...prev.routines.filter((r) => !saved.some((s) => s.id === r.id))],
                                }));
                                setToast(
                                  scope === "avoid"
                                    ? "Заменено во всём цикле Лейда и скрыто из рекомендаций"
                                    : "Замена применена ко всем дням цикла Лейда",
                                );
                              } catch {
                                setToast("В текущей тренировке заменено; не удалось обновить программу");
                              }
                            })();
                          } else {
                            const nextRoutine: Routine = {
                              ...targetRoutine,
                              exercises: targetRoutine.exercises.map((e) =>
                                e.exerciseId === oldExerciseId
                                  ? {
                                      ...makeExerciseEntry(newExercise.id),
                                      sets: e.sets.map((s) => ({ ...s, id: crypto.randomUUID(), weight: 0, done: false })),
                                      repMin: e.repMin,
                                      repMax: e.repMax,
                                    }
                                  : e,
                              ),
                            };
                            void productService
                              .saveRoutine(nextRoutine)
                              .then((res) => {
                                setProduct((prev) => ({
                                  ...prev,
                                  routines: prev.routines.map((r) => (r.id === res.routine.id ? res.routine : r)),
                                }));
                                setToast(
                                  scope === "avoid"
                                    ? "Заменено в программе и скрыто из рекомендаций"
                                    : "Замена сохранена в программе",
                                );
                              })
                              .catch(() => setToast("В текущей тренировке заменено; не удалось обновить программу"));
                          }
                        }}
                      />
                      </Suspense>
                    </section>
                  </>
                ) : null}

                {view === "history" ? (
                  <Suspense fallback={<p role="status">Открываем историю…</p>}>
                    <HistoryScreen
                      account={account}
                      settings={settings}
                      displayed={displayed}
                      workouts={workouts}
                      monthWorkouts={monthWorkouts}
                      currentYear={currentYear}
                      justSaved={!demo && justSavedId ? workouts.find(w => w.id === justSavedId) ?? null : null}
                      onStrength={openStrength}
                      pendingImport={pendingImport}
                      lastImport={lastImport}
                      lastImportRun={lastImportRun}
                      lastNoop={lastNoop}
                      undoAsk={undoAsk}
                      saving={saving}
                      onUndoAskChange={setUndoAsk}
                      onUndoImport={(runId) => void undoImport(runId)}
                      onHideImportBanner={() => setLastImportRun(null)}
                      onOpenImport={() => setModal("import")}
                      onExportHistory={() => void exportHistory()}
                      onExportCsv={() => void exportCsv()}
                      onStartBackdated={() => start([], undefined, undefined, true)}
                      renderSession={(w, records) =>
                        sessionItem(w, true, 0, records, (target) =>
                          start([], undefined, repeatWorkout(target, settings.timeZone)),
                        )
                      }
                    />
                  </Suspense>
                ) : null}

                {view === "progress" ? (
                  <Suspense fallback={<p role="status">Открываем прогресс…</p>}>
                    <ProgressScreen
                      demo={demo}
                      accountId={account.id}
                      bodyMassKg={weights.massAt(today, account.bodyMassKg)}
                      weighIns={demo ? [] : weights.tracker.getEntries()}
                      displayed={displayed}
                      routines={product.routines}
                      customExercises={product.customExercises}
                      settings={settings}
                      today={today}
                      deload={deload}
                      progressTab={progressTab}
                      progressPick={progressPick}
                      setProgressExercise={setProgressExercise}
                      onProgressTabChange={setProgressTab}
                      weekOffset={weekOffset}
                      onWeekOffsetChange={setWeekOffset}
                      mapping={mapping}
                      onMappingChange={setMapping}
                      onOpenMethod={() => setModal("method")}
                      onOpenRollingVolume={() => setModal("rp_volume")}
                      onOpenSettings={openSettings}
                      onOpenExerciseDetail={setExerciseDetail}
                      onOpenWorkoutSource={({ workout, setId }) => setDetailSelection({ workout, sourceSetId: setId })}
                      onOpenLibraryWithMuscle={(zone, marking) => {
                        setMuscleFilter(zone);
                        setStartMarking(Boolean(marking));
                        go("library");
                      }}
                    />
                  </Suspense>
                ) : null}

                {view === "library" ? (
                  <>
                    <header className="screen-head">
                      <h1>Упражнения</h1>
                    </header>
                    {exerciseCards()}
                  </>
                ) : null}

                {view === "profile" && athleteId ? (
                  <Suspense fallback={<p role="status">Загружаем профиль…</p>}>
                    <AthletePage
                      key={athleteId}
                      athleteId={athleteId}
                      account={account}
                      workouts={workouts}
                      today={today}
                      timeZone={timeZone}
                      now={liveNow}
                      onEdit={() => setModal("account")}
                      onWorkout={setDetail}
                      onFriends={() => go("friends")}
                      onBack={() => history.state?.profileEntry ? history.back() : go("overview")}
                    />
                  </Suspense>
                ) : null}

                {view === "friends" && (
                  <Suspense fallback={<p role="status">Открываем друзей…</p>}>
                    <FriendsScreen
                      accountId={account.id}
                      onProfile={() => openAthlete("me")}
                      onAthlete={openAthlete}
                      workouts={workouts}
                      routines={product.routines}
                      timeZone={settings.timeZone ?? browserTimeZone()}
                      roomInvite={roomInvite}
                      onRoomInviteHandled={() => setRoomInvite(null)}
                      onToast={setToast}
                      workoutActive={!!draft}
                      onWorkout={() => (draft ? go("workout") : start())}
                      onSaveRoutine={saveRoutine}
                      onStartRoutine={(routine) => start([], undefined, programWorkout(routine))}
                      onOpenPrograms={() => go("programs")}
                    />
                  </Suspense>
                )}

                {view === "programs" ? (
                  <>
                    <header className="screen-head">
                      <h1>Программы</h1>
                    </header>
                    <Suspense fallback={<p role="status">Открываем программы…</p>}>
                      <ProgramsScreen
                        routines={product.routines}
                        workouts={workouts}
                        timeZone={settings.timeZone ?? browserTimeZone()}
                        accountId={account.id}
                        minorMode={settings.minorMode}
                        volumeReferences={settings.volumeReferences}
                        personal={product.customExercises}
                        favorites={product.favorites}
                        onFavorite={(id) => void favoriteExercise(id)}
                        onSave={saveRoutine}
                        onDelete={deleteRoutine}
                        onDeleteMany={deleteRoutines}
                        onReplaceRoutines={replaceRoutines}
                        onStart={(routine, slot) => {
                          const occurrence =
                            slot ??
                            todaySlots.find(
                              (item) =>
                                item.routine.id === routine.id &&
                                !TrainingCalendar.completed(item, workouts),
                            );
                          start([], undefined, programWorkout(routine, occurrence));
                        }}
                        onOpenWorkout={setDetail}
                        deload={deload}
                        onCancelDeload={() => {
                          deloadStore.cancel();
                          setDeload(null);
                          setToast("Разгрузка отменена: программы запускаются как раньше.");
                        }}
                        initial={initialRoutine}
                        onInitialUsed={() => setInitialRoutine(null)}
                      />
                    </Suspense>
                  </>
                ) : null}
              </>
            )}
          </m.div>
        </TabErrorBoundary>
      </main>

      <AppOverlays
        draft={draft}
        view={view}
        timeZone={settings.timeZone}
        notice={notice}
        onResume={() => go("workout")}
        onDismissToast={() => setToast("")}
      />

      {modal !== null ||
      detail !== null ||
      deleteId !== null ||
      exerciseDetail !== null ||
      Boolean(conflict && draft) ? (
        <Suspense fallback={null}>
          <AppModals
            account={account}
            onAccountChange={onAccountChange}
            onLogout={() => {
              history.replaceState(null, "", "/");
              onLogout();
            }}
            pendingCount={pending.items.length + queuedMutations}
            modal={modal}
            setModal={setModal}
            importBusy={importBusy}
            setImportBusy={setImportBusy}
            draft={draft}
            setDraft={setDraft}
            onRestoreDraft={tabs.installRestored}
            onBeforeRestore={checkpoint}
            workouts={workouts}
            displayed={displayed}
            setWorkouts={setWorkouts}
            product={product}
            setProduct={setProduct}
            settings={settings}
            settingsDraft={settingsDraft}
            setSettingsDraft={setSettingsDraft}
            saving={saving}
            saveError={saveError}
            setSaveError={setSaveError}
            demo={demo}
            setDemo={setDemo}
            today={today}
            mapping={mapping}
            deload={deload}
            onApplyDeload={(mode) => {
              const result = deloadStore.apply(mode, today, product.routines);
              if (result.applied) setDeload(result.record);
              return result;
            }}
            onCancelDeload={() => {
              deloadStore.cancel();
              setDeload(null);
            }}
            detail={detail}
            detailSourceSetId={detailSelection?.sourceSetId}
            setDetail={setDetail}
            onStrength={openStrength}
            deleteId={deleteId}
            setDeleteId={setDeleteId}
            personalEditor={personalEditor}
            personalInitialName={personalInitialName}
            personalAddToWorkout={personalAddToWorkout}
            onClearPersonalContext={() => {
              setPersonalInitialName(undefined);
              setPersonalAddToWorkout(false);
            }}
            exerciseDetail={exerciseDetail}
            setExerciseDetail={setExerciseDetail}
            conflict={conflict}
            setConflict={setConflict}
            canEditWorkout={canEditWorkout}
            renderPicker={() => exerciseCards(true)}
            onNavigate={go}
            onOpenSettings={openSettings}
            onSaveSettings={saveSettings}
            onDeleteWorkout={deleteWorkout}
            onEditWorkout={editWorkout}
            onStartWorkout={start}
            onAddExercise={addExercise}
            onCreateProgramFromWorkout={setInitialRoutine}
            onExportHistory={exportHistory}
            onExportCsv={exportCsv}
            onExportDraft={exportDraft}
            onReload={() => load()}
            onImportCompleteState={(record, noopKind, runs) => {
              if (record) {
                importUndo.save(record);
                setLastImport(record);
                setLastImportRun(runs.last);
                setPendingImport(runs.pending);
                setUndoAsk(false);
                setLastNoop(null);
              } else if (noopKind) {
                setLastNoop({ at: new Date().toISOString(), kind: noopKind });
              }
            }}
            onToast={setToast}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
