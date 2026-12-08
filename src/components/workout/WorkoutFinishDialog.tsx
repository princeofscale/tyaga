import { useId, useState } from "react";
import Modal from "../Modal";
import { WorkoutDuration, type DurationReview } from "../../domain/WorkoutDuration";

export function WorkoutFinishDialog({ review, onContinue, onConfirm }: {
  review: DurationReview;
  onContinue: () => void;
  onConfirm: (minutes: number) => void;
}) {
  const [text, setText] = useState(review.minutes === null ? "" : String(review.minutes));
  const minutes = text.trim() === "" ? null : Number(text);
  const valid = WorkoutDuration.isValid(minutes);
  const id = useId();
  const explanation = review.source === "last-set"
    ? "Похоже, тренировка осталась открытой. Подставили время таймера на момент последнего отмеченного подхода."
    : review.source === "estimate"
      ? "Для этой записи нет времени по таймеру. Подставили примерную длительность по выполненным подходам."
      : "Не удалось надёжно определить, когда закончилась тренировка. Введи длительность вручную.";

  return (
    <Modal title="Проверь длительность тренировки" onClose={onContinue}>
      <p className="modal-intro" id={`${id}-hint`}>
        {explanation}{review.clockMinutes !== null && review.source !== "estimate" ? ` Счётчик сейчас: ${review.clockMinutes} мин.` : ""}
        {" "}Можно изменить минуты или вернуться к тренировке: подходы останутся в черновике.
      </p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (valid) onConfirm(minutes);
      }}>
        <div className="form-grid">
          <label htmlFor={id}>
            Длительность тренировки, минуты
            <input
              id={id}
              aria-describedby={`${id}-hint`}
              type="number"
              inputMode="decimal"
              required
              min={0}
              max={WorkoutDuration.MAX_MINUTES}
              step="any"
              data-autofocus={review.minutes === null ? "true" : undefined}
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
            />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onContinue}>Продолжить тренировку</button>
          <button type="submit" className="button primary" disabled={!valid}>Подтвердить и сохранить</button>
        </div>
      </form>
    </Modal>
  );
}
