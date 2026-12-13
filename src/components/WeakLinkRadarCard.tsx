import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Compass, Sparkles } from "lucide-react";
import {
  WEAK_LINK_WINDOW_DAYS, WeakLinkAnalyzer,
  type AxisStatus, type BalanceAxis, type BalanceAxisId, type EvidenceExclusion, type PatternBest, type WeakLinkSource,
} from "../domain/WeakLinkAnalyzer";
import { DateText } from "../domain/DateText";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import { exerciseById, type Workout } from "../lib/model";
import { quantity } from "../lib/quantity";

const RADAR_SIZE = 260;
const CX = RADAR_SIZE / 2;
const CY = RADAR_SIZE / 2;
const MAX_R = 86;
const ratioNumber = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const factorNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const loadNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

const statusLabel: Record<AxisStatus, string> = {
  balanced: "В диапазоне",
  lagging: "Ниже диапазона",
  dominant: "Выше диапазона",
  missing: "Нет данных",
};

const exclusionLabel: Record<EvidenceExclusion, string> = {
  bodyMass: "не указана масса тела",
  assistance: "не записана помощь тренажёра",
  effectiveLoad: "нет положительного сопротивления",
  time: "записи на время",
  highReps: "больше 15 повторений",
  unknownUnits: "неизвестны единицы старой записи",
  partialRom: "указана частичная амплитуда",
  oneSide: "не подтверждены обе стороны с повторами на сторону",
  invalidWeight: "в записи нет допустимого веса",
  invalidReps: "в записи нет допустимого числа повторов",
  invalidSet: "данные подхода не прошли проверку",
  unchecked: "подходы не отмечены выполненными",
  warmup: "разминочные подходы не учитываются",
};

function pairGap(first: PatternBest, second: PatternBest): string {
  const available = [first, second].filter((pattern) => pattern.evidence !== null);
  const missing = [first, second].filter((pattern) => pattern.evidence === null);
  if (!missing.length) return "Есть записи обоих движений, но из этих чисел нельзя посчитать соотношение.";
  const gaps = missing.map((pattern) => `${pattern.label} (${
    pattern.exclusions.length ? pattern.exclusions.map((reason) => exclusionLabel[reason]).join("; ") : "нет записи за период"
  })`);
  return [
    ...available.map((pattern) => `Есть: ${pattern.label}.`),
    `Нет сопоставимой записи: ${gaps.join("; ")}.`,
  ].join(" ");
}

type OpenSource = (source: WeakLinkSource) => void;

function OpenSourceButton({ source, exerciseName, records, onOpen, rejected = false }: {
  source: WeakLinkSource;
  exerciseName: string;
  records: readonly Workout[];
  onOpen?: OpenSource;
  rejected?: boolean;
}) {
  if (!onOpen || !records.includes(source.workout)) return null;
  const matching = source.workout.exercises.flatMap(({ sets }) => sets.filter((set) => set.id === source.setId));
  if (matching.length !== 1 || matching[0].done !== true) return null;
  const label = rejected ? "Открыть исключённый подход" : "Открыть исходный подход";
  return (
    <button
      type="button"
      className="wl-source-button"
      aria-label={`${label}: ${exerciseName}, ${source.workout.name}`}
      onClick={() => onOpen(source)}
    >
      {label}<ArrowUpRight size={14} aria-hidden="true" />
    </button>
  );
}

function showRatio(axis: BalanceAxis) {
  if (axis.ratio === null) return "—";
  if (axis.ratio < 0.005) return "< 0,01";
  if (axis.ratio > 999) return "> 999";
  // Use the display formatter's rounding rules (toFixed differs on some half steps).
  const formatted = ratioNumber.format(axis.ratio);
  const displayed = Number(formatted.replace(",", "."));
  if (axis.status === "lagging" && displayed >= axis.targetMin) return `< ${ratioNumber.format(axis.targetMin)}`;
  if (axis.status === "dominant" && displayed <= axis.targetMax) return `> ${ratioNumber.format(axis.targetMax)}`;
  return formatted;
}

function EvidenceRow({ pattern, records, onOpen }: {
  pattern: PatternBest;
  records: readonly Workout[];
  onOpen?: OpenSource;
}) {
  const { evidence, rejectedSource } = pattern;
  if (!evidence || pattern.e1rmKg === null) return (
    <div>
      <dt>{pattern.label}</dt>
      <dd>Нет подходящей записи</dd>
      {pattern.exclusions.length > 0 && (
        <dd className="wl-evidence-note">Исключено: {pattern.exclusions.map((reason) => exclusionLabel[reason]).join("; ")}.</dd>
      )}
      {rejectedSource && (
        <dd className="wl-evidence-note">
          {rejectedSource.exerciseName} · {DateText.day(rejectedSource.source.workout.date)}: {exclusionLabel[rejectedSource.reason]}.
          <OpenSourceButton {...rejectedSource} records={records} onOpen={onOpen} rejected />
        </dd>
      )}
    </div>
  );

  const { bodyMass, assistanceKg, implementCount, loadMode, machineFactor, sideFactor, variantFactor, weightKg } = evidence;
  const stackFactor = machineFactor !== 1 ? ` × ${factorNumber.format(machineFactor)}` : "";
  const bodyMassAdjustment = assistanceKg !== undefined ? ` − ${loadNumber.format(assistanceKg)} кг помощи${stackFactor}`
    : loadMode === "added_bodyweight" ? ` + ${loadNumber.format(weightKg)} кг груза` : "";
  const adjusted = bodyMass
    ? `${loadNumber.format(bodyMass.kg)} кг тела (${bodyMass.source === "workout" ? "из тренировки" : "текущая масса"})${bodyMassAdjustment}`
    : `${loadNumber.format(weightKg)} кг${loadMode === "machine_stack" ? " на стеке" : ""}${
      implementCount > 1 ? ` на снаряд × ${implementCount}` : ""
    }${stackFactor}`;
  return (
    <div>
      <dt>{pattern.label}</dt>
      <dd>Расчётный 1ПМ: <strong>{loadNumber.format(pattern.e1rmKg)} кг</strong> · {pattern.sourceName}</dd>
      <dd className="wl-evidence-note">
        <time dateTime={evidence.date}>{DateText.day(evidence.date)}</time> · {adjusted} · {evidence.reps} повт.
        {evidence.machineName ? ` · ${evidence.machineName}` : ""}
        {sideFactor > 1 ? ` · две стороны × ${sideFactor}` : ""}
        {variantFactor !== 1 ? ` · пересчёт варианта × ${factorNumber.format(variantFactor)}` : ""}
        {pattern.estimated ? " · косвенная оценка" : ""}
      </dd>
      <dd className="wl-evidence-note">
        {quantity(pattern.sessions, "тренировка", "тренировки", "тренировок")} с подходящими записями
        <OpenSourceButton source={evidence.source} exerciseName={pattern.sourceName ?? pattern.label} records={records} onOpen={onOpen} />
      </dd>
    </div>
  );
}

function polar(index: number, total: number, radius: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  return [CX + Math.cos(angle) * radius, CY + Math.sin(angle) * radius];
}

function polygonPoints(radii: number[]): string {
  const n = radii.length;
  return radii
    .map((r, i) => {
      const [x, y] = polar(i, n, r);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function RadarSvg({
  axes,
  selectedId,
  onSelect,
}: {
  axes: BalanceAxis[];
  selectedId: BalanceAxisId;
  onSelect: (id: BalanceAxisId) => void;
}) {
  const n = axes.length;
  const rings = [0.4, 0.7, 1.0];
  const dataRadii = axes.map((a) => a.score === null ? null : (a.score / 100) * MAX_R);
  const measuredRadii = dataRadii.filter((r): r is number => r !== null);

  return (
    <svg
      className="wl-radar-svg"
      viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
      role="img"
      aria-label="Радар биомеханических пропорций силы"
    >
      {/* Внешняя зона ориентира: 88–100 */}
      <polygon
        points={polygonPoints(Array(n).fill(MAX_R))}
        className="wl-radar-optimal-outer"
      />
      <polygon
        points={polygonPoints(Array(n).fill(MAX_R * 0.88))}
        className="wl-radar-optimal-inner"
      />

      {/* Концентрическая сетка */}
      {rings.map((frac) => (
        <polygon
          key={frac}
          points={polygonPoints(Array(n).fill(MAX_R * frac))}
          className="wl-radar-ring"
          fill="none"
        />
      ))}

      {/* Оси */}
      {axes.map((axis, i) => {
        const [x, y] = polar(i, n, MAX_R);
        return (
          <line
            key={axis.id}
            x1={CX}
            y1={CY}
            x2={x}
            y2={y}
            className={`wl-radar-spoke${axis.id === selectedId ? " is-active" : ""}`}
          />
        );
      })}

      {/* Don't draw an area through axes with missing data. */}
      {measuredRadii.length === n && <polygon points={polygonPoints(measuredRadii)} className="wl-radar-area" />}

      {/* Вершины и подписи */}
      {axes.map((axis, i) => {
        const [vx, vy] = polar(i, n, dataRadii[i] ?? MAX_R);
        const [lx, ly] = polar(i, n, MAX_R + 22);
        const labelX = Math.max(43, Math.min(RADAR_SIZE - 43, lx));
        const isSelected = axis.id === selectedId;
        return (
          <g
            key={axis.id}
            className={`wl-radar-node is-${axis.status}${isSelected ? " is-selected" : ""}`}
            onClick={() => onSelect(axis.id)}
            style={{ cursor: "pointer" }}
          >
            {axis.score !== null && <circle cx={vx} cy={vy} r={isSelected ? 6 : 4.2} className="wl-radar-dot" />}
            <text
              x={labelX}
              y={ly + 3}
              textAnchor="middle"
              className="wl-radar-label"
            >
              {axis.shortLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

type Props = {
  accountId?: string;
  workouts: Workout[];
  today?: string;
  timeZone?: string;
  bodyMassKg?: number | null;
  onOpenExerciseDetail?: (exerciseId: string) => void;
  onOpenWorkoutSource?: OpenSource;
};

/**
 * Карточка #6: Детектор слабых звеньев и 6-осевой радар биомеханических пропорций силы.
 */
export default function WeakLinkRadarCard({
  accountId,
  workouts,
  today,
  timeZone,
  bodyMassKg,
  onOpenExerciseDetail,
  onOpenWorkoutSource,
}: Props) {
  const [profile, setProfile] = useState(() => BiomechanicsProfileStore.read(undefined, accountId));
  useEffect(() => {
    const sync = () => setProfile(BiomechanicsProfileStore.read(undefined, accountId));
    sync();
    window.addEventListener("tyaga:biomechanics-profile-change", sync);
    return () => window.removeEventListener("tyaga:biomechanics-profile-change", sync);
  }, [accountId]);

  const report = useMemo(
    () =>
      new WeakLinkAnalyzer(workouts, {
        timeZone,
        today,
        bodyMassKg,
        longLevers: profile.longLevers,
      }).build(),
    [workouts, timeZone, today, bodyMassKg, profile.longLevers],
  );

  const defaultAxis: BalanceAxisId =
    report.primaryWeakLink?.id ??
    report.axes.find((a) => a.status !== "missing")?.id ??
    "row_vs_bench";

  const [pickedAxis, setPickedAxis] = useState<BalanceAxisId | null>(null);
  const activeId = pickedAxis ?? defaultAxis;
  const activeAxis = report.axes.find((a) => a.id === activeId) ?? report.axes[0];
  const numerator = report.patterns[activeAxis.numeratorKey];
  const denominator = report.patterns[activeAxis.denominatorKey];
  const limited = activeAxis.score !== null && Math.min(numerator.sessions, denominator.sessions) < 2;
  const activeGap = activeAxis.status === "missing" ? pairGap(numerator, denominator) : null;

  return (
    <section className="tel-card weak-link-card" aria-label="Детектор слабых звеньев и пропорции силы">
      <div className="wl-head">
        <div className="wl-title-group">
          <span className="tel-eyebrow-pill">
            <Compass size={14} aria-hidden="true" />
            Биомеханика · Пропорции силы
          </span>
          <h2>Детектор слабых звеньев</h2>
        </div>

        <div className="wl-badges">
          {report.longLeversAdjusted ? (
            <span className="wl-meta-chip is-biomech">
              <Sparkles size={12} aria-hidden="true" />
              Длинные рычаги
            </span>
          ) : null}
          {report.symmetryScore !== null ? (
            <span
              className={`wl-score-pill${
                report.symmetryScore >= 85
                  ? " is-good"
                  : report.symmetryScore >= 68
                    ? " is-watch"
                    : " is-alert"
              }`}
            >
              Балл по доступным осям {report.symmetryScore}/100
            </span>
          ) : null}
        </div>
      </div>

      {/* Главный вердикт */}
      <div
        className={`wl-verdict${
          report.primaryWeakLink
            ? " is-warning"
            : report.measuredAxes > 0
              ? " is-balanced"
              : " is-muted"
        }`}
      >
        {report.primaryWeakLink ? (
          <AlertTriangle size={16} aria-hidden="true" />
        ) : report.measuredAxes > 0 ? (
          <CheckCircle2 size={16} aria-hidden="true" />
        ) : (
          <Compass size={16} aria-hidden="true" />
        )}
        <span>{report.headline}</span>
      </div>

      <p className="wl-period">
        Последние {WEAK_LINK_WINDOW_DAYS} дней:{" "}
        <time dateTime={report.window.from}>{DateText.day(report.window.from)}</time> –{" "}
        <time dateTime={report.window.through}>{DateText.day(report.window.through)}</time>.
      </p>
      {report.measuredAxes === 0 && <p className="wl-period">Рассчитано 0 из {report.totalAxes} осей</p>}
      <div className={`wl-body${report.measuredAxes === 0 ? " is-unmeasured" : ""}`}>
        {report.measuredAxes > 0 && <div className="wl-radar-wrap">
          <RadarSvg axes={report.axes} selectedId={activeAxis.id} onSelect={setPickedAxis} />
          <span className="wl-radar-caption">
            Рассчитано {report.measuredAxes} из {report.totalAxes} осей
          </span>
        </div>}

        <div className="wl-side">
          {/* Карточка выбранной оси */}
          <div className={`wl-focus-card is-${activeAxis.status}`} aria-live="polite">
            <div className="wl-focus-head">
              <strong>{activeAxis.label}</strong>
              <span className={`wl-status-tag is-${activeAxis.status}`}>
                {statusLabel[activeAxis.status]}
              </span>
            </div>

            <div className="wl-ratio-row">
              <span>Соотношение: <b>{showRatio(activeAxis)}</b></span>
              <span>Ориентир: <b>{ratioNumber.format(activeAxis.targetMin)}–{ratioNumber.format(activeAxis.targetMax)}</b></span>
              {activeAxis.score !== null && <span>Балл оси: <b>{activeAxis.score}/100</b></span>}
            </div>

            <dl className="wl-evidence" aria-label="Подходы для расчёта">
              <EvidenceRow pattern={numerator} records={workouts} onOpen={onOpenWorkoutSource} />
              <EvidenceRow pattern={denominator} records={workouts} onOpen={onOpenWorkoutSource} />
            </dl>
            {limited && <p className="wl-focus-fix">По отдельным движениям пока мало записей. Это предварительная оценка.</p>}
            <p className="wl-focus-diag">{activeGap ?? activeAxis.diagnosis}</p>
            {!activeGap && <p className="wl-focus-fix">{activeAxis.fixHint}</p>}

            {activeAxis.recommendedExerciseIds.length > 0 ? (
              <div className="wl-rec-chips">
                {activeAxis.recommendedExerciseIds.map((exId) => {
                  const ex = exerciseById(exId);
                  if (!ex) return null;
                  return onOpenExerciseDetail ? (
                    <button
                      key={exId}
                      type="button"
                      className="wl-rec-chip"
                      onClick={() => onOpenExerciseDetail(exId)}
                    >
                      {ex.name}
                    </button>
                  ) : (
                    <span key={exId} className="wl-rec-chip">
                      {ex.name}
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>

          {/* Компактный список всех 6 осей */}
          <ul className="wl-axis-list">
            {report.axes.map((axis) => {
              const gap = axis.status === "missing"
                ? pairGap(report.patterns[axis.numeratorKey], report.patterns[axis.denominatorKey])
                : null;
              const accessibilityLabel = `${axis.label}: ${statusLabel[axis.status]}, ${showRatio(axis)}${gap ? `. ${gap}` : ""}`;
              return (
                <li key={axis.id}>
                  <button
                    type="button"
                    className={`wl-axis-row is-${axis.status}${axis.id === activeAxis.id ? " is-selected" : ""}`}
                    aria-label={accessibilityLabel}
                    aria-pressed={axis.id === activeAxis.id}
                    onClick={() => setPickedAxis(axis.id)}
                  >
                    <span className="wl-axis-name">{axis.shortLabel}</span>
                    <span className="wl-axis-bar" aria-hidden="true">
                      <span
                        className="wl-axis-fill"
                        style={{ width: `${axis.score ?? 0}%` }}
                      />
                    </span>
                    <strong className="wl-axis-ratio">
                      {showRatio(axis)}
                    </strong>
                    {gap && <span className="wl-axis-gap">{gap}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <details className="wl-method">
        <summary>Как считается балл</summary>
        <p>Сравниваем два расчётных 1ПМ: делим первый на второй. Сначала берём наиболее прямой вариант движения, затем сильнейший подход среди вариантов того же приоритета. Для одного повтора берём нагрузку; для 2–15 повторов умножаем её на (1 + повторы / 30). Запас повторений (RIR) в этой карточке не учитывается.</p>
        <p>Не считаем разминку, неотмеченные подходы, записи на время и явно частичную амплитуду. Используем массу тела из тренировки, а если её нет — текущую массу из журнала веса или профиля. Показания стека без калибровки и пересчёт вариантов дают приблизительное сравнение.</p>
        <p>Внутри диапазона ось получает 88–100 баллов, 100 — у целевого соотношения. За пределами балл снижается с удалением от границы. Округление на экране не меняет балл. Общий балл — среднее только по осям с данными. Это ориентиры приложения, не оценка здоровья, техники или абсолютной силы отдельных мышц.</p>
      </details>
    </section>
  );
}
