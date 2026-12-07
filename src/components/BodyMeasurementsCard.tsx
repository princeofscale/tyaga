import { useEffect, useId, useState, type FormEvent } from "react";
import { Ruler, Trash2 } from "lucide-react";
import {
  BodyMeasurementsStore,
  MEASUREMENT_FIELDS,
  type BodyMeasurementEntry,
  type BodyMeasurementField,
} from "../domain/BodyMeasurements";
import { DateText } from "../domain/DateText";
import { fmt } from "../lib/model";

type DraftValues = Record<BodyMeasurementField, string>;

const EMPTY_DRAFT: DraftValues = {
  waistCm: "",
  chestCm: "",
  armCm: "",
  thighCm: "",
  hipsCm: "",
  neckCm: "",
};

/**
 * Collapsible body circumference tracker (cm) inside «Вес тела» for optional composition monitoring.
 */
export function BodyMeasurementsCard({
  accountId,
  today,
}: {
  accountId: string;
  today: string;
}) {
  const idPrefix = useId();
  const [entries, setEntries] = useState<BodyMeasurementEntry[]>(() =>
    BodyMeasurementsStore.read(accountId),
  );
  const [date, setDate] = useState(today);
  const [values, setValues] = useState<DraftValues>(EMPTY_DRAFT);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setDate(today);
  }, [today]);

  useEffect(() => {
    const sync = () => setEntries(BodyMeasurementsStore.read(accountId));
    sync();
    window.addEventListener("tyaga:body-measurements-change", sync);
    window.addEventListener("tyaga:preferences-change", sync);
    return () => {
      window.removeEventListener("tyaga:body-measurements-change", sync);
      window.removeEventListener("tyaga:preferences-change", sync);
    };
  }, [accountId]);

  const deltas = MEASUREMENT_FIELDS.map((f) => ({
    field: f,
    stat: BodyMeasurementsStore.delta(entries, f.key),
  })).filter((item): item is { field: (typeof MEASUREMENT_FIELDS)[number]; stat: NonNullable<ReturnType<typeof BodyMeasurementsStore.delta>> } => item.stat !== null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      const next: BodyMeasurementEntry = { date };
      for (const f of MEASUREMENT_FIELDS) {
        const parsed = BodyMeasurementsStore.parseCm(values[f.key], f.label);
        if (parsed !== undefined) next[f.key] = parsed;
      }
      const saved = BodyMeasurementsStore.upsert(accountId, next);
      setEntries(saved);
      setValues(EMPTY_DRAFT);
      setNotice(`Замеры за ${DateText.day(date)} сохранены.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Проверь значения замеров");
    }
  };

  return (
    <details className="tel-card bw-measurements-fold">
      <summary className="bw-measurements-summary">
        <span className="bw-measurements-title">
          <Ruler size={15} aria-hidden="true" />
          Замеры тела (см)
        </span>
        <span className="bw-measurements-badge">
          {entries.length ? `${entries.length} зап.` : "опционально"}
        </span>
      </summary>

      <div className="bw-measurements-body">
        {deltas.length > 0 ? (
          <div className="bw-measurements-grid" aria-label="Последние замеры тела">
            {deltas.map(({ field, stat }) => (
              <article key={field.key} className="bw-measurement-tile">
                <span>{field.label}</span>
                <b>
                  {fmt(stat.latest)} <small>см</small>
                </b>
                <small className="bw-measurement-delta">
                  {stat.delta === 0
                    ? DateText.day(stat.latestDate)
                    : `${stat.delta > 0 ? "+" : ""}${fmt(stat.delta)} см`}
                </small>
              </article>
            ))}
          </div>
        ) : null}

        <form className="bw-measurements-form" onSubmit={handleSubmit}>
          <div className="bw-measurements-inputs">
            <label htmlFor={`${idPrefix}-date`}>
              Дата замеров
              <input
                id={`${idPrefix}-date`}
                type="date"
                max={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </label>
            {MEASUREMENT_FIELDS.map((f) => (
              <label key={f.key} htmlFor={`${idPrefix}-${f.key}`}>
                {f.label}, см
                <input
                  id={`${idPrefix}-${f.key}`}
                  name={f.key}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="—"
                  value={values[f.key]}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setValues((prev) => ({ ...prev, [f.key]: nextVal }));
                    if (error) setError("");
                  }}
                />
              </label>
            ))}
          </div>
          <div className="bw-measurements-actions">
            <button type="submit" className="button secondary">
              Сохранить замеры
            </button>
          </div>
        </form>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="success-message" role="status">
            {notice}
          </p>
        ) : null}

        {entries.length > 0 ? (
          <div className="bw-measurements-list" aria-label="История замеров тела">
            {[...entries]
              .reverse()
              .slice(0, 10)
              .map((entry) => (
                <div key={entry.date} className="bw-measurements-row">
                  <div className="bw-measurements-row-text">
                    <b>{DateText.day(entry.date)}</b>
                    <span>
                      {MEASUREMENT_FIELDS.flatMap((f) => {
                        const v = entry[f.key];
                        return typeof v === "number" ? [`${f.label}: ${fmt(v)} см`] : [];
                      }).join(" · ")}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Удалить замеры за ${DateText.day(entry.date)}`}
                    onClick={() => setEntries(BodyMeasurementsStore.remove(accountId, entry.date))}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ))}
          </div>
        ) : null}
      </div>
    </details>
  );
}
