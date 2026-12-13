import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Sparkles } from "lucide-react";
import { ANATOMICAL_MUSCLES } from "../data/muscles";
import { JOINT_ZONES, JOINT_ZONE_LABELS, REGION_META, type HypertrophyRegionId } from "../domain/BiomechanicsCatalogV3";
import { BiomechanicalMuscleAgent, type AgentExerciseMarking } from "../domain/BiomechanicalMuscleAgent";
import { BiomechanicsProfileStore } from "../domain/BiomechanicsProfile";
import type { AgentResolveResponse, ClarifyingChip } from "../domain/KinematicTypesV4";
import { fmt } from "../lib/model";
import { useStorageRevision } from "../lib/useNow";
import TechniqueComparison from "./TechniqueComparison";

const MUSCLE_NAME_BY_ID = new Map<string, string>(ANATOMICAL_MUSCLES.map((m) => [m.id, m.name]));
const muscleLabel = (id: string) => MUSCLE_NAME_BY_ID.get(id) ?? id;

const QUICK_EXAMPLES = [
  "Жим штанги лёжа",
  "Тяга в тренажёре Хаммер",
  "Жим ногами, стопы высоко и широко",
  "Bayesian Cable Curl",
];

const SOURCES = {
  llm_v4: "ИИ по описанию",
  vlm_v4: "ИИ по фото и описанию",
  d1_cache: "Сохранённый разбор",
  seed_v3: "Каталог «Тяги»",
  offline_kinematic: "Правила по описанию",
};

type Props = {
  accountId?: string;
  initialQuery?: string;
  compact?: boolean;
  onApplyToExercise?: (payload: AgentExerciseMarking & { rationale: string }) => void;
};

async function preparePhoto(file: File) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Keep room for the description in the Worker's 500 KB JSON request.
    for (const quality of [0.78, 0.6, 0.45]) {
      const encoded = canvas.toDataURL("image/jpeg", quality);
      if (encoded.startsWith("data:image/jpeg;") && encoded.length < 490_000) return encoded;
    }
    throw new Error();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function MuscleRoles({ result, longLevers }: { result: AgentResolveResponse; longLevers: boolean }) {
  const { solved } = result;
  const groups = [
    { title: "Основные", kind: "primary", muscles: solved.primaryMuscles },
    { title: "Вспомогательные", kind: "assistant", muscles: solved.assistantMuscles },
    { title: "Стабилизаторы", kind: "stab", muscles: solved.stabilizerMuscles },
  ];
  const zones = JOINT_ZONES.filter((zone) => solved.jointRisk[zone] >= 2);
  return (
    <>
      <div className="bma-muscles-grid">
        {groups.filter(({ muscles }) => muscles.length).map(({ title, kind, muscles }) => (
          <div className="bma-muscle-group" role="group" aria-label={title} key={kind}>
            <span className={`bma-group-title is-${kind}`}>{title}</span>
            <div className="bma-tag-wrap">
              {muscles.map((m) => (
                <span key={m} className={`bma-muscle-tag is-${kind}`}>{muscleLabel(m)}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <details className="bma-details bma-method">
        <summary>Как читать оценку</summary>
        {!result.clarifiedLocally && result.rationale ? <p><strong>Исходный разбор.</strong> {result.rationale}</p> : null}
        <p>Один рабочий подход даёт основной мышце 1,0, вспомогательной 0,5, стабилизатору 0. Это учёт объёма, а не доли силы или роста мышц.</p>
        <div className="bma-regions-line">
          {(Object.entries(solved.regions) as Array<[HypertrophyRegionId, 1 | 0.5]>).map(([reg, weight]) => (
            <span key={reg} className={`bma-reg-chip${weight === 1 ? " is-primary" : ""}`}>
              {REGION_META[reg]?.label ?? reg} · {weight === 1 ? "1,0" : "0,5"}
            </span>
          ))}
        </div>
        <p><strong>Стимул и утомление (SFR) · {fmt(longLevers ? solved.sfrLongLevers : solved.sfrBase)}/10.</strong>{" "}
          Чем выше балл, тем больше стимула относительно утомления ожидает модель.
          {longLevers ? " Включена настройка «Учитывать длинные конечности»." : ""}
        </p>
        <p><strong>Растяжение · {solved.stretchScore}/3.</strong> Насколько выражена нагрузка в растянутом положении по модели.</p>
        {zones.length ? (
          <p><strong>Нагрузка по зонам.</strong>{" "}
            {zones.map((zone) => `${JOINT_ZONE_LABELS[zone]}: ${solved.jointRisk[zone]}/3`).join(" · ")}.
            Показаны базовые оценки от 2 из 3. Это не прогноз травмы.
          </p>
        ) : null}
      </details>
    </>
  );
}

export default function BiomechanicalAgentPanel({
  accountId, initialQuery = "", compact = false, onApplyToExercise,
}: Props) {
  const [customQuery, setCustomQuery] = useState<string | null>(null);
  const query = customQuery ?? initialQuery;
  const [brandHint, setBrandHint] = useState("");
  const [imageBase64, setImageBase64] = useState<string>();
  const [preparing, setPreparing] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [original, setOriginal] = useState<AgentResolveResponse | null>(null);
  const [variant, setVariant] = useState<ClarifyingChip | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [applied, setApplied] = useState(false);

  const agent = useMemo(() => new BiomechanicalMuscleAgent(), []);
  const bioRev = useStorageRevision(["tyaga:biomechanics-profile-change"]);
  const longLevers = useMemo(() => {
    void bioRev;
    return BiomechanicsProfileStore.read(undefined, accountId).longLevers;
  }, [accountId, bioRev]);

  // A new description, brand or attachment makes the previous answer unusable,
  // even when an older network request finishes after the input changed.
  function invalidate() {
    requestId.current++;
    setBusy(false);
    setOriginal(null);
    setAnswers([]);
    setVariant(null);
    setApplied(false);
  }

  useEffect(() => {
    if (customQuery === null) invalidate();
  }, [initialQuery, customQuery]);

  useEffect(() => {
    const title = resultTitle.current;
    const active = document.activeElement;
    if (title && (active === document.body || title.closest(".bma-panel")?.contains(active))) {
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }, [original]);

  const runResolve = async (example?: string) => {
    const q = (example ?? query).trim();
    if (busy || preparing || !q) return;
    if (example) setCustomQuery(example);
    invalidate();
    const id = requestId.current;
    setBusy(true);
    try {
      const res = await agent.resolve({
        queryText: q,
        locale: "ru",
        imageBase64,
        machineBrandHint: brandHint.trim() || undefined,
        longLevers,
      });
      if (id === requestId.current) setOriginal(res);
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  };

  const applyChip = (chip: ClarifyingChip) => {
    if (!original) return;
    const next = agent.answerQuestion(original, chip);
    if (next === original) return;
    setOriginal(next);
    setAnswers((prev) => [...prev, chip.label]);
  };

  // Each comparison starts from the same confirmed input, never a previous variant.
  const result = useMemo(() => original && variant
    ? { ...original, ...agent.applyClarifyingChip(original.descriptor, variant) }
    : original, [agent, original, variant]);
  const question = original?.verification.passed ? original.clarifyingQuestions[0] : null;
  const marking = result ? BiomechanicalMuscleAgent.exerciseMarking(result) : null;
  const handleApply = () => {
    if (!result || !marking || !onApplyToExercise) return;
    const technique = variant?.label ?? answers.join(" · ");
    onApplyToExercise({
      ...marking,
      rationale: technique
        ? `Вариант: ${technique}. Основные мышцы по модели: ${result.solved.primaryMuscles.map(muscleLabel).join(", ")}.`
        : result.rationale,
    });
    setApplied(true);
  };

  const handlePhoto = async (file: File) => {
    invalidate();
    setPhotoError(false);
    setPreparing(true);
    try {
      setImageBase64(await preparePhoto(file));
    } catch {
      setPhotoError(true);
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className={`bma-panel${compact ? " is-compact" : ""}`}>
      <div className="bma-header">
        {compact ? <strong><Sparkles size={14} aria-hidden="true" /> Биомеханика</strong> : null}
        <p className="bma-sub">
          Опиши движение и хват. Модель оценивает роли мышц, а не измеряет нагрузку.
        </p>
      </div>
      <div className="bma-input-box">
        <div className="bma-row">
          <input
            type="text"
            value={query}
            data-autofocus={compact ? undefined : true}
            maxLength={240}
            onChange={(e) => { invalidate(); setCustomQuery(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void runResolve();
              }
            }}
            placeholder="Например, жим гантелей лёжа"
            aria-label="Описание упражнения или тренажёра"
          />
          <button type="button" className="button primary bma-run-btn"
            disabled={busy || preparing || !query.trim()} onClick={() => void runResolve()}>
            {busy ? "Анализ…" : "Разобрать"}
          </button>
        </div>

        {!compact ? (
          <div className="bma-extras">
            <input
              type="text"
              className="bma-brand-input"
              maxLength={120}
              value={brandHint}
              onChange={(e) => { invalidate(); setBrandHint(e.target.value); }}
              placeholder="Бренд или модель"
              aria-label="Бренд или модель тренажёра"
            />
            <input type="file" accept="image/*" hidden ref={fileInput} onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handlePhoto(file);
              e.target.value = "";
            }} />
            <button type="button" className="bma-photo-btn" disabled={preparing}
              onClick={() => {
                if (imageBase64) {
                  invalidate();
                  setImageBase64(undefined);
                } else fileInput.current?.click();
              }}>
              <Camera size={15} aria-hidden="true" />
              {preparing ? "Подготовка…" : imageBase64 ? "Убрать фото" : "Фото тренажёра"}
            </button>
            {photoError ? <p className="bma-sub" role="alert">Фото не добавлено. Попробуй другое изображение.</p> : null}
            {imageBase64 ? <p className="bma-sub" role="status">Фото прикреплено. «Разобрать» отправит его вместе с описанием.</p> : null}
          </div>
        ) : null}

        {!result && !busy && !preparing && !imageBase64 && !brandHint.trim() ? (
          <div className="bma-examples" role="group" aria-label="Примеры для разбора">
            {QUICK_EXAMPLES.slice(0, compact ? 2 : 4).map((ex) => (
              <button key={ex} type="button" className="bma-example-chip" onClick={() => void runResolve(ex)}>
                {ex}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="sr-only" role="status">{busy ? "Разбираем упражнение" : ""}</div>

      {original && result ? (
        <div className="bma-result">
          <div className="bma-result-head">
            <h3 ref={resultTitle} tabIndex={-1}>{original.displayName}</h3>
            <span className="bma-meta-pill">{SOURCES[original.source]}</span>
          </div>
          {imageBase64 && original.source !== "vlm_v4" ? (
            <p className="bma-sub" role="status">Фото не учтено. Разбор только по описанию.</p>
          ) : null}
          {question ? (
            <div className="bma-clarify-box" role="group" aria-label={question.question}>
              <span>Уточнение {answers.length + 1} из {answers.length + original.clarifyingQuestions.length}</span>
              <strong>{question.question}</strong>
              <div className="bma-clarify-chips">
                {question.chips.map((chip) => (
                  <button key={chip.id} type="button" className="bma-clarify-chip" onClick={() => applyChip(chip)}>
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          ) : !BiomechanicalMuscleAgent.exerciseMarking(original) ? (
            <p className="bma-sub" role="status">
              Недостаточно данных для разметки. Добавь к названию траекторию движения или положение тела и повтори разбор.
            </p>
          ) : (
            <>
              <TechniqueComparison original={original} current={result} selected={variant}
                onSelect={(next) => { setVariant(next); setApplied(false); }} />
              {marking ? <MuscleRoles result={result} longLevers={longLevers} /> : null}
              {answers.length ? (
                <p className="bma-sub">Исходные уточнения: {answers.join(" · ")}.</p>
              ) : null}
            </>
          )}
          {onApplyToExercise ? (
            <>
              {marking ? <p className="bma-sub">Оборудование и способ записи веса не изменятся.</p> : null}
              <button type="button" className="button primary full-width bma-apply-btn" disabled={!marking} onClick={handleApply}>
                <Check size={15} aria-hidden="true" />
                {applied ? "Разметка применена к упражнению" : "Применить разметку мышц к упражнению"}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
