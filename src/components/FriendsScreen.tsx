import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  Copy,
  Download,
  Dumbbell,
  Eye,
  Flame,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  FriendsService,
  type Athlete,
  type FriendAthleteWorkouts,
  type FriendWorkout,
  type FriendWorkoutBreakdown,
  type FriendWorkoutSet,
  type FriendsData,
} from "../domain/FriendsService";
import { DateText } from "../domain/DateText";
import { LaidDupPlan } from "../domain/LaidDupPlan";
import {
  SHARED_TEMPLATES,
  SharedProgramBuilder,
  type SharedProgram,
} from "../domain/SharedProgram";
import { friendsApi } from "../services/FriendsApi";
import { CLOUD_URL, cloudState } from "../device/cloudSync";
import { fmt } from "../lib/model";
import { localDate } from "../lib/calendar";
import { quantity, workingSets } from "../lib/quantity";
import { useNow } from "../lib/useNow";
import type { Routine, Workout } from "../lib/types";
import { useLiveRoom } from "../lib/liveRoomContext";
import { FriendFeedSettings } from "../features/friends/FriendFeedSettings";
import { useHiddenFriendFeed } from "../features/friends/useHiddenFriendFeed";
import Modal from "./Modal";
import RoomInvite from "./RoomInvite";
import TogetherCard from "./TogetherCard";
import "../styles/friends.css";
import "../styles/friends-overview.css";

type FriendsTab = "friends" | "together" | "programs";
type CreateMode = "template" | "mine";

const initialCode = () =>
  new URLSearchParams(location.search).get("friend") ?? "";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();

function formatFeedVolume(volumeKg: number) {
  if (volumeKg >= 1000) return `${fmt(Math.round(volumeKg / 100) / 10)} т`;
  if (volumeKg > 0) return `${fmt(volumeKg)} кг`;
  return "без внешнего веса";
}

function formatSetResult(set: FriendWorkoutSet) {
  if (typeof set.durationSeconds === "number") return `${set.durationSeconds} с`;
  if (typeof set.assistanceKg === "number") return `−${fmt(set.assistanceKg)} кг × ${set.reps}`;
  if (set.weightKg > 0) return `${fmt(set.weightKg)} кг × ${set.reps}`;
  return `Свой вес × ${set.reps}`;
}

function setKindLabel(set: FriendWorkoutSet) {
  if (set.warmup || set.kind === "warmup") return "Разм.";
  if (set.kind === "dropset") return "Дроп";
  if (set.kind === "myorep") return "Мио";
  return "";
}

function Avatar({
  athlete,
  online = false,
  small = false,
}: {
  athlete: Pick<Athlete, "displayName">;
  online?: boolean;
  small?: boolean;
}) {
  return (
    <span
      className={`friend-avatar ${small ? "small" : ""} ${online ? "is-online" : ""}`}
      aria-hidden="true"
    >
      {initials(athlete.displayName)}
    </span>
  );
}

export default function FriendsScreen({
  accountId,
  onProfile,
  onAthlete,
  workouts = [],
  routines = [],
  timeZone,
  roomInvite = null,
  onRoomInviteHandled = () => {},
  onToast = () => {},
  workoutActive = false,
  onWorkout = () => {},
  onSaveRoutine,
  onStartRoutine,
  onOpenPrograms,
}: {
  accountId: string;
  onProfile: () => void;
  onAthlete: (id: string) => void;
  workouts?: Workout[];
  routines?: Routine[];
  timeZone?: string;
  roomInvite?: string | null;
  onRoomInviteHandled?: () => void;
  onToast?: (text: string) => void;
  workoutActive?: boolean;
  onWorkout?: () => void;
  onSaveRoutine?: (routine: Routine) => Promise<Routine>;
  onStartRoutine?: (routine: Routine) => void;
  onOpenPrograms?: () => void;
}) {
  const { room, create: createRoom } = useLiveRoom();
  const [tab, setTab] = useState<FriendsTab>(() =>
    roomInvite || room ? "together" : "friends",
  );
  const [data, setData] = useState<FriendsData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [code, setCode] = useState(initialCode);
  const [inviteOpen, setInviteOpen] = useState(() => Boolean(initialCode()));
  const inviteInput = useRef<HTMLInputElement>(null);
  const focusInvitation = useRef(false);
  const feedHeading = useRef<HTMLHeadingElement>(null);
  const [removing, setRemoving] = useState<Athlete | null>(null);
  const [feedFilterId, setFeedFilterId] = useState<string>("all");
  const [athleteModal, setAthleteModal] = useState<{
    athlete: Athlete;
    data: FriendAthleteWorkouts | null;
    loading: boolean;
    error: string;
  } | null>(null);
  const [breakdownModal, setBreakdownModal] = useState<{
    workoutId: string;
    athleteId: string;
    data: FriendWorkoutBreakdown | null;
    loading: boolean;
    error: string;
  } | null>(null);
  const athleteRequest = useRef<AbortController | null>(null);
  const breakdownRequest = useRef<AbortController | null>(null);
  const closeAthleteModal = useCallback(() => {
    athleteRequest.current?.abort();
    setAthleteModal(null);
  }, []);
  const closeBreakdownModal = useCallback(() => {
    breakdownRequest.current?.abort();
    setBreakdownModal(null);
  }, []);

  // Модалка «Поделиться / Создать общую программу»
  const [programModal, setProgramModal] = useState<CreateMode | null>(null);
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<"laid_dup" | "upper_lower" | "ppl" | "fullbody">("laid_dup");
  const [selectedRoutineId, setSelectedRoutineId] = useState<string>("");
  const [customTitle, setCustomTitle] = useState("");
  const [adoptImmediately, setAdoptImmediately] = useState(true);

  const [cloudToken, setCloudToken] = useState(() =>
    import.meta.env.MODE === "device" ? (cloudState()?.token ?? null) : null,
  );
  const generation = useRef(0);
  const receivedAt = useRef(0);
  const mounted = useRef(true);
  const mutating = useRef(false);
  const reduced = useReducedMotion();
  const connected =
    import.meta.env.MODE !== "device" || !!(CLOUD_URL && cloudToken);
  const today = useMemo(() => localDate(new Date(), timeZone), [timeZone]);

  useEffect(() => {
    if (roomInvite) setTab("together");
  }, [roomInvite]);

  useEffect(() => {
    if (!inviteOpen || !focusInvitation.current) return;
    focusInvitation.current = false;
    inviteInput.current?.focus();
  }, [inviteOpen]);

  useEffect(() => {
    if (import.meta.env.MODE !== "device") return;
    const changed = () => setCloudToken(cloudState()?.token ?? null);
    window.addEventListener("tyaga:cloud", changed);
    return () => window.removeEventListener("tyaga:cloud", changed);
  }, []);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = ++generation.current;
    const next = await friendsApi.request<FriendsData>(
      "/api/friends",
      "GET",
      undefined,
      signal,
    );
    if (!mounted.current || signal?.aborted || version !== generation.current)
      return;
    receivedAt.current = Date.now();
    setData(next);
    setError("");
    return next;
  }, []);

  useEffect(() => {
    mounted.current = true;
    generation.current++;
    setData(null);
    closeAthleteModal();
    closeBreakdownModal();
    if (!connected) return;
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState !== "visible" || mutating.current) return;
      void refresh(controller.signal).catch((e) => {
        if (!controller.signal.aborted && mounted.current)
          setError(
            e instanceof Error ? e.message : "Не удалось загрузить друзей",
          );
      });
    };
    load();
    const interval = window.setInterval(load, 20000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    return () => {
      mounted.current = false;
      controller.abort();
      athleteRequest.current?.abort();
      breakdownRequest.current?.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
    };
  }, [refresh, connected, cloudToken, closeAthleteModal, closeBreakdownModal]);

  const hasAccess = (id: string) => !!data && (data.me.id === id || data.friends.some((friend) => friend.id === id));
  const athleteAllowed = !!athleteModal && hasAccess(athleteModal.athlete.id);
  const breakdownAllowed = !!breakdownModal && hasAccess(breakdownModal.athleteId);
  useEffect(() => {
    if (!athleteAllowed) closeAthleteModal();
    if (!breakdownAllowed) closeBreakdownModal();
  }, [athleteAllowed, breakdownAllowed, closeAthleteModal, closeBreakdownModal]);

  async function perform(
    path: string,
    method: string,
    body: unknown,
    message: string,
    after?: () => void,
  ) {
    if (mutating.current) return false;
    mutating.current = true;
    ++generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await friendsApi.request(path, method, body);
      if (!mounted.current) return false;
      after?.();
      if (message) setNotice(message);
      try {
        await refresh();
      } catch {
        if (mounted.current) setError("Сохранено, но список не обновился.");
      }
      return true;
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error ? e.message : "Не удалось выполнить действие",
        );
      return false;
    } finally {
      mutating.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function clearInviteQuery() {
    const url = new URL(location.href);
    if (!url.searchParams.has("friend")) return;
    url.searchParams.delete("friend");
    history.replaceState(
      history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }

  async function copyMyCode() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.me.inviteCode);
      setNotice("Код скопирован");
    } catch {
      setError("Не удалось скопировать код");
    }
  }

  async function shareInvite() {
    if (!data) return;
    const url = new URL(
      import.meta.env.MODE === "device" ? CLOUD_URL : location.origin,
    );
    url.searchParams.set("friend", data.me.inviteCode);
    try {
      if (navigator.share) {
        await navigator.share({
          title: "Тяга · друзья",
          text: `Добавляйся в друзья в Тяге. Код: ${data.me.inviteCode}`,
          url: url.href,
        });
      } else {
        await navigator.clipboard.writeText(url.href);
        setNotice("Ссылка скопирована");
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setError("Не удалось поделиться ссылкой");
    }
  }

  const sendFriendRequest = (e: FormEvent) => {
    e.preventDefault();
    const value = FriendsService.inviteCode(code);
    if (!value) {
      setError("Введи 12-значный код или ссылку друга");
      return;
    }
    void perform(
      "/api/friends/requests",
      "POST",
      { code: value },
      "Заявка отправлена",
      () => {
        clearInviteQuery();
        setCode("");
      },
    );
  };

  async function openAthleteWorkouts(friend: Athlete) {
    athleteRequest.current?.abort();
    const controller = new AbortController();
    athleteRequest.current = controller;
    setAthleteModal({ athlete: friend, data: null, loading: true, error: "" });
    try {
      const result = await friendsApi.request<FriendAthleteWorkouts>(
        `/api/friends/athletes/${encodeURIComponent(friend.id)}/workouts`,
        "GET", undefined, controller.signal,
      );
      if (!mounted.current || controller.signal.aborted) return;
      setAthleteModal({ athlete: result.athlete, data: result, loading: false, error: "" });
    } catch (e) {
      if (!mounted.current || controller.signal.aborted) return;
      setAthleteModal((prev) =>
        prev && prev.athlete.id === friend.id
          ? {
              ...prev,
              loading: false,
              error: e instanceof Error ? e.message : "Не удалось загрузить тренировки друга",
            }
          : prev,
      );
    }
  }

  async function openBreakdown(item: FriendWorkout) {
    breakdownRequest.current?.abort();
    const controller = new AbortController();
    breakdownRequest.current = controller;
    const { id: workoutId, athleteId } = item;
    setBreakdownModal({ workoutId, athleteId, data: null, loading: true, error: "" });
    try {
      const result = await friendsApi.request<FriendWorkoutBreakdown>(
        `/api/friends/workouts/${encodeURIComponent(workoutId)}`,
        "GET", undefined, controller.signal,
      );
      if (!mounted.current || controller.signal.aborted) return;
      setBreakdownModal({ workoutId, athleteId, data: result, loading: false, error: "" });
    } catch (e) {
      if (!mounted.current || controller.signal.aborted) return;
      setBreakdownModal((prev) =>
        prev && prev.workoutId === workoutId
          ? {
              ...prev,
              loading: false,
              error: e instanceof Error ? e.message : "Не удалось загрузить разбор тренировки",
            }
          : prev,
      );
    }
  }

  async function toggleKudos(target: FriendWorkout) {
    const nextGiven = !target.hasGivenKudos;
    const patch = (item: FriendWorkout): FriendWorkout =>
      item.id === target.id
        ? {
            ...item,
            hasGivenKudos: nextGiven,
            kudosCount: Math.max(0, item.kudosCount + (nextGiven ? 1 : -1)),
          }
        : item;
    const revert = (item: FriendWorkout): FriendWorkout =>
      item.id === target.id ? target : item;

    setData((prev) => (prev ? { ...prev, feed: prev.feed.map(patch) } : prev));
    setAthleteModal((prev) =>
      prev?.data
        ? { ...prev, data: { ...prev.data, workouts: prev.data.workouts.map(patch) } }
        : prev,
    );
    setBreakdownModal((prev) =>
      prev?.data && prev.data.workout.id === target.id
        ? { ...prev, data: { ...prev.data, workout: patch(prev.data.workout) } }
        : prev,
    );

    try {
      await friendsApi.request(`/api/friends/kudos/${encodeURIComponent(target.id)}`, "PUT", {
        given: nextGiven,
      });
    } catch (e) {
      if (!mounted.current) return;
      setData((prev) => (prev ? { ...prev, feed: prev.feed.map(revert) } : prev));
      setAthleteModal((prev) =>
        prev?.data
          ? { ...prev, data: { ...prev.data, workouts: prev.data.workouts.map(revert) } }
          : prev,
      );
      setBreakdownModal((prev) =>
        prev?.data && prev.data.workout.id === target.id
          ? { ...prev, data: { ...prev.data, workout: revert(prev.data.workout) } }
          : prev,
      );
      setError(e instanceof Error ? e.message : "Не удалось обновить респект");
    }
  }

  // Группируем свои программы: если есть цикл Дэвида Лейда — показываем его одной строкой + обычные рутины
  const shareableMine = useMemo(() => {
    const laidCycles = LaidDupPlan.cycles(routines);
    const nonLaid = routines.filter((r) => !LaidDupPlan.periodizationOf(r));
    const items: Array<{ id: string; title: string; meta: string; kind: "laid_dup" | "routine"; routine?: Routine }> = [];
    if (laidCycles.length > 0) {
      items.push({
        id: "__laid_dup__",
        title: "Дэвид Лейд · DUP",
        meta: "9 недель · 6 дней · мой цикл",
        kind: "laid_dup",
      });
    }
    for (const r of nonLaid) {
      items.push({
        id: r.id,
        title: r.name,
        meta: `${r.exercises.length} упр.`,
        kind: "routine",
        routine: r,
      });
    }
    return items;
  }, [routines]);

  function openProgramModal(mode: CreateMode, preselectedFriendId?: string) {
    setProgramModal(mode);
    setCustomTitle("");
    setAdoptImmediately(mode === "template");
    if (preselectedFriendId) {
      setSelectedFriends([preselectedFriendId]);
    } else if (data?.friends.length) {
      setSelectedFriends(data.friends.map((f) => f.id));
    } else {
      setSelectedFriends([]);
    }
    if (mode === "mine" && shareableMine.length > 0) {
      setSelectedRoutineId(shareableMine[0].id);
    }
  }

  async function saveMaterializedProgram(program: Pick<SharedProgram, "title" | "kind" | "payload">) {
    if (!onSaveRoutine) return;
    const est = LaidDupPlan.estimates(workouts, today);
    const maxes = {
      squat: est.squat ?? 100,
      bench: est.bench ?? 80,
      deadlift: est.deadlift ?? 120,
      ohp: est.ohp ?? 55,
    };
    const nextRoutines = SharedProgramBuilder.materialize(program, today, maxes);
    for (const routine of nextRoutines) {
      await onSaveRoutine(routine);
    }
  }

  async function handleCreateSharedProgram(e: FormEvent) {
    e.preventDefault();
    if (!programModal) return;

    let title: string;
    let kind: SharedProgram["kind"] = "template";
    let payload: SharedProgram["payload"] = {};

    if (programModal === "template") {
      const tpl = SHARED_TEMPLATES.find((t) => t.id === templateId)!;
      title = customTitle.trim() || tpl.title;
      kind = tpl.kind;
      payload =
        tpl.id === "laid_dup"
          ? { templateId: "laid_dup", laidRhythm: "6x1", laidExtras: true }
          : { templateId: tpl.id, routines: tpl.routines };
    } else {
      const picked = shareableMine.find((x) => x.id === selectedRoutineId);
      if (!picked) {
        setError("Выбери программу");
        return;
      }
      title = customTitle.trim() || picked.title;
      if (picked.kind === "laid_dup") {
        kind = "laid_dup";
        payload = { templateId: "laid_dup", laidRhythm: "6x1", laidExtras: true };
      } else if (picked.routine) {
        kind = "routine";
        payload = { routines: [SharedProgramBuilder.fromRoutine(picked.routine)] };
      }
    }

    const ok = await perform(
      "/api/friends/programs",
      "POST",
      {
        title,
        kind,
        payload,
        friendIds: selectedFriends,
        ownerAdopted: programModal === "mine" ? true : adoptImmediately,
      },
      programModal === "mine" ? "Программа отправлена" : "Общая программа создана",
      () => {
        setProgramModal(null);
        setTab("programs");
      },
    );

    if (ok && programModal === "template" && adoptImmediately) {
      try {
        await saveMaterializedProgram({ title, kind, payload });
        onToast("Программа добавлена в «Программы»");
      } catch {
        setError("Общая программа создана, но не удалось добавить в локальный план");
      }
    }
  }

  async function handleAdoptProgram(program: SharedProgram) {
    try {
      await saveMaterializedProgram(program);
      await perform(
        `/api/friends/programs/${encodeURIComponent(program.id)}/adopt`,
        "POST",
        {},
        "Программа добавлена в «Программы»",
      );
      onToast("Добавлено в «Программы»");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось добавить программу");
    }
  }

  function startSharedProgram(program: SharedProgram) {
    if (program.kind === "laid_dup" || program.payload.templateId === "laid_dup") {
      const laid = LaidDupPlan.cycles(routines)[0];
      if (laid?.length && onStartRoutine) {
        onStartRoutine(laid[0]);
        return;
      }
    }
    const specName = program.payload.routines?.[0]?.name ?? program.title;
    const match = routines.find(
      (r) => r.name === specName || r.notes?.includes(program.title),
    );
    if (match && onStartRoutine) {
      onStartRoutine(match);
      return;
    }
    onOpenPrograms?.();
  }

  const sharedPrograms = data?.sharedPrograms ?? [];
  const currentYear = today.slice(0, 4);
  const clock = useNow(!!data?.friends.some((friend) => friend.activeUntil > data.serverTime), 5000);
  const presenceTime = data ? data.serverTime + Math.max(0, clock - receivedAt.current) : clock;
  const currentAthlete = data?.friends.find((friend) => friend.id === athleteModal?.athlete.id);
  const sortedFriends = useMemo(() => {
    if (!data) return [];
    return [...data.friends].sort((a, b) => {
      const onlineDiff =
        Number(FriendsService.isOnline(b, presenceTime)) - Number(FriendsService.isOnline(a, presenceTime));
      return onlineDiff || a.displayName.localeCompare(b.displayName, "ru");
    });
  }, [data, presenceTime]);
  const { hidden, setHidden } = useHiddenFriendFeed(accountId, data?.me.id);
  const friendIds = useMemo(() => new Set(data?.friends.map((friend) => friend.id)), [data?.friends]);
  const feedFriends = sortedFriends.filter((friend) => !hidden.has(friend.id));
  const activeFeedFilter = friendIds.has(feedFilterId) && !hidden.has(feedFilterId) ? feedFilterId : "all";
  const setFeedHidden = (friend: Athlete, hide: boolean) => {
    if (!setHidden(friend.id, hide)) {
      setError("Не удалось сохранить настройку ленты на этом устройстве");
      return;
    }
    setNotice(hide ? "Тренировки друга скрыты в ленте" : "Тренировки друга снова видны в ленте");
  };
  useEffect(() => {
    if (data && feedFilterId !== activeFeedFilter) setFeedFilterId(activeFeedFilter);
  }, [data, feedFilterId, activeFeedFilter]);
  const friendWorkoutsFeed = useMemo(() => {
    const items = data?.feed.filter((item) => friendIds.has(item.athleteId) && !hidden.has(item.athleteId)) ?? [];
    if (activeFeedFilter === "all") return items.slice(0, 15);
    return items.filter((item) => item.athleteId === activeFeedFilter).slice(0, 15);
  }, [data?.feed, friendIds, hidden, activeFeedFilter]);
  const trainingNow = sortedFriends.filter((friend) => FriendsService.isOnline(friend, presenceTime)).length;
  const showInvitation = inviteOpen || data?.friends.length === 0;
  const jumpToFeed = () => {
    const target = feedHeading.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
  };

  return (
    <div className="friends-screen friends-v2">
      <header className="screen-head friends-heading">
        <h1>Друзья</h1>
        <div className="friends-heading-actions">
          {data && tab === "friends" && data.friends.length > 0 && (
            <button
              type="button"
              className="button secondary friends-invite-toggle"
              aria-expanded={inviteOpen}
              aria-controls="friends-invitation"
              onClick={() => {
                focusInvitation.current = !inviteOpen;
                setInviteOpen(!inviteOpen);
              }}
            >
              <UserPlus size={16} aria-hidden="true" />
              Добавить друга
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Обновить"
            disabled={busy || refreshing || !connected}
            onClick={async () => {
              setRefreshing(true);
              try {
                await refresh();
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : "Не удалось обновить",
                );
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className={notice ? "friends-feedback" : "sr-only"} aria-live="polite">
        {notice && (
          <p className="friends-notice">
            <CheckCheck size={17} aria-hidden="true" />
            {notice}
          </p>
        )}
      </div>

      {error && (
        <p className="form-error friends-error" role="alert">
          {error}
        </p>
      )}

      {!connected ? (
        <section className="friends-empty">
          <Users size={30} aria-hidden="true" />
          <h2>Нужно облако</h2>
          <p>Подключи аккаунт в профиле, чтобы добавлять друзей и тренироваться вместе.</p>
          <button type="button" className="button primary" onClick={onProfile}>
            Открыть профиль
          </button>
        </section>
      ) : !data ? (
        <div className="friends-empty" role="status">
          {error ? "Нет связи" : "Загрузка…"}
        </div>
      ) : (
        <>
          <div
            className="friends-tabs"
            role="tablist"
            aria-label="Разделы друзей"
            onKeyDown={(e) => {
              const order: FriendsTab[] = ["friends", "together", "programs"];
              const idx = order.indexOf(tab);
              let nextIdx: number;
              if (e.key === "ArrowRight") nextIdx = (idx + 1) % order.length;
              else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + order.length) % order.length;
              else if (e.key === "Home") nextIdx = 0;
              else if (e.key === "End") nextIdx = order.length - 1;
              else return;
              e.preventDefault();
              const next = order[nextIdx];
              setTab(next);
              document.getElementById(`friends-tab-${next}`)?.focus();
            }}
          >
            <button
              id="friends-tab-friends"
              type="button"
              role="tab"
              tabIndex={tab === "friends" ? 0 : -1}
              aria-selected={tab === "friends"}
              aria-controls="friends-panel-friends"
              onClick={() => setTab("friends")}
            >
              <span>Друзья</span>
              <b className="friends-tab-count">{data.friends.length}</b>
            </button>
            <button
              id="friends-tab-together"
              type="button"
              role="tab"
              tabIndex={tab === "together" ? 0 : -1}
              aria-selected={tab === "together"}
              aria-controls="friends-panel-together"
              onClick={() => setTab("together")}
            >
              <span>Вместе</span>
              {room ? <i className="friends-tab-live-dot" aria-label="Активная комната" /> : null}
            </button>
            <button
              id="friends-tab-programs"
              type="button"
              role="tab"
              tabIndex={tab === "programs" ? 0 : -1}
              aria-selected={tab === "programs"}
              aria-controls="friends-panel-programs"
              onClick={() => setTab("programs")}
            >
              <span>Программы</span>
              {sharedPrograms.length > 0 ? (
                <b className="friends-tab-count">{sharedPrograms.length}</b>
              ) : null}
            </button>
          </div>

          {tab === "friends" && data.requests.length > 0 && (
            <section className="friend-requests-v2" aria-label="Заявки в друзья">
              <div className="friends-block-head">
                <h2>Заявки</h2>
                <span className="friends-pill-count">{data.requests.length}</span>
              </div>
              <AnimatePresence initial={false}>
                {data.requests.map((item) => (
                  <m.div
                    key={item.id}
                    className="friend-request-row"
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reduced ? 0 : 0.16 }}
                  >
                    <Avatar athlete={item} small />
                    <div className="friend-row-info">
                      <b>{item.displayName}</b>
                      <span>
                        {item.direction === "incoming"
                          ? "Входящая заявка"
                          : "Заявка отправлена"}
                      </span>
                    </div>
                    <div className="friend-row-actions">
                      {item.direction === "incoming" && (
                        <button
                          type="button"
                          className="button primary"
                          disabled={busy}
                          onClick={() =>
                            void perform(
                              `/api/friends/connections/${item.id}`,
                              "PUT",
                              {},
                              "Добавлен в друзья",
                            )
                          }
                        >
                          <Check size={16} aria-hidden="true" />
                          Принять
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`${item.direction === "incoming" ? "Отклонить заявку" : "Отменить заявку"}: ${item.displayName}`}
                        disabled={busy}
                        onClick={() =>
                          void perform(
                            `/api/friends/connections/${item.id}`,
                            "DELETE",
                            {},
                            "Заявка удалена",
                          )
                        }
                      >
                        <X size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </m.div>
                ))}
              </AnimatePresence>
            </section>
          )}

          <div id="friends-panel-friends" className="friends-tab-body" role="tabpanel" aria-labelledby="friends-tab-friends" hidden={tab !== "friends"}>
            {tab === "friends" && (
              <>
                <section id="friends-invitation" className="friends-add-card" aria-labelledby="friends-invite-heading" hidden={!showInvitation}>
                  <h2 id="friends-invite-heading">Добавить друга</h2>
                  <form className="friends-add-form" onSubmit={sendFriendRequest}>
                    <div className="friends-add-field">
                      <label htmlFor="friend-code-input">Код или ссылка друга</label>
                      <input
                        id="friend-code-input"
                        ref={inviteInput}
                        aria-describedby="friends-invite-privacy"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="Например, A1B2-C3D4-E5F6"
                        autoCapitalize="characters"
                        autoComplete="off"
                      />
                    </div>
                    <button
                      type="submit"
                      className="button primary"
                      disabled={busy || !code.trim()}
                    >
                      <UserPlus size={16} aria-hidden="true" />
                      Отправить заявку
                    </button>
                  </form>
                  <div className="friends-my-code-row">
                    <span className="my-code-label">Мой код:</span>
                    <code className="my-code-value">
                      {data.me.inviteCode.match(/.{1,4}/g)?.join("–")}
                    </code>
                    <div className="my-code-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Скопировать мой код"
                        title="Скопировать код"
                        onClick={() => void copyMyCode()}
                      >
                        <Copy size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="button secondary my-code-share"
                        onClick={() => void shareInvite()}
                      >
                        <Share2 size={15} aria-hidden="true" />
                        Поделиться
                      </button>
                    </div>
                  </div>
                  <p className="friends-invite-privacy" id="friends-invite-privacy">Друзьям видны твой статус тренировки и выполненные упражнения. Заметки остаются личными.</p>
                </section>

                {!data.friends.length ? (
                  <div className="friends-empty-clean">
                    <Users size={26} aria-hidden="true" />
                    <p>Пока нет друзей — отправь заявку по коду выше.</p>
                  </div>
                ) : (
                  <div className="friends-overview">
                    <section className="friends-people" aria-labelledby="friends-people-heading">
                      <div className="friends-overview-heading">
                        <div>
                          <h2 id="friends-people-heading">Мои друзья</h2>
                          <p>Всего: {sortedFriends.length}{trainingNow > 0 ? ` · На тренировке: ${trainingNow}` : ""}</p>
                        </div>
                        <button className="button secondary friends-feed-jump" type="button" onClick={jumpToFeed}>
                          К ленте <ChevronDown size={16} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="friends-list-v2">
                        {sortedFriends.map((friend) => {
                          const online = FriendsService.isOnline(friend, presenceTime);
                          return (
                            <article
                              key={friend.id}
                              className={`friend-row-card ${online ? "is-online" : ""}`}
                            >
                              <div className="friend-row-main">
                                <Avatar athlete={friend} online={online} />
                                <div className="friend-row-info">
                                  <div className="friend-name-row">
                                    <h3>
                                      <button className="friend-profile-link" onClick={() => onAthlete(friend.id)} type="button">
                                        {friend.displayName}
                                      </button>
                                    </h3>
                                    {online ? (
                                      <m.span
                                        className="friend-online-pill"
                                        initial={reduced ? false : { opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        transition={{ duration: reduced ? 0 : 0.18 }}
                                      >
                                        <i className="friend-online-dot" aria-hidden="true" />
                                        На тренировке
                                      </m.span>
                                    ) : null}
                                  </div>
                                  {online && friend.focus && friend.focus !== "Тренируется сейчас" ? (
                                    <span className="friend-online-focus">
                                      <Zap size={13} aria-hidden="true" />
                                      {friend.focus}
                                    </span>
                                  ) : null}
                                  <span>
                                    <Dumbbell size={13} aria-hidden="true" />
                                    {quantity(friend.weekWorkouts, "тренировка", "тренировки", "тренировок")} за неделю
                                  </span>
                                </div>
                              </div>
                              <div className="friend-card-actions">
                                <button
                                  type="button"
                                  className="button secondary friend-card-primary"
                                  aria-label={`Тренировки друга: ${friend.displayName}`}
                                  onClick={() => void openAthleteWorkouts(friend)}
                                >
                                  <Eye size={14} aria-hidden="true" />
                                  Тренировки
                                </button>
                                <button
                                  type="button"
                                  className="button secondary friend-card-primary"
                                  aria-label={`Вместе: ${friend.displayName}`}
                                  onClick={() => {
                                    setTab("together");
                                    if (!room) void createRoom();
                                  }}
                                >
                                  <Play size={14} aria-hidden="true" />
                                  Вместе
                                </button>
                                <button
                                  type="button"
                                  className="icon-button friend-card-utility"
                                  aria-label={`Поделиться программой: ${friend.displayName}`}
                                  title="Поделиться программой"
                                  onClick={() =>
                                    openProgramModal(
                                      shareableMine.length ? "mine" : "template",
                                      friend.id,
                                    )
                                  }
                                >
                                  <Share2 size={16} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="icon-button friend-remove-btn"
                                  aria-label={`Удалить друга: ${friend.displayName}`}
                                  title="Удалить из друзей"
                                  disabled={busy}
                                  onClick={() => setRemoving(friend)}
                                >
                                  <Trash2 size={16} aria-hidden="true" />
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>

                    <section className="friends-feed-section" aria-labelledby="friends-feed-heading">
                      <div className="friends-overview-heading">
                        <div>
                          <h2 id="friends-feed-heading" ref={feedHeading} tabIndex={-1}>Тренировки друзей</h2>
                          <p>Завершённые за последние 30 дней</p>
                        </div>
                        {friendWorkoutsFeed.length > 0 ? (
                          <span className="friends-tab-count">{friendWorkoutsFeed.length}</span>
                        ) : null}
                      </div>
                      <FriendFeedSettings friends={sortedFriends} hidden={hidden} onChange={setFeedHidden} />
                      {feedFriends.length > 1 && (
                        <div className="friends-feed-filters" role="group" aria-label="Фильтр по другу">
                          <button
                            type="button"
                            className="friend-filter-chip"
                            aria-pressed={activeFeedFilter === "all"}
                            onClick={() => setFeedFilterId("all")}
                          >
                            Все
                          </button>
                          {feedFriends.map((friend) => (
                            <button
                              key={friend.id}
                              type="button"
                              className="friend-filter-chip"
                              aria-pressed={activeFeedFilter === friend.id}
                              onClick={() => setFeedFilterId(friend.id)}
                            >
                              {friend.displayName}
                            </button>
                          ))}
                        </div>
                      )}
                      {!friendWorkoutsFeed.length ? (
                        <p className="friends-feed-empty">
                          {feedFriends.length === 0
                            ? "Лента скрыта. Вернуть тренировки можно в настройках ленты."
                            : activeFeedFilter === "all"
                              ? "Пока нет завершённых тренировок."
                              : "У этого друга пока нет завершённых тренировок за 30 дней."}
                        </p>
                      ) : (
                        <m.div
                          key={activeFeedFilter}
                          className="friends-feed-list"
                          initial={reduced ? false : { opacity: 0.65, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: reduced ? 0 : 0.18, ease: "easeOut" }}
                        >
                          {friendWorkoutsFeed.map((item) => (
                            <article key={item.id} className="friend-feed-card">
                              <div className="friend-feed-top">
                                <div className="friend-feed-author">
                                  <Avatar athlete={item} small />
                                  <button type="button" className="friend-profile-link friend-feed-author-name" onClick={() => onAthlete(item.athleteId)}>
                                    {item.displayName}
                                  </button>
                                </div>
                                <time className="friend-feed-date" dateTime={item.date}>
                                  {DateText.dayInYear(item.date, currentYear)}
                                </time>
                              </div>
                              <h3 className="friend-feed-title">{item.name || "Тренировка"}</h3>
                              <p className="friend-feed-stats">
                                <span>{workingSets(item.setsCount)}</span>
                                <span>·</span>
                                <span>{item.duration} мин</span>
                                <span>·</span>
                                <span>{formatFeedVolume(item.volumeKg)}</span>
                              </p>
                              <div className="friend-feed-actions">
                                <button
                                  type="button"
                                  className="button secondary"
                                  aria-label={`Упражнения: ${item.name || "Тренировка"}`}
                                  onClick={() => void openBreakdown(item)}
                                >
                                  <Eye size={14} aria-hidden="true" />
                                  Упражнения
                                </button>
                                <button
                                  type="button"
                                  className={`button secondary friend-kudos-btn ${item.hasGivenKudos ? "is-given" : ""}`}
                                  aria-label={`Респект: ${item.displayName}, ${item.name || "Тренировка"}`}
                                  aria-pressed={item.hasGivenKudos}
                                  onClick={() => void toggleKudos(item)}
                                >
                                  <Flame size={14} aria-hidden="true" />
                                  <span>Респект{item.kudosCount > 0 ? ` · ${item.kudosCount}` : ""}</span>
                                </button>
                              </div>
                            </article>
                          ))}
                        </m.div>
                      )}
                    </section>
                  </div>
                )}
              </>
            )}
          </div>

          <div id="friends-panel-together" className="friends-tab-body" role="tabpanel" aria-labelledby="friends-tab-together" hidden={tab !== "together"}>
            {tab === "together" && (
              <>
              {roomInvite && (
                <RoomInvite
                  code={roomInvite}
                  onDone={onRoomInviteHandled}
                  onToast={onToast}
                />
              )}
              <TogetherCard
                workoutActive={workoutActive}
                onWorkout={onWorkout}
                onToast={onToast}
                quietErrors={!!roomInvite}
              />
              </>
            )}
          </div>

          <div id="friends-panel-programs" className="friends-tab-body" role="tabpanel" aria-labelledby="friends-tab-programs" hidden={tab !== "programs"}>
            {tab === "programs" && (
              <>
              <div className="shared-programs-toolbar">
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => openProgramModal("template")}
                >
                  <Plus size={16} aria-hidden="true" />
                  Общая программа
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || !shareableMine.length}
                  onClick={() => openProgramModal("mine")}
                >
                  <Share2 size={15} aria-hidden="true" />
                  Поделиться своей
                </button>
              </div>

              {!sharedPrograms.length ? (
                <div className="friends-empty-clean">
                  <CalendarDays size={26} aria-hidden="true" />
                  <p>Создай общую программу (например, Дэвида Лейда) или поделись своей.</p>
                </div>
              ) : (
                <div className="shared-programs-list">
                  {sharedPrograms.map((program) => (
                    <article key={program.id} className="shared-program-card">
                      <div className="shared-program-head">
                        <div>
                          <div className="shared-program-title-row">
                            <h3>{program.title}</h3>
                            <span className="shared-program-badge">
                              {SharedProgramBuilder.summary(program)}
                            </span>
                          </div>
                          <span className="shared-program-owner">
                            {program.isOwner ? "Создана тобой" : `От ${program.ownerName}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="icon-button friend-remove-btn"
                          aria-label={program.isOwner ? `Удалить программу: ${program.title}` : `Выйти из программы: ${program.title}`}
                          title={program.isOwner ? "Удалить" : "Выйти"}
                          disabled={busy}
                          onClick={() =>
                            void perform(
                              `/api/friends/programs/${encodeURIComponent(program.id)}`,
                              "DELETE",
                              {},
                              program.isOwner ? "Программа удалена" : "Ты вышел из программы",
                            )
                          }
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="shared-program-members">
                        {program.members.map((member) => (
                          <span
                            key={member.accountId}
                            className={`shared-member-pill${member.adopted ? " is-adopted" : ""}`}
                          >
                            {member.adopted ? <Check size={12} aria-hidden="true" /> : null}
                            <b>{member.accountId === data.me.id ? "Ты" : member.displayName}</b>
                            <small>{member.weekWorkouts} тр./нед</small>
                          </span>
                        ))}
                      </div>

                      <div className="shared-program-actions">
                        {!program.adoptedByMe ? (
                          <button
                            type="button"
                            className="button primary"
                            disabled={busy}
                            onClick={() => void handleAdoptProgram(program)}
                          >
                            <Download size={15} aria-hidden="true" />
                            Добавить себе и тренироваться
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="button primary"
                              onClick={() => startSharedProgram(program)}
                            >
                              <Play size={15} aria-hidden="true" />
                              Тренироваться
                            </button>
                            {onOpenPrograms ? (
                              <button
                                type="button"
                                className="button secondary"
                                onClick={onOpenPrograms}
                              >
                                В программы
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              </>
            )}
          </div>
        </>
      )}

      {programModal && (
        <Modal
          title={programModal === "mine" ? "Поделиться программой" : "Общая программа"}
          onClose={() => setProgramModal(null)}
        >
          <form className="shared-program-form" onSubmit={(e) => void handleCreateSharedProgram(e)}>
            <div className="shared-mode-switch" role="group" aria-label="Источник программы">
              <button
                type="button"
                aria-pressed={programModal === "template"}
                onClick={() => setProgramModal("template")}
              >
                Готовый шаблон
              </button>
              <button
                type="button"
                aria-pressed={programModal === "mine"}
                disabled={!shareableMine.length}
                onClick={() => {
                  setProgramModal("mine");
                  if (!selectedRoutineId && shareableMine[0]) {
                    setSelectedRoutineId(shareableMine[0].id);
                  }
                }}
              >
                Моя программа
              </button>
            </div>

            {programModal === "template" ? (
              <div className="template-picker-grid">
                {SHARED_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`template-pick-card${templateId === tpl.id ? " is-selected" : ""}`}
                    aria-pressed={templateId === tpl.id}
                    onClick={() => setTemplateId(tpl.id)}
                  >
                    <b>{tpl.title}</b>
                    <span>{tpl.meta}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="template-picker-grid">
                {shareableMine.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`template-pick-card${selectedRoutineId === item.id ? " is-selected" : ""}`}
                    aria-pressed={selectedRoutineId === item.id}
                    onClick={() => setSelectedRoutineId(item.id)}
                  >
                    <b>{item.title}</b>
                    <span>{item.meta}</span>
                  </button>
                ))}
              </div>
            )}

            <label className="shared-field">
              <span>Название (необязательно)</span>
              <input
                value={customTitle}
                maxLength={80}
                placeholder={
                  programModal === "template"
                    ? SHARED_TEMPLATES.find((t) => t.id === templateId)?.title
                    : shareableMine.find((x) => x.id === selectedRoutineId)?.title
                }
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </label>

            {data && data.friends.length > 0 && (
              <div className="shared-friends-picker">
                <span className="shared-field-label">С кем тренироваться</span>
                <div className="shared-friends-chips">
                  {data.friends.map((friend) => {
                    const active = selectedFriends.includes(friend.id);
                    return (
                      <button
                        key={friend.id}
                        type="button"
                        className={`shared-friend-chip${active ? " is-selected" : ""}`}
                        aria-pressed={active}
                        onClick={() =>
                          setSelectedFriends((prev) =>
                            active
                              ? prev.filter((id) => id !== friend.id)
                              : [...prev, friend.id],
                          )
                        }
                      >
                        {active ? <Check size={14} aria-hidden="true" /> : null}
                        <span>{friend.displayName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {programModal === "template" && (
              <label className="shared-checkbox">
                <input
                  type="checkbox"
                  checked={adoptImmediately}
                  onChange={(e) => setAdoptImmediately(e.target.checked)}
                />
                <span>Сразу добавить себе в «Программы»</span>
              </label>
            )}

            <button
              type="submit"
              className="button primary full-width"
              disabled={busy || (programModal === "mine" && !selectedRoutineId)}
            >
              {programModal === "mine" ? "Отправить друзьям" : "Создать общую программу"}
            </button>
          </form>
        </Modal>
      )}

      {athleteModal && athleteAllowed && !breakdownAllowed && (
        <Modal
          title={`Тренировки · ${athleteModal.athlete.displayName}`}
          wide
          onClose={closeAthleteModal}
        >
          <div className="friend-history-modal">
            {currentAthlete && FriendsService.isOnline(currentAthlete, presenceTime) ? (
              <p className="friend-history-online">
                <i className="friend-online-dot" aria-hidden="true" />
                <span>
                  На тренировке{currentAthlete.focus && currentAthlete.focus !== "Тренируется сейчас" ? ` · ${currentAthlete.focus}` : ""}
                </span>
              </p>
            ) : null}

            {athleteModal.loading ? (
              <p className="friends-feed-empty" role="status">
                Загрузка тренировок…
              </p>
            ) : athleteModal.error ? (
              <p className="form-error" role="alert">
                {athleteModal.error}
              </p>
            ) : !athleteModal.data?.workouts.length ? (
              <p className="friends-feed-empty">Завершённых тренировок пока нет.</p>
            ) : (
              <div className="friends-feed-list">
                {athleteModal.data.workouts.map((item) => (
                  <article key={item.id} className="friend-feed-card">
                    <div className="friend-feed-top">
                      <h3 className="friend-feed-title">{item.name || "Тренировка"}</h3>
                      <span className="friend-feed-date">
                        {DateText.dayInYear(item.date, currentYear)}
                      </span>
                    </div>
                    <p className="friend-feed-stats">
                      <span>{workingSets(item.setsCount)}</span>
                      <span>·</span>
                      <span>{item.duration} мин</span>
                      <span>·</span>
                      <span>{formatFeedVolume(item.volumeKg)}</span>
                    </p>
                    <div className="friend-feed-actions">
                      <button
                        type="button"
                        className="button secondary"
                        aria-label={`Упражнения: ${item.name || "Тренировка"}`}
                        onClick={() => void openBreakdown(item)}
                      >
                        <Eye size={14} aria-hidden="true" />
                        Упражнения
                      </button>
                      <button
                        type="button"
                        className={`button secondary friend-kudos-btn ${item.hasGivenKudos ? "is-given" : ""}`}
                        aria-pressed={item.hasGivenKudos}
                        onClick={() => void toggleKudos(item)}
                      >
                        <Flame size={14} aria-hidden="true" />
                        <span>Респект{item.kudosCount > 0 ? ` · ${item.kudosCount}` : ""}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {breakdownModal && breakdownAllowed && (
        <Modal
          title={
            breakdownModal.data
              ? breakdownModal.data.workout.name || "Разбор тренировки"
              : "Разбор тренировки"
          }
          wide
          onClose={closeBreakdownModal}
        >
          <div className="friend-breakdown-modal">
            {breakdownModal.loading ? (
              <p className="friends-feed-empty" role="status">
                Загрузка разбора…
              </p>
            ) : breakdownModal.error ? (
              <p className="form-error" role="alert">
                {breakdownModal.error}
              </p>
            ) : breakdownModal.data ? (
              <>
                <div className="friend-breakdown-summary">
                  <div className="friend-breakdown-meta">
                    <strong>{breakdownModal.data.workout.displayName}</strong>
                    <span>
                      {DateText.dayInYear(breakdownModal.data.workout.date, currentYear)} ·{" "}
                      {breakdownModal.data.workout.duration} мин
                    </span>
                  </div>
                  <div className="friend-breakdown-pills">
                    <span>{breakdownModal.data.workout.setsCount} раб. подх.</span>
                    <span>{formatFeedVolume(breakdownModal.data.workout.volumeKg)}</span>
                    {breakdownModal.data.workout.athleteId !== data?.me.id ? (
                      <button
                        type="button"
                        className={`button secondary friend-kudos-btn ${breakdownModal.data.workout.hasGivenKudos ? "is-given" : ""}`}
                        aria-pressed={breakdownModal.data.workout.hasGivenKudos}
                        onClick={() => void toggleKudos(breakdownModal.data!.workout)}
                      >
                        <Flame size={14} aria-hidden="true" />
                        <span>
                          Респект
                          {breakdownModal.data.workout.kudosCount > 0
                            ? ` · ${breakdownModal.data.workout.kudosCount}`
                            : ""}
                        </span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {!breakdownModal.data.movements.length ? (
                  <p className="friends-feed-empty">
                    В этой тренировке нет отмеченных подходов.
                  </p>
                ) : (
                  <div className="friend-breakdown-list">
                    {breakdownModal.data.movements.map((movement, idx) => {
                      let workIndex = 0;
                      return (
                        <article
                          key={`${movement.exerciseId}:${idx}`}
                          className="friend-breakdown-card"
                        >
                          <div className="friend-breakdown-head">
                            <div>
                              <h3>
                                {idx + 1}. {movement.name}
                              </h3>
                              {(movement.muscles.length > 0 || movement.loadHint) && (
                                <p className="friend-breakdown-sub">
                                  {movement.muscles.join(" · ")}
                                  {movement.muscles.length > 0 && movement.loadHint ? " · " : ""}
                                  {movement.loadHint}
                                </p>
                              )}
                            </div>
                            <div className="friend-breakdown-totals">
                              <span>
                                {movement.workingSets} раб.
                                {movement.warmupSets > 0 ? ` + ${movement.warmupSets} разм.` : ""}
                              </span>
                              {movement.tonnageKg > 0 ? (
                                <span>{formatFeedVolume(movement.tonnageKg)}</span>
                              ) : null}
                              {movement.bestE1rmKg !== null ? (
                                <span>1ПМ ~{fmt(movement.bestE1rmKg)} кг</span>
                              ) : null}
                            </div>
                          </div>

                          <div className="friend-breakdown-sets">
                            {movement.sets.map((set, setIdx) => {
                              const tag = setKindLabel(set);
                              if (!set.warmup) workIndex += 1;
                              return (
                                <div
                                  key={setIdx}
                                  className={`friend-breakdown-set ${set.warmup ? "is-warmup" : ""}`}
                                >
                                  <span className="friend-set-index">
                                    {set.warmup ? "Р" : workIndex}
                                  </span>
                                  <span className="friend-set-result">{formatSetResult(set)}</span>
                                  <span className="friend-set-tags">
                                    {tag ? <em className="friend-set-tag">{tag}</em> : null}
                                    {set.sides ? (
                                      <em className="friend-set-tag">
                                        {set.sides === "left" ? "Л" : "П"}
                                      </em>
                                    ) : null}
                                    {set.rir !== null ? (
                                      <em className="friend-set-rir">RIR {set.rir}</em>
                                    ) : null}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </Modal>
      )}

      {removing && (
        <Modal title="Удалить из друзей?" onClose={() => setRemoving(null)}>
          <div className="friend-modal">
            <p>{removing.displayName} будет удалён из списка друзей.</p>
            <div className="friend-modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setRemoving(null)}
              >
                Отмена
              </button>
              <button
                type="button"
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void perform(
                    `/api/friends/connections/${encodeURIComponent(removing.id)}`,
                    "DELETE",
                    {},
                    "Удалён из друзей",
                    () => {
                      // Скрываем отозванные данные сразу, даже если следующий GET не удаётся.
                      setData((current) => current && ({
                        ...current,
                        friends: current.friends.filter((friend) => friend.id !== removing.id),
                        feed: current.feed.filter((item) => item.athleteId !== removing.id),
                      }));
                      setRemoving(null);
                    },
                  )
                }
              >
                Удалить
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
