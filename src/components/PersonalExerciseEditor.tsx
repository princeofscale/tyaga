import { useId, useRef, useState } from "react";
import type { Exercise, Equipment, MuscleRole, RecordingSpec } from "../lib/types";
import { MUSCLES, EXERCISES, exerciseById } from "../lib/model";
import { productService } from "../services/ProductService";
import Select from "./Select";
import BiomechanicalAgentPanel from "./BiomechanicalAgentPanel";

export default function PersonalExerciseEditor({
  accountId,
  exercise,
  initialName,
  addingToWorkout = false,
  onSaved,
  onDeleted,
}: {
  accountId?: string;
  exercise?: Exercise;
  initialName?: string;
  addingToWorkout?: boolean;
  onSaved: (e: Exercise) => void;
  onDeleted?: (id: string) => void;
}) {
  const [name, setName] = useState(exercise?.name ?? initialName ?? "");
  const [aliases, setAliases] = useState(exercise?.aliases?.join("; ") ?? "");
  const [notes, setNotes] = useState(exercise?.tip ?? "");
  const generatedNotes = useRef<string | null>(null);
  const [equipment, setEquipment] = useState<Equipment>(
    exercise?.equipment ?? "gym",
  );
  const [type, setType] = useState<"reps" | "duration">(
    exercise?.recording.type ?? "reps",
  );
  const [loadMode, setLoadMode] = useState<RecordingSpec["loadMode"]>(
    exercise?.recording.loadMode ?? "total_external",
  );
  const [count, setCount] = useState(exercise?.recording.implementCount ?? 1);
  const [unilateral, setUnilateral] = useState(
    exercise?.recording.laterality === "unilateral",
  );
  const [zones, setZones] = useState(() => {
    const declared = exercise?.custom?.declaredZones;
    return declared?.length ? declared : (exercise?.primary ?? []);
  });
  const [basedOn, setBasedOn] = useState(exercise?.custom?.basedOnExerciseId ?? "");
  const [muscleRoles, setMuscleRoles] = useState<Pick<MuscleRole, "muscleId" | "role">[]>(() =>
    exercise?.custom && !exercise.custom.basedOnExerciseId
      ? exercise.muscles.map(({ muscleId, role }) => ({ muscleId, role }))
      : [],
  );
  const [familyId] = useState(
    exercise?.custom?.familyId ?? crypto.randomUUID(),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const muscleHintId = useId();
  const hasDetailedMarking = (type === "reps" && !!basedOn) || muscleRoles.length > 0;

  function changeZone(zone: (typeof zones)[number], checked: boolean) {
    // Ручные группы должны определять и фильтр каталога, и карту мышц.
    setBasedOn("");
    setMuscleRoles([]);
    setZones((current) => checked ? [...current, zone] : current.filter((value) => value !== zone));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await productService.saveExercise({
        familyId,
        name,
        nameEn: exercise?.nameEn ?? "",
        aliases: aliases
          .split(/[;\n]/)
          .map((a) => a.trim())
          .filter(Boolean),
        notes,
        equipment,
        declaredZones: zones,
        basedOnExerciseId: type === "reps" ? basedOn : "",
        ...(muscleRoles.length ? { muscleRoles } : {}),
        recording: {
          type,
          loadMode,
          implementCount: loadMode === "per_implement" ? count : 1,
          laterality: unilateral ? "unilateral" : "bilateral",
        },
      });
      onSaved(result.exercise);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="product-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <label>
          Название упражнения
          <input
            required
            maxLength={120}
            value={name}
            placeholder="Например: тяга моего тренажёра"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div role="group" aria-label="Группы мышц упражнения" aria-describedby={muscleHintId}>
          <p className="field-caption">Группы мышц</p>
          <p className="tiny" id={muscleHintId}>
            {hasDetailedMarking
              ? "Если изменить группы вручную, детальная разметка мышц будет снята."
              : "Можно отметить одну или несколько групп."}
          </p>
          <div className="muscle-chips">
            {MUSCLES.map((muscle) => (
              <label key={muscle.id}>
                <input
                  type="checkbox"
                  value={muscle.id}
                  checked={zones.includes(muscle.id)}
                  onChange={(event) => changeZone(muscle.id, event.target.checked)}
                />
                {muscle.name}
              </label>
            ))}
          </div>
        </div>
        <label>
          Алиасы — через точку с запятой
          <textarea
            rows={2}
            maxLength={2400}
            value={aliases}
            placeholder="Другое название; English name; привычное сокращение"
            onChange={(e) => setAliases(e.target.value)}
          />
        </label>
        <div className="form-grid">
          <label>
            Что записываем
            <Select
              value={type}
              onChange={(v) => setType(v as typeof type)}
              options={[
                { value: "reps", label: "Повторения" },
                { value: "duration", label: "Время в секундах" },
              ]}
            />
          </label>
          <label>
            Оборудование
            <Select
              value={equipment}
              onChange={(v) => setEquipment(v as Equipment)}
              options={[
                { value: "gym", label: "Оборудование зала" },
                { value: "dumbbells", label: "Гантели" },
                { value: "bodyweight", label: "Без оборудования" },
              ]}
            />
          </label>
        </div>
        <label>
          Что означает введённый вес
          <Select
            value={loadMode}
            onChange={(v) => setLoadMode(v as RecordingSpec["loadMode"])}
            options={[
              { value: "total_external", label: "Общий вес: гриф и блины" },
              { value: "per_implement", label: "Вес одной гантели / снаряда" },
              { value: "machine_stack", label: "Число на стеке тренажёра" },
              { value: "bodyweight", label: "Без внешнего веса" },
              { value: "added_bodyweight", label: "Дополнительный вес к весу тела" },
              { value: "assisted_bodyweight", label: "Помощь тренажёра в кг" },
              { value: "legacy_unspecified", label: "Правило неизвестно: сохранить как введено" },
            ]}
          />
        </label>
        {loadMode === "per_implement" ? (
          <label>
            Количество снарядов
            <Select
              value={String(count)}
              onChange={(v) => setCount(Number(v) as 1 | 2)}
              options={[
                { value: "1", label: "Один" },
                { value: "2", label: "Два" },
              ]}
            />
          </label>
        ) : null}
        <label className="check-label">
          <input
            type="checkbox"
            checked={unilateral}
            onChange={(e) => setUnilateral(e.target.checked)}
          />
          Одностороннее: повторы на каждую сторону
        </label>
        <div>
          <BiomechanicalAgentPanel
            accountId={accountId}
            compact
            initialQuery={name}
            onApplyToExercise={({ zones: inferredZones, muscleRoles: inferredRoles, rationale }) => {
              setZones(inferredZones);
              setMuscleRoles(inferredRoles);
              setBasedOn("");
              if (!notes.trim() || notes === generatedNotes.current) {
                generatedNotes.current = rationale;
                setNotes(rationale);
              }
            }}
          />
          {type === "reps" && (
            <div>
              <label>
                Базовое движение для карты мышц
                <Select
                  searchable
                  value={basedOn}
                  onChange={(value) => {
                    setBasedOn(value);
                    if (value) {
                      setMuscleRoles([]);
                      setZones(exerciseById(value, 2)?.primary ?? []);
                    }
                  }}
                  options={[
                    { value: "", label: muscleRoles.length ? "Роли из анализа" : "Без привязки" },
                    ...EXERCISES.map((e) => ({
                      value: e.id,
                      label: e.name,
                      search: [e.nameEn, ...(e.aliases ?? [])].join(" "),
                    })),
                  ]}
                />
              </label>
              <small className="tiny">
                Необязательно: если движение совпадает с каталогом (например, жим в своём тренажёре → жим лёжа), детальные пучки мышц подтянутся для карты тела.
              </small>
            </div>
          )}
          {muscleRoles.length ? (
            <p className="tiny">
              Роли из анализа сохранятся как пользовательская разметка.{" "}
              <button type="button" className="text-button" onClick={() => setMuscleRoles([])}>Убрать роли</button>
            </p>
          ) : null}
        </div>
        <label>
          Техника и заметки
          <textarea
            rows={3}
            maxLength={6000}
            value={notes}
            onChange={(e) => { generatedNotes.current = null; setNotes(e.target.value); }}
            placeholder="Хват, положение сиденья, амплитуда, как считаешь повторы…"
          />
        </label>
        <p className="tiny">
          Этот вариант сохраняется в твоём аккаунте. Мышцы помогают искать
          упражнение. Роли из анализа или базового движения учитываются в карте
          как пользовательская разметка. Расчётный 1ПМ отключён.
        </p>
        {error ? (
          <p className="error-banner" role="alert">
            {error}
          </p>
        ) : null}
        {addingToWorkout && !exercise ? (
          <p className="tiny">
            После сохранения упражнение сразу добавится в текущую тренировку.
          </p>
        ) : null}
        <button className="button primary full-width" type="submit">
          {busy ? "Сохраняем…" : "Сохранить упражнение"}
        </button>
        {exercise && onDeleted ? (
          <button
            className="button secondary danger-text full-width"
            type="button"
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await productService.deleteExercise(exercise.id);
                onDeleted(exercise.id);
              } catch (e) {
                setError(e instanceof Error ? e.message : "Ошибка удаления");
              } finally {
                setBusy(false);
              }
            }}
          >
            Убрать из личного каталога
          </button>
        ) : null}
      </fieldset>
    </form>
  );
}
