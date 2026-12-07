import {
  useEffect,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
} from "react";
import { trimLeadingZeros } from "../lib/numberField";

type EmptyValue = number | null | undefined;

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange"
> & {
  value: EmptyValue;
  emptyValue: EmptyValue;
  onValueChange: (value: EmptyValue) => void;
  /** Когда true, стартовое `0` в модели (не набранное вручную) отображается пустым. */
  zeroAsEmpty?: boolean;
};

function formatValue(value: EmptyValue, zeroAsEmpty: boolean): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  if (zeroAsEmpty && value === 0) return "";
  return String(value);
}

/**
 * Числовое поле, позволяющее полностью стереть значение без автоподстановки «0».
 */
export function ClearableNumberInput({
  value,
  emptyValue,
  onValueChange,
  zeroAsEmpty = false,
  onFocus,
  onBlur,
  ...rest
}: Props) {
  const [text, setText] = useState<string>(() => formatValue(value, zeroAsEmpty));

  // Синхронизируемся только с изменениями модели, а не с каждым символом.
  // Например, число подходов в программе не меняется, пока поле пустое.
  useEffect(() => {
    setText((current) => {
      if (current === "" && value === emptyValue) return current;
      if (current !== "" && Number(current) === value) return current;
      return formatValue(value, zeroAsEmpty);
    });
  }, [value, emptyValue, zeroAsEmpty]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = trimLeadingZeros(event.target);
    if (raw === "") {
      setText("");
      onValueChange(emptyValue);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    setText(raw);
    onValueChange(parsed);
  };

  return (
    <input
      {...rest}
      type="number"
      value={text}
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={handleChange}
    />
  );
}
