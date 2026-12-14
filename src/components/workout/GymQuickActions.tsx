import { SlidersHorizontal } from "lucide-react";
import Select from "../Select";
import { inputNumber } from "./workoutViewHelpers";
import { gymDeltas, repSteps, timeSteps, weightSteps, type GymActionSettings } from "./gymActionSettings";

type Props = {
  settings: GymActionSettings;
  onChange: (value: GymActionSettings) => void;
  equipmentStep: number;
  loadLabel?: string;
  timed: boolean;
  repeatRir: boolean;
  rir?: number | null;
  onWeight: (delta: number) => void;
  onReps: (delta: number) => void;
  onRir: (value: number | null) => void;
};

const options = (values: number[], unit: string) => values.map(value => ({
  value: String(value), label: `${inputNumber(value)} ${unit}`,
}));

export function GymQuickActions({
  settings, onChange, equipmentStep, loadLabel, timed, repeatRir, rir, onWeight, onReps, onRir,
}: Props) {
  const step = timed ? settings.timeStep : settings.repStep;
  const stepLabel = timed ? "Шаг времени" : "Шаг повторов";
  const update = (patch: Partial<GymActionSettings>) => onChange({ ...settings, ...patch });
  return (
    <>
      <div className="gym-thumb-controls" role="group" aria-label="Быстрая правка одной рукой">
        {loadLabel && settings.showWeight && (
          <div className="gym-thumb-weights" role="group" aria-label={loadLabel}>
            <span className="gym-thumb-label">кг</span>
            {gymDeltas(settings.weightStep ?? equipmentStep).map(delta => (
              <button type="button" className="gym-thumb-btn" key={delta} onClick={() => onWeight(delta)}>
                {delta < 0 ? "−" : "+"}{inputNumber(Math.abs(delta))}
              </button>
            ))}
          </div>
        )}
        {settings.showReps && (
          <div className="gym-thumb-reps">
            <span className="gym-thumb-label">{timed ? "Сек" : "Повт"}</span>
            {gymDeltas(step, timed).map(delta => (
              <button type="button" className="gym-thumb-btn" key={delta} onClick={() => onReps(delta)}
                aria-label={`${delta < 0 ? "Уменьшить" : "Увеличить"} ${timed ? "время" : "повторы"} на ${Math.abs(delta)}${timed ? " с" : ""}`}>
                {delta < 0 ? "−" : "+"}{Math.abs(delta)}
              </button>
            ))}
          </div>
        )}
        {!timed && settings.showRir && (
          <div className="gym-thumb-rir">
            <span className="gym-thumb-label">Запас повторов · RIR{repeatRir ? " · с повтором" : ""}</span>
            {[0, 1, 2, 3, 4].map(value => (
              <button type="button" key={value} aria-pressed={rir === value}
                className={`gym-thumb-rir-btn${rir === value ? " active" : ""}`}
                onClick={() => onRir(rir === value ? null : value)}>
                {value}
              </button>
            ))}
          </div>
        )}
      </div>
      <details className="gym-quick-settings">
        <summary><SlidersHorizontal size={16} aria-hidden="true" />Настроить быстрые действия</summary>
        <div className="gym-quick-options">
          {loadLabel && <label>Шаг веса
            <Select aria-label="Шаг веса" value={String(settings.weightStep ?? "auto")}
              options={[
                { value: "auto", label: `Авто · ${inputNumber(equipmentStep)} кг` },
                ...options(weightSteps, "кг"),
              ]}
              onChange={value => update({ weightStep: value === "auto" ? null : Number(value) })} />
          </label>}
          <label>{stepLabel}
            <Select aria-label={stepLabel} value={String(step)}
              options={timed ? options(timeSteps, "с") : options(repSteps, "повт.")}
              onChange={value => update(timed ? { timeStep: Number(value) } : { repStep: Number(value) })} />
          </label>
          {loadLabel && <label><input type="checkbox" checked={settings.showWeight}
            onChange={event => update({ showWeight: event.target.checked })} />Кнопки веса</label>}
          <label><input type="checkbox" checked={settings.showReps}
            onChange={event => update({ showReps: event.target.checked })} />{timed ? "Кнопки времени" : "Кнопки повторов"}</label>
          {!timed && <label><input type="checkbox" checked={settings.showRir}
            onChange={event => update({ showRir: event.target.checked })} />Кнопки RIR</label>}
        </div>
      </details>
    </>
  );
}
