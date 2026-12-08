import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { WorkoutSetReceipt as Receipt, type SetCorrectionValues } from "../../domain/WorkoutSetReceipt";
import type { WorkoutSetPosition } from "../../domain/WorkoutFlow";
import { entryName } from "../../lib/catalog";
import Modal from "../Modal";

function CorrectSetDialog({ position, onCancel, onApply, disabled }: {
  position: WorkoutSetPosition;
  onCancel: () => void;
  onApply: (values: SetCorrectionValues) => string | undefined;
  disabled: boolean;
}) {
  const fields = Receipt.fields(position.entry);
  const [values, setValues] = useState<SetCorrectionValues>(() => Object.fromEntries(fields.map(({ key }) => [key, String(position.set[key] ?? "")])));
  const [error, setError] = useState("");
  return (
    <Modal title="Исправить подход" onClose={onCancel}>
      <p className="modal-intro">
        {entryName(position.entry)} · {Receipt.setNumber(position)}. Отметка и таймер не изменятся.
      </p>
      <form className="workout-correction-form" onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        const reason = onApply(values);
        if (reason) setError(reason);
        else onCancel();
      }}>
        <div className="form-grid">
          {fields.map(({ key, label, min, max, integer, optional }, index) => (
            <label key={key}>
              {label}
              <input
                type="number"
                inputMode={integer ? "numeric" : "decimal"}
                required={!optional}
                min={min}
                max={max}
                step={integer ? 1 : "any"}
                value={values[key] ?? ""}
                disabled={disabled}
                data-autofocus={index === 0 ? "true" : undefined}
                onChange={(event) => {
                  setValues((current) => ({ ...current, [key]: event.target.value }));
                  setError("");
                }}
              />
            </label>
          ))}
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onCancel}>Отмена</button>
          <button type="submit" className="button primary" disabled={disabled}>Сохранить подход</button>
        </div>
      </form>
    </Modal>
  );
}

export function WorkoutReceiptPanel({ recorded, next, disabled, onCorrect, onFinish, compact, children }: {
  recorded?: WorkoutSetPosition;
  next?: WorkoutSetPosition;
  disabled: boolean;
  onCorrect: (setId: string, values: SetCorrectionValues) => string | undefined;
  onFinish?: () => void;
  compact?: boolean;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const amount = recorded ? Receipt.amount(recorded) : "";
  const planned = next ? Receipt.amount(next, true) : "";
  const logged = recorded ? (
    <div className="workout-receipt-head">
      <p className="workout-receipt-line" role="status">
        <strong>Записано: </strong>{entryName(recorded.entry)}{amount ? ` · ${amount}` : ""}
      </p>
      <button
        type="button"
        className="workout-receipt-edit"
        aria-label="Исправить записанный подход"
        disabled={disabled}
        onClick={() => setEditing(recorded.set.id)}
      >
        Исправить
      </button>
    </div>
  ) : null;
  const upcoming = next ? (
    <p className="workout-receipt-line workout-receipt-next">
      <strong>Дальше: </strong>{entryName(next.entry)} · {Receipt.setNumber(next)}{planned ? ` · ${planned}` : ""}
    </p>
  ) : null;
  return (
    <section className="workout-receipt" aria-label="После подхода">
      {compact ? <div className="workout-receipt-summary">{logged}{upcoming}</div> : logged}
      {children}
      {!compact && upcoming}
      {onFinish ? (
        <button type="button" className="button primary workout-receipt-finish" disabled={disabled} onClick={onFinish}>
          <Check size={17} aria-hidden="true" /> Завершить тренировку
        </button>
      ) : null}
      {recorded && editing === recorded.set.id ? (
        <CorrectSetDialog
          key={editing}
          position={recorded}
          disabled={disabled}
          onCancel={() => setEditing(null)}
          onApply={(values) => onCorrect(recorded.set.id, values)}
        />
      ) : null}
    </section>
  );
}
