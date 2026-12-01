import {
  useEffect,
  useRef,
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
  const clearedRef = useRef(false);

  useEffect(() => {
    if (text === "") {
      const stillEmpty =
        value === emptyValue || (zeroAsEmpty && value === 0);
      if (stillEmpty) return;
      if (!clearedRef.current || (value !== null && value !== undefined)) {
        clearedRef.current = false;
        setText(formatValue(value, zeroAsEmpty));
      }
      return;
    }

    const parsed = Number(text);
    if (
      value !== null &&
      value !== undefined &&
      Number.isFinite(parsed) &&
      parsed === value
    ) {
      return;
    }

    clearedRef.current = false;
    setText(formatValue(value, zeroAsEmpty));
  }, [value, emptyValue, zeroAsEmpty, text]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = trimLeadingZeros(event.target);
    if (raw === "") {
      clearedRef.current = true;
      setText("");
      onValueChange(emptyValue);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    clearedRef.current = false;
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
