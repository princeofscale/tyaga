import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Database,
  Dumbbell,
  Info,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trophy,
  Undo2,
  X,
} from "lucide-react";
import Select from "./Select";
import Modal from "./Modal";
import BiomechanicalAgentPanel from "./BiomechanicalAgentPanel";
import { MUSCLES, exerciseCatalog, fmt, type Exercise, type Workout } from "../lib/model";
import { recordsLoadedPlates } from "../lib/catalog";
import { TrainingVolume } from "../domain/TrainingVolume";
import { DeloadEngine } from "../domain/DeloadEngine";
import { OneRepMaxFormulas } from "../domain/OneRepMaxFormulas";
import { WGER_ZONES } from "../domain/WgerExercise";
import { matchesSearch } from "../lib/search";
import { ExerciseSearchRank } from "../domain/ExerciseSearchRank";
import { quantity } from "../lib/quantity";
import { exerciseLibraryService, type LibraryPage } from "../services/ExerciseLibraryService";
import { MuscleParticipation } from "../domain/MuscleParticipation";
import { MuscleCoverage } from "../domain/MuscleCoverage";
import { PersonalExerciseMarking, type Marking } from "../domain/PersonalExerciseMarking";
import { productService } from "../services/ProductService";

const WGER_CACHE_TTL_MS = 300_000;
const wgerCache = new Map<string, { data: LibraryPage; fetchedAt: number }>();
const SOURCES = [
  { id: "tyaga", label: "Основные", Icon: Dumbbell },
  { id: "wger", label: "Вся база", Icon: Database },
  { id: "personal", label: "Мои", Icon: Pencil },
  { id: "favorites", label: "Избранное", Icon: Star },
] as const;
type Source = typeof SOURCES[number]["id"];
const EQUIPMENT_OPTIONS = [
  { value: "all", label: "Всё оборудование" },
  { value: "dumbbells", label: "Гантели" },
  { value: "bodyweight", label: "Вес тела" },
];
const MUSCLE_HEADS = {
  chest: [
    { id: "chest-upper", label: "Верх груди" },
    { id: "chest-mid", label: "Середина груди" },
    { id: "chest-lower", label: "Низ груди" },
  ],
  shoulders: [
    { id: "deltoid-anterior", label: "Передняя дельта" },
    { id: "deltoid-middle", label: "Средняя дельта" },
    { id: "deltoid-posterior", label: "Задняя дельта" },
  ],
};
type CatalogRequest = {
  key: string;
  data?: LibraryPage;
  error: Error | null;
  fetching: boolean;
};

function useWgerCatalog(
  enabled: boolean,
  filters: { search: string; muscle: string; equipment: string; page: number },
) {
  const key = JSON.stringify([filters.search, filters.muscle, filters.equipment, filters.page, "all"]);
  const [request, setRequest] = useState<CatalogRequest>();
  const [reloadTick, setReloadTick] = useState(0);
  // A response belongs to its exact filter/query/page, not the next render's search.
  const current = request?.key === key ? request : undefined;
  const data = current?.data;
  const error = current?.error ?? null;

  const refetch = useCallback(() => {
    wgerCache.delete(key);
    setReloadTick((n) => n + 1);
  }, [key]);

  useEffect(() => {
    if (!enabled) return;
    const cached = wgerCache.get(key);
    if (cached && !cached.data.importing && Date.now() - cached.fetchedAt < WGER_CACHE_TTL_MS) {
      setRequest({ key, data: cached.data, error: null, fetching: false });
      return;
    }

    const controller = new AbortController();
    let pollTimer: number | undefined;
    let active = true;

    const run = async (attempt: number) => {
      if (!active) return;
      setRequest((prev) => ({
        key,
        data: prev?.key === key ? prev.data : undefined,
        error: null,
        fetching: true,
      }));
      try {
        const result = await exerciseLibraryService.find(
          {
            search: filters.search,
            muscle: filters.muscle,
            equipment: filters.equipment,
            page: filters.page,
            language: "all",
          },
          controller.signal,
        );
        if (!active) return;
        if (!result.importing) {
          wgerCache.set(key, { data: result, fetchedAt: Date.now() });
        }
        setRequest({ key, data: result, error: null, fetching: false });
        if (result.importing) {
          pollTimer = window.setTimeout(() => void run(0), 400);
        }
      } catch (err) {
        if (!active || controller.signal.aborted) return;
        if (attempt < 1) {
          void run(attempt + 1);
          return;
        }
        setRequest((prev) => ({
          key,
          data: prev?.key === key ? prev.data : undefined,
          error: err instanceof Error ? err : new Error("Не удалось загрузить базу упражнений"),
          fetching: false,
        }));
      }
    };

    void run(0);
    return () => {
      active = false;
      controller.abort();
      if (pollTimer !== undefined) clearTimeout(pollTimer);
    };
  }, [enabled, key, filters.search, filters.muscle, filters.equipment, filters.page, reloadTick]);

  return {
    data,
    error,
    isError: error !== null,
    isPending: enabled && !data && !error,
    isFetching: enabled && (current?.fetching ?? true),
    refetch,
  };
}

function equipmentLabel(e: Exercise) {
  // Bodyweight exercises like push-ups also allow an optional load. Keep the
  // actual equipment visible; only replace the generic «Зал» with a load cue.
  if (e.equipment === "dumbbells") return "Гантели";
  if (e.equipment === "bodyweight") return "Вес тела";
  if (e.recording.type === "duration") return "На время";
  if (e.recording.loadMode === "added_bodyweight") return "Доп. вес";
  if (e.recording.loadMode === "assisted_bodyweight") return "Помощь";
  if (e.recording.loadMode === "machine_stack") return recordsLoadedPlates(e.id) ? "Блины" : "Стек";
  if (e.recording.loadMode === "bodyweight") return "Вес тела";
  return "Зал";
}

function LibraryContent({
  picker = false,
  accountId,
  onAdd,
  undoableIds = [],
  onUndoAdd,
  onDetail,
  selectedIds = [],
  limitReached = false,
  defaultMuscle = "all",
  personal = [],
  favorites = [],
  onFavorite,
  onCreate,
  onEdit,
  onMarked,
  startMarking = false,
  catalogGaps = [],
  workouts = [],
}: {
  picker?: boolean;
  accountId?: string;
  onAdd: (id: string) => void;
  undoableIds?: string[];
  onUndoAdd?: (id: string) => void;
  onDetail: (id: string) => void;
  selectedIds?: string[];
  limitReached?: boolean;
  defaultMuscle?: string;
  personal?: Exercise[];
  favorites?: string[];
  onFavorite?: (id: string) => void;
  onCreate?: (initialName?: string) => void;
  onEdit?: (exercise: Exercise) => void;
  onMarked?: (exercises: Exercise[]) => void;
  startMarking?: boolean;
  catalogGaps?: Exercise[];
  workouts?: Workout[];
}) {
  const [source, setSource] = useState<Source>(startMarking ? "personal" : "tyaga");
  const [bulk, setBulk] = useState(startMarking);
  const [picked, setPicked] = useState<string[]>([]);
  const [zonePick, setZonePick] = useState("");
  const [basePick, setBasePick] = useState("");
  const [marking, setMarking] = useState<{ done: number; total: number } | null>(null);
  const [markResult, setMarkResult] = useState("");
  const [confirm, setConfirm] = useState<{ patch: Marking; marked: number; fresh: number } | null>(null);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [muscle, setMuscle] = useState(defaultMuscle);
  const [subheadFilter, setSubheadFilter] = useState("all");
  const [equipment, setEquipment] = useState("all");
  const [spineFriendly, setSpineFriendly] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showSearchOptions, setShowSearchOptions] = useState(false);
  const library = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const filtersId = useId();
  const searchField = useRef<HTMLInputElement>(null);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const waitingForSearch = source === "wger" && search !== debounced;
  const filterCount = Number(equipment !== "all") + Number(spineFriendly);
  const showResetFilters = filterCount > 0 || muscle !== "all";

  const historyStats = useMemo(() => {
    const map = new Map<string, { bestE1rm: number; lastWeight: number; lastReps: number }>();
    for (const w of workouts) {
      if (DeloadEngine.isDeloadName(w.name)) continue;
      for (const ex of w.exercises) {
        let best = map.get(ex.exerciseId)?.bestE1rm ?? 0;
        let lastWeight = map.get(ex.exerciseId)?.lastWeight ?? 0;
        let lastReps = map.get(ex.exerciseId)?.lastReps ?? 0;
        for (const s of ex.sets) {
          if (!s.done || s.warmup || s.weight <= 0 || s.reps < 1) continue;
          if (lastWeight === 0) {
            lastWeight = s.weight;
            lastReps = s.reps;
          }
          const estimate = TrainingVolume.e1rm(s, ex);
          if (estimate !== null && estimate > best) best = OneRepMaxFormulas.round(estimate);
        }
        if (best > 0 || lastWeight > 0) {
          map.set(ex.exerciseId, { bestE1rm: best, lastWeight, lastReps });
        }
      }
    }
    return map;
  }, [workouts]);

  useEffect(() => {
    if (search === debounced) return;
    const id = window.setTimeout(() => {
      setDebounced(search);
      setPage(1);
    }, 200);
    return () => clearTimeout(id);
  }, [search, debounced]);

  const query = useWgerCatalog(source === "wger" && !waitingForSearch, {
    search: debounced,
    muscle,
    equipment,
    page,
  });

  const filteredLocal = useMemo(() => {
    const local =
      source === "personal"
        ? personal
        : favorites
            .map((id) => exerciseCatalog.find(id))
            .filter((e): e is Exercise => !!e);
    const matching = ExerciseSearchRank.matching(local, search).filter(
      (e) =>
        (muscle === "all" ||
          e.custom?.declaredZones.includes(muscle as never) ||
          e.primary.includes(muscle as never)) &&
        (equipment === "all" || e.equipment === equipment),
    );
    return ExerciseSearchRank.preferKnown(matching, search);
  }, [source, personal, favorites, search, muscle, equipment]);

  const exercises = useMemo(() => {
    const baseExercises =
      source === "tyaga"
        ? exerciseCatalog.search({ text: search, zone: muscle, equipment })
        : source === "wger"
          ? ExerciseSearchRank.withCuratedMatches(
              (query.data?.exercises ?? []).filter((e) => e.source?.record.loggable !== false),
              page === 1
                ? exerciseCatalog.search({ text: debounced, zone: muscle, equipment })
                : [],
              debounced,
            )
          : filteredLocal;
    const afterHead =
      subheadFilter !== "all"
        ? baseExercises.filter((e) => MuscleParticipation.headRole(subheadFilter, e) !== undefined)
        : baseExercises;
    return spineFriendly
      ? afterHead.filter((e) => DeloadEngine.axialLoadMultiplier(e) <= 0.5)
      : afterHead;
  }, [source, search, muscle, equipment, query.data?.exercises, page, debounced, filteredLocal, subheadFilter, spineFriendly]);

  const unmarked = useMemo(() => MuscleCoverage.unmarkedPersonal(personal), [personal]);
  const togglePicked = (id: string) =>
    setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const gapsShown = useMemo(
    () => catalogGaps.filter((e) => matchesSearch(`${e.name} ${e.nameEn}`, search)),
    [catalogGaps, search],
  );

  function requestMarking(patch: Marking) {
    const chosen = personal.filter((e) => picked.includes(e.id));
    const { marked, unmarked: fresh } = PersonalExerciseMarking.split(chosen);
    if (marked.length) {
      setConfirm({
        patch,
        marked: marked.length,
        fresh: fresh.length + catalogGaps.filter((e) => picked.includes(e.id)).length,
      });
      return;
    }
    void applyMarking(patch, false);
  }

  async function applyMarking(patch: Marking, onlyUnmarked: boolean) {
    setConfirm(null);
    const chosenPersonal = personal.filter((e) => picked.includes(e.id));
    const chosenGaps = catalogGaps.filter((e) => picked.includes(e.id));
    const own = onlyUnmarked ? PersonalExerciseMarking.split(chosenPersonal).unmarked : chosenPersonal;
    const total = own.length + chosenGaps.length;
    const eligible = (e: Exercise) => !patch.basedOn || PersonalExerciseMarking.canBaseOn(e);
    const todo: Array<{ exercise: Exercise; copy: boolean }> = [
      ...own.filter(eligible).map((exercise) => ({ exercise, copy: false })),
      ...chosenGaps.filter(eligible).map((exercise) => ({ exercise, copy: true })),
    ];
    const skipped = total - todo.length;
    const saved: Exercise[] = [];
    setMarkResult("");
    setMarking({ done: 0, total: todo.length });
    try {
      for (const { exercise, copy } of todo) {
        const body = copy
          ? PersonalExerciseMarking.copyPayload(exercise, patch, crypto.randomUUID())
          : PersonalExerciseMarking.payload(exercise, patch);
        const result = await productService.saveExercise(body);
        saved.push(result.exercise);
        setMarking({ done: saved.length, total: todo.length });
      }
      setMarkResult(
        `Размечено ${saved.length} из ${total}.` +
          (skipped ? ` ${skipped} на время — им подходит только группа мышц.` : "") +
          (onlyUnmarked && chosenPersonal.length > own.length
            ? ` Уже размеченные (${chosenPersonal.length - own.length}) не тронуты.`
            : ""),
      );
      setPicked([]);
    } catch (e) {
      setMarkResult(`Размечено ${saved.length} из ${todo.length}. ${e instanceof Error ? e.message : "Не удалось сохранить"}`);
    } finally {
      if (saved.length) onMarked?.(saved);
      setMarking(null);
    }
  }

  const curatedTotal = useMemo(() => exerciseCatalog.search({}).length, []);
  const sourceCounts = { tyaga: curatedTotal, wger: query.data?.catalogTotal ?? 918, personal: personal.length, favorites: favorites.length };
  const pageCount = Math.max(1, Math.ceil((query.data?.total ?? 0) / (query.data?.pageSize || 24)));
  const hasClientFilter = subheadFilter !== "all" || spineFriendly;
  const count = source === "wger" && !hasClientFilter ? Math.max(exercises.length, query.data?.total ?? 0) : exercises.length;
  const isLoadingLibrary = source === "wger" && (waitingForSearch || query.isPending || query.data?.importing);
  const queryText = search.trim();
  const searchingInPicker = picker && Boolean(queryText) && !bulk;
  const sourceLabel = SOURCES.find((item) => item.id === source)?.label;
  const canCreateInline = onCreate && source !== "personal" && (picker || queryText) && exercises.length > 0;
  const muscleHeads = muscle === "chest" || muscle === "shoulders" ? MUSCLE_HEADS[muscle] : [];
  const emptyFavorites = source === "favorites" && !queryText && !showResetFilters;
  const emptyPersonal = source === "personal" && !queryText && !showResetFilters;
  const removableFilters = [
    {
      label: muscleHeads.find((head) => head.id === subheadFilter)?.label,
      reset: () => setSubheadFilter("all"),
    },
    {
      label: MUSCLES.find((group) => group.id === muscle)?.short,
      reset: () => {
        setMuscle("all");
        setSubheadFilter("all");
      },
    },
    {
      label: equipment === "all" ? undefined : EQUIPMENT_OPTIONS.find((option) => option.value === equipment)?.label,
      reset: () => setEquipment("all"),
    },
    {
      label: spineFriendly ? "Щадящие поясницу" : undefined,
      reset: () => setSpineFriendly(false),
    },
  ].filter((filter) => filter.label !== undefined);

  const changeSearch = (text: string) => {
    setSearch(text);
    setShowSearchOptions(false);
    if (picker) library.current?.scrollTo(0, 0);
  };

  const focusFilterControl = () => {
    const button = filtersButton.current;
    if (button?.offsetWidth) button.focus();
    else searchField.current?.focus();
  };

  const resetFilters = () => {
    setMuscle("all");
    setSubheadFilter("all");
    setEquipment("all");
    setSpineFriendly(false);
    setPage(1);
    focusFilterControl();
  };

  const zones = (e: Exercise) =>
    e.source
      ? [
          ...new Set(
            [...e.source.record.muscles, ...e.source.record.secondaryMuscles]
              .map((m) => WGER_ZONES[m.id])
              .filter(Boolean),
          ),
        ]
      : e.custom
        ? e.custom.declaredZones
        : [...e.primary, ...e.secondary];

  const showBulkControl =
    source === "personal" && onMarked && (unmarked.length + catalogGaps.length > 0 || bulk);

  return (
    <div
      ref={library}
      className={`exlib-screen exercise-library ${picker ? "is-picker" : ""}`}
      data-search-compact={searchingInPicker && !showSearchOptions ? true : undefined}
    >
      <section className="exlib-controls" aria-label="Поиск и фильтры">
        <div className="exlib-search">
          <Search size={19} aria-hidden="true" />
          <input
            ref={searchField}
            type="search"
            aria-label="Поиск упражнений"
            placeholder="Найти упражнение…"
            value={search}
            enterKeyHint="search"
            onChange={(e) => changeSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && window.matchMedia("(pointer: coarse)").matches) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
          {search ? (
            <button
              type="button"
              className="exlib-search-clear"
              aria-label="Очистить поиск"
              onClick={() => {
                changeSearch("");
                searchField.current?.focus();
              }}
            >
              <X size={17} aria-hidden="true" />
            </button>
          ) : null}
          {searchingInPicker && (
            <button
              type="button"
              className="exlib-search-options"
              aria-label={`Каталог и фильтры: ${sourceLabel}, фильтров: ${removableFilters.length}`}
              aria-expanded={showSearchOptions}
              onClick={() => {
                setShowSearchOptions((shown) => !shown);
                library.current?.scrollTo(0, 0);
              }}
            >
              <SlidersHorizontal size={19} aria-hidden="true" />
              {showResetFilters && <span className="exlib-filter-count">{removableFilters.length}</span>}
            </button>
          )}
        </div>

        <div className="exlib-sources" role="group" aria-label="Каталог упражнений">
          {SOURCES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="exlib-source"
              aria-pressed={source === id}
              onClick={() => {
                setSource(id);
                setPage(1);
              }}
            >
              <Icon size={15} aria-hidden="true" />
              {label}
              <span className="pill-count">{sourceCounts[id]}</span>
            </button>
          ))}
        </div>

        <div className="tel-pill-row exlib-muscles" role="group" aria-label="Мышечная группа">
          {[{ id: "all", short: "Все" }, ...MUSCLES].map((m) => (
            <button
              key={m.id}
              type="button"
              className="tel-pill-btn"
              aria-pressed={muscle === m.id}
              onClick={() => {
                if (m.id === muscle) return;
                setMuscle(m.id);
                setSubheadFilter("all");
                setPage(1);
              }}
            >
              {m.short}
            </button>
          ))}
        </div>

        {muscleHeads.length > 0 && (
          <div className="tel-pill-row exlib-muscles exlib-subheads" role="group" aria-label="Фильтр по пучкам мышц">
            {[{ id: "all", label: "Все пучки" }, ...muscleHeads].map((sub) => (
              <button
                key={sub.id}
                type="button"
                className="tel-pill-btn"
                aria-pressed={subheadFilter === sub.id}
                onClick={() => {
                  setSubheadFilter(sub.id);
                  setPage(1);
                }}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}

        <div className="exlib-utilities">
          <button
            type="button"
            className="exlib-utility"
            ref={filtersButton}
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={17} aria-hidden="true" />
            Фильтры {filterCount ? <span className="exlib-filter-count">{filterCount}</span> : null}
            <ChevronDown className="exlib-filter-chevron" size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="exlib-utility exlib-agent-btn"
            onClick={() => setAgentOpen(true)}
            title="Оценить роли мышц и сравнить варианты техники"
          >
            <Sparkles size={16} aria-hidden="true" />
            Биомеханика
          </button>
        </div>
        <div id={filtersId} className="exlib-extra-filters" hidden={!filtersOpen}>
          <Select
            aria-label="Оборудование упражнений"
            value={equipment}
            onChange={(value) => {
              setEquipment(value);
              setPage(1);
            }}
            options={EQUIPMENT_OPTIONS}
          />
          <button
            type="button"
            className="exlib-utility"
            aria-pressed={spineFriendly}
            onClick={() => {
              setSpineFriendly((value) => !value);
              setPage(1);
            }}
            title="Показать только упражнения с низкой осевой нагрузкой на поясницу"
          >
            <ShieldCheck size={16} aria-hidden="true" />
            Щадящие поясницу
          </button>
        </div>
      </section>

      {agentOpen ? (
        <Modal title="Биомеханика упражнения" onClose={() => setAgentOpen(false)}>
          <BiomechanicalAgentPanel accountId={accountId} initialQuery={search} />
        </Modal>
      ) : null}

      {/* Действия раздела «Мои» */}
      {source === "personal" && (onCreate || showBulkControl) ? (
        <div className="tel-card-head">
          {onCreate ? (
            <button type="button" className="button primary" onClick={() => onCreate(queryText || undefined)}>
              <Plus size={16} aria-hidden="true" />
              Создать упражнение
            </button>
          ) : null}
          {showBulkControl ? (
            <button
              type="button"
              className="button secondary"
              aria-pressed={bulk}
              onClick={() => {
                setBulk((v) => !v);
                setPicked([]);
                setMarkResult("");
              }}
            >
              {bulk
                ? "Готово"
                : `Разметить мышцы (${unmarked.length + catalogGaps.length})`}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Массовая разметка (только по запросу) */}
      {source === "personal" && bulk && onMarked ? (
        <section className="tel-card" aria-label="Массовая разметка">
          <div className="tel-card-head">
            <h3>Выбрано: {picked.length}</h3>
            <div className="bulk-select">
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  setPicked(
                    [...filteredLocal.filter((e) => MuscleCoverage.unmarked(e)), ...gapsShown].map(
                      (e) => e.id,
                    ),
                  )
                }
              >
                Без разметки ({filteredLocal.filter((e) => MuscleCoverage.unmarked(e)).length + gapsShown.length})
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={!picked.length}
                onClick={() => setPicked([])}
              >
                Снять выбор
              </button>
            </div>
          </div>
          <div className="bulk-apply">
            <label>
              Группа мышц
              <Select
                value={zonePick}
                disabled={!!marking}
                onChange={setZonePick}
                options={[{ value: "", label: "Выбери группу" }, ...MUSCLES.map((m) => ({ value: m.id, label: m.name }))]}
              />
            </label>
            <button
              type="button"
              className="button primary"
              disabled={!picked.length || !zonePick || !!marking}
              onClick={() => requestMarking({ zones: [zonePick] })}
            >
              Назначить группу
            </button>
          </div>
          <div className="bulk-apply">
            <label>
              Аналог из каталога
              <Select
                searchable
                value={basePick}
                disabled={!!marking}
                onChange={setBasePick}
                options={[
                  { value: "", label: "Выбери упражнение" },
                  ...exerciseCatalog.curatedExercises().map((e) => ({
                    value: e.id,
                    label: e.name,
                    search: [e.nameEn, ...(e.aliases ?? [])].join(" "),
                  })),
                ]}
              />
            </label>
            <button
              type="button"
              className="button primary"
              disabled={!picked.length || !basePick || !!marking}
              onClick={() => requestMarking({ basedOn: basePick })}
            >
              Привязать
            </button>
          </div>
          {confirm ? (
            <div className="bulk-confirm" role="alert">
              <p>
                <b>У {confirm.marked} уже есть разметка.</b> Заменить её на выбранную?
              </p>
              <div className="bulk-select">
                <button type="button" className="button danger" onClick={() => void applyMarking(confirm.patch, false)}>
                  Заменить ({confirm.marked})
                </button>
                {confirm.fresh ? (
                  <button type="button" className="button secondary" onClick={() => void applyMarking(confirm.patch, true)}>
                    Только без разметки ({confirm.fresh})
                  </button>
                ) : null}
                <button type="button" className="button secondary" onClick={() => setConfirm(null)}>
                  Отмена
                </button>
              </div>
            </div>
          ) : null}
          {marking ? <p role="status">Сохраняем {marking.done} из {marking.total}…</p> : null}
          {markResult ? <p role="status" className="bulk-result">{markResult}</p> : null}
        </section>
      ) : null}

      {source === "personal" && bulk && onMarked && gapsShown.length ? (
        <section className="tel-card" aria-label="Из каталога без мышц">
          <h3>Из каталога без разметки ({gapsShown.length})</h3>
          <ul>
            {gapsShown.map((e) => (
              <li key={e.id}>
                <label className="bulk-check">
                  <input
                    type="checkbox"
                    aria-label={`Выбрать ${e.name}`}
                    checked={picked.includes(e.id)}
                    onChange={() => togglePicked(e.id)}
                  />
                  <span>{e.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {source === "wger" && !waitingForSearch && query.isError ? (
        <div className="error-banner" role="alert">
          <p>{query.error?.message}</p>
          <button type="button" onClick={() => query.refetch()}>
            Повторить
          </button>
        </div>
      ) : null}

      {isLoadingLibrary ? (
        <div className="exlib-feedback" role="status">
          <LoaderCircle className="exlib-loading-icon" size={17} aria-hidden="true" />
          <b>
            {query.data?.importing
              ? `Подготовка базы · ${query.data.imported} / ${query.data.catalogTotal}`
              : queryText
                ? "Ищем в базе…"
                : "Открываем базу…"}
          </b>
        </div>
      ) : (
        <>
          <div className="exlib-meta-row">
            <p role="status">
              {searchingInPicker && source !== "tyaga" && <span className="exlib-search-source">{sourceLabel} · </span>}
              {quantity(count, "упражнение", "упражнения", "упражнений")}
              {source === "wger" && hasClientFilter && pageCount > 1 ? " на странице" : ""}
              {query.isFetching ? " · Обновляем…" : ""}
            </p>
            <div className="exlib-meta-actions">
              {showResetFilters ? (
                <button type="button" className="exlib-reset" onClick={resetFilters}>Сбросить фильтры</button>
              ) : null}
              {canCreateInline ? (
                <button
                  type="button"
                  className="exlib-create-inline"
                  onClick={() => onCreate(queryText || undefined)}
                >
                  <Plus size={14} aria-hidden="true" />
                  {queryText ? `Создать «${queryText}»` : "Создать своё"}
                </button>
              ) : null}
            </div>
          </div>

          <div
            className={picker ? "exlib-picker-list" : "exlib-grid"}
            role="region"
            aria-label="Результаты поиска упражнений"
            aria-busy={source === "wger" && query.isFetching}
          >
            {exercises.map((e) => {
              const added = selectedIds.includes(e.id);
              const undo = picker && added && undoableIds.includes(e.id) ? onUndoAdd : undefined;
              const isFav = favorites.includes(e.id);
              const muscleLabels = zones(e)
                .slice(0, 2)
                .map((z) => MUSCLES.find((m) => m.id === z)?.short)
                .filter(Boolean);

              return (
                <article key={e.id} data-exercise-id={e.id} className="exlib-card">
                  <div className="exlib-card-main">
                    {source === "personal" && bulk && onMarked ? (
                      <label className="bulk-check">
                        <input
                          type="checkbox"
                          aria-label={`Выбрать ${e.name}`}
                          checked={picked.includes(e.id)}
                          onChange={() => togglePicked(e.id)}
                        />
                      </label>
                    ) : null}
                    <button
                      type="button"
                      className="exlib-card-title-btn"
                      onClick={() => onDetail(e.id)}
                    >
                      {e.name}
                    </button>
                    <div className="exlib-tags">
                      {muscleLabels.map((mName) => (
                        <span key={mName} className="exlib-tag is-accent">
                          {mName}
                        </span>
                      ))}
                      <span className="exlib-tag">{equipmentLabel(e)}</span>
                      {(() => {
                        const st = historyStats.get(e.id);
                        if (!st) return null;
                        return (
                          <span className="exlib-tag is-pr">
                            {st.bestE1rm > 0 ? (
                              <><Trophy size={12} aria-hidden="true" />1ПМ {fmt(st.bestE1rm)} кг</>
                            ) : (
                              <><Clock3 size={12} aria-hidden="true" />{e.recording.loadMode === "added_bodyweight" ? "+" : ""}{fmt(st.lastWeight)} кг × {st.lastReps}</>
                            )}
                          </span>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="exlib-actions">
                    <button
                      type="button"
                      className="exlib-icon-btn"
                      aria-label={`Техника и мышцы: ${e.name}`}
                      title="Техника и мышцы"
                      onClick={() => onDetail(e.id)}
                    >
                      <Info size={16} aria-hidden="true" />
                    </button>
                    {onFavorite ? (
                      <button
                        type="button"
                        className={`exlib-icon-btn${isFav ? " is-fav" : ""}`}
                        aria-label={`${isFav ? "Убрать из избранного" : "В избранное"}: ${e.name}`}
                        aria-pressed={isFav}
                        onClick={() => onFavorite(e.id)}
                      >
                        <Star size={16} fill={isFav ? "currentColor" : "none"} aria-hidden="true" />
                      </button>
                    ) : null}
                    {e.custom && onEdit ? (
                      <button
                        type="button"
                        className="exlib-icon-btn"
                        aria-label={`Редактировать ${e.name}`}
                        onClick={() => onEdit(e)}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`exlib-icon-btn is-primary${undo ? " is-undo" : ""}`}
                      aria-label={undo ? `Отменить добавление: ${e.name}` : added && picker ? `Уже добавлено: ${e.name}` : `Добавить ${e.name}`}
                      disabled={!undo && (added || limitReached)}
                      onClick={() => (undo ?? onAdd)(e.id)}
                    >
                      {undo ? (
                        <><Undo2 size={17} aria-hidden="true" />Отменить</>
                      ) : added ? <Check size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
                    </button>
                  </div>
                </article>
              );
            })}

            {!exercises.length ? (
              <div className="exlib-empty">
                <Search size={22} aria-hidden="true" />
                <h3>{emptyFavorites ? "Пока нет избранного" : emptyPersonal ? "Пока нет своих упражнений" : "Ничего не нашлось"}</h3>
                <p>{emptyFavorites
                  ? "Нажми звезду рядом с упражнением, чтобы оно появилось здесь."
                  : emptyPersonal
                    ? "Создай упражнение, чтобы добавить его в свой каталог."
                    : showResetFilters
                      ? "Можно снять фильтр, не меняя запрос."
                      : "Попробуй часть названия или укажи снаряд: «жим», «гантели», «верхний блок»."}</p>
                {showResetFilters || queryText ? (
                  <div className="exlib-empty-actions">
                    {removableFilters.map(({ label, reset }) => (
                      <button
                        key={label}
                        type="button"
                        className={removableFilters.length === 1 ? "button primary" : "button secondary"}
                        onClick={() => {
                          reset();
                          setPage(1);
                          focusFilterControl();
                        }}
                      >
                        Снять фильтр «{label}»
                      </button>
                    ))}
                    {queryText ? (
                      <button
                        type="button"
                        className={showResetFilters ? "button secondary" : "button primary"}
                        onClick={() => {
                          searchField.current?.focus();
                          searchField.current?.select();
                        }}
                      >
                        Уточнить запрос
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {onCreate && source !== "personal" ? (
                  <button
                    type="button"
                    className={showResetFilters || queryText ? "button secondary no-results-create" : "button primary no-results-create"}
                    onClick={() => onCreate(search.trim() || undefined)}
                  >
                    <Plus size={16} aria-hidden="true" />
                    {search.trim() ? `Создать «${search.trim()}»` : "Создать своё упражнение"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {source === "wger" && pageCount > 1 ? (
            <div className="catalog-pagination" role="group" aria-label="Страницы каталога">
              <button
                type="button"
                className="button secondary"
                disabled={page <= 1 || query.isFetching}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                Назад
              </button>
              <span>
                {page} / {pageCount}
              </span>
              <button
                type="button"
                className="button secondary"
                disabled={page >= pageCount || query.isFetching}
                onClick={() => setPage((p) => p + 1)}
              >
                Далее
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function ExerciseLibrary(props: Parameters<typeof LibraryContent>[0]) {
  return <LibraryContent {...props} />;
}
