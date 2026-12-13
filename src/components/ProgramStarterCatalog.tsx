import { useState, type Ref } from "react";
import { ArrowRight, ChevronDown, Dumbbell, Layers3, Plus } from "lucide-react";
import { LAID_WEEKS, LaidDupPlan } from "../domain/LaidDupPlan";
import { DAY_NAMES, DELOAD_CYCLE, TrainingProgram } from "../domain/TrainingProgram";
import { quantity } from "../lib/quantity";

export type ProgramTemplateId = Parameters<typeof TrainingProgram.starter>[0] | "v2" | "laid" | "laid-v3";
type TemplateDay = { name: string; days: readonly number[]; moves?: number };
type Template = { id: ProgramTemplateId; name: string; description: string; cycle: string; schedule: TemplateDay[] };

function weekly(id: Parameters<typeof TrainingProgram.starter>[0], name: string, description: string): Template {
  return {
    id, name, description, cycle: "Повторяется каждую неделю",
    schedule: TrainingProgram.starterSpecs(id).map((day) => ({
      name: day.name, days: day.days, moves: day.ids.length,
    })),
  };
}

function laid(version: "v1" | "v3"): Template {
  const v3 = version === "v3";
  const slots = v3 ? LaidDupPlan.slotsForV3() : LaidDupPlan.slotsForRhythm("6x1");
  return {
    id: v3 ? "laid-v3" : "laid",
    name: v3 ? "Hypertrophy Max · DUP v3 (5 дней)" : `Дэвид Лейд · DUP · ${LAID_WEEKS} недель · 6 дней`,
    description: v3 ? "Жимы, тяги и ноги · акцент на грудь и среднюю дельту" : "Тяжёлые и объёмные дни · веса от 1ПМ",
    cycle: v3 ? `${LaidDupPlan.V3_WEEKS} недель · последняя разгрузочная` : `${LAID_WEEKS} недель · 3 волны`,
    schedule: slots.flatMap((day, weekday) => day ? [{ name: LaidDupPlan.dayShort(day, version), days: [weekday] }] : []),
  };
}

const groups = [
  { id: "weekly", title: "Недельные планы", icon: Dumbbell, templates: [
    weekly("full", "Всё тело", "Все основные группы мышц за одну тренировку"),
    weekly("split", "Верх / низ", "Отдельные тренировки верха и низа, по два раза"),
    weekly("ppl", "Жимы / тяги / ноги", "Один акцент на каждый тренировочный день"),
    weekly("strength", "База 5 × 5", "Приседания, жим и тяга · 5 подходов по 5 повторений"),
  ] },
  { id: "cycles", title: "Планы с периодизацией", icon: Layers3, templates: [
    laid("v3"),
    laid("v1"),
    {
      id: "v2" as const,
      name: "Программа v2 · 5 дней",
      description: "Четыре тренировки верха, одна для ног и икр",
      cycle: `Разгрузка каждую ${DELOAD_CYCLE.weeks}-ю неделю`,
      schedule: TrainingProgram.programV2Specs().map((day) => ({
        name: day.name, days: day.days, moves: day.items.length,
      })),
    },
  ] },
];
const daysPerWeek = ({ schedule }: Template) => new Set(schedule.flatMap(({ days }) => days)).size;
const allTemplates = groups.flatMap(({ templates }) => templates);
const frequencies = [...new Set(allTemplates.map(daysPerWeek))].sort((a, b) => a - b);
const daysLabel = (days: number) => quantity(days, "день", "дня", "дней");

type Props = {
  headingRef: Ref<HTMLHeadingElement>;
  busy: boolean;
  hasSaved: boolean;
  onChoose: (id: ProgramTemplateId, name: string) => void;
};

export default function ProgramStarterCatalog({ headingRef, busy, hasSaved, onChoose }: Props) {
  const [frequency, setFrequency] = useState<number | null>(null);
  const total = frequency === null ? allTemplates.length : allTemplates.filter((item) => daysPerWeek(item) === frequency).length;
  return (
    <section className="starter-plans" aria-labelledby="starter-plans-title">
      <header className="section-heading">
        <div>
          <h2 id="starter-plans-title" className="program-section-anchor" ref={headingRef} tabIndex={-1}>Шаблоны</h2>
          <p className="program-library-meta">Выбери, сколько дней в неделю можешь тренироваться. Расписание можно изменить.</p>
        </div>
      </header>
      <div className="starter-filter">
        <div className="starter-frequencies" role="group" aria-label="Тренировочных дней в неделю">
          <button type="button" aria-pressed={frequency === null} onClick={() => setFrequency(null)}>Все</button>
          {frequencies.map((days) => (
            <button type="button" key={days} aria-pressed={frequency === days} onClick={() => setFrequency(days)}>
              {daysLabel(days)}
            </button>
          ))}
        </div>
        <span className="starter-count" role="status">{quantity(total, "шаблон", "шаблона", "шаблонов")}</span>
      </div>
      <div className="starter-collections">
        {groups.map(({ id, title, icon: Icon, templates }) => {
          const matching = frequency === null ? templates : templates.filter((item) => daysPerWeek(item) === frequency);
          if (!matching.length) return null;
          return (
            <section className="starter-collection" key={id} aria-labelledby={`starter-${id}-title`}>
              <h3 className="program-group-title" id={`starter-${id}-title`}>
                <Icon size={16} aria-hidden="true" />
                {title}
              </h3>
              <div className="starter-grid">
                {matching.map((template) => {
                  const setup = template.id === "laid" || template.id === "laid-v3";
                  const Action = setup || hasSaved ? ArrowRight : Plus;
                  return (
                    <article className="starter-option" key={template.id}>
                      <button type="button" className="starter-card" disabled={busy}
                        aria-haspopup={setup || hasSaved ? "dialog" : undefined} onClick={() => onChoose(template.id, template.name)}>
                        <span className="starter-card-copy">
                          <b>{template.name}</b>
                          <small>{template.description}</small>
                          <span className="starter-card-facts">
                            <strong>{daysLabel(daysPerWeek(template))} в неделю</strong>
                            <span>{template.cycle}</span>
                          </span>
                        </span>
                        <span className="starter-card-action">
                          <Action size={16} aria-hidden="true" />
                          {setup ? "Настроить" : hasSaved ? "Выбрать" : "Добавить"}
                        </span>
                      </button>
                      <details className="starter-rhythm">
                        <summary aria-label={`Дни по умолчанию: ${template.name}`}>
                          <ChevronDown size={16} aria-hidden="true" />
                          Дни по умолчанию
                        </summary>
                        <ul role="list">
                          {template.schedule.map(({ name, days, moves }) => (
                            <li key={name}>
                              <b>{days.map((day) => DAY_NAMES[day]).join(" · ")}</b>
                              <span>{name}{moves === undefined ? null : <small>{quantity(moves, "упражнение", "упражнения", "упражнений")}</small>}</span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
