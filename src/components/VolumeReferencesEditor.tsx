import { useState } from "react";
import { MUSCLES, type Muscle } from "../data/muscles";
import { VolumeReferences, VOLUME_REFERENCE_KEYS, type VolumeReferenceOverrides } from "../domain/VolumeReferences";
import Select from "./Select";

const FIELD_LABELS = {
  mv: "MV · поддержание",
  mev: "MEV · нижний ориентир роста",
  mavLow: "MAV · от",
  mavHigh: "MAV · до",
  mrv: "MRV · верхний ориентир",
};

export function VolumeReferencesEditor({ value, onChange }: {
  value?: VolumeReferenceOverrides;
  onChange: (value: VolumeReferenceOverrides | undefined) => void;
}) {
  const [muscle, setMuscle] = useState<Muscle>("chest");
  const [open, setOpen] = useState(false);
  const customRow = value?.[muscle];
  const row = customRow ?? VolumeReferences.resolve(muscle);
  return (
    <section className="settings-inventory" aria-label="Спортивные ориентиры объёма">
      <button type="button" className="button secondary full-width" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Скрыть ориентиры объёма" : "Настроить ориентиры объёма"}
      </button>
      {open && <>
        <p className="tiny">Границы для сравнения объёма: прямые подходы + половина косвенных. Это спортивные ориентиры, не нормы восстановления. Личная цель прямых подходов — отдельная настройка.</p>
        <Select aria-label="Группа для настройки ориентиров объёма" value={muscle}
          options={MUSCLES.map((zone) => ({ value: zone.id, label: zone.name }))}
          onChange={(id) => setMuscle(id as Muscle)} />
        <b>{customRow ? "Свои ориентиры" : "Справочные ориентиры"} · экв. подх.</b>
        <div className="goal-settings">
          {VOLUME_REFERENCE_KEYS.map((key) => (
            <label key={key}>
              <span>{FIELD_LABELS[key]}</span>
              <input aria-label={FIELD_LABELS[key]} type="number" min="0" step="0.5" inputMode="decimal"
                value={Number.isFinite(row[key]) ? row[key] : ""}
                onChange={(event) => onChange(VolumeReferences.withDraftRow(value, muscle, { ...row, [key]: event.currentTarget.valueAsNumber }))} />
            </label>
          ))}
        </div>
        <button type="button" className="button secondary" disabled={!customRow}
          onClick={() => onChange(VolumeReferences.withDraftRow(value, muscle))}>
          Вернуть справочные для этой группы
        </button>
        <button type="button" className="button secondary" disabled={!value || !Object.keys(value).length} onClick={() => onChange(undefined)}>
          Вернуть справочные для всех групп
        </button>
      </>}
    </section>
  );
}
