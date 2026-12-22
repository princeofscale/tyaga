import { useMemo, useState } from "react";
import { ChartNoAxesCombined, ChevronDown } from "lucide-react";
import { DateText } from "../../domain/DateText";
import { ExecutionIdentity } from "../../domain/ExecutionIdentity";
import { personalTrends, type PersonalTrend, type PersonalTrendKind } from "../../domain/PersonalTrends";
import type { WeakLinkSource } from "../../domain/WeakLinkAnalyzer";
import { recordingLabel } from "../../lib/catalog";
import { workingSets } from "../../lib/quantity";
import type { Muscle, Workout } from "../../lib/types";

type Actions = { onStrength: (key: string) => void; onOpen: (source: WeakLinkSource) => void };
type Props = Actions & { workouts: Workout[]; today: string; timeZone: string };
const reasons: Record<PersonalTrendKind, [string, string]> = {
  fewer: ["Повторов стало меньше", "В обеих последних сериях меньше повторов, чем в каждой из первых двух. Ни в одном подходе не выросли повторы или запас. В последних сериях RIR не выше 3."],
  plateau: ["Возможное плато", "Повторы и запас совпали в каждом подходе все 4 дня. В среднем оставался максимум один повтор в запасе."],
  moreReps: ["Повторов стало больше", "Обе последние серии сильнее по сумме повторов, без снижения повторов или запаса в отдельных подходах."],
  moreReserve: ["Больше запаса", "При тех же повторах в обеих последних сериях запас вырос хотя бы в одном подходе и нигде не снизился."],
  variable: ["Нет устойчивого изменения", "Сравниваем и повторы, и запас в каждом подходе. Изменения неоднозначны или не повторились дважды."],
  reserve: ["Остаётся запас", "При таком запасе нельзя отличить замедление от намеренно лёгкой работы."],
  unknownEffort: ["Не хватает RIR", "Отмечай запас повторов в каждом рабочем подходе. Пропуск не означает подход до отказа."],
  mixedLoad: ["Нагрузка менялась", "После смены веса или помощи меньше повторов не означает спад. На графике можно выбрать одну отметку веса."],
  mixedCount: ["Разное число подходов", "Не сравниваем суммы повторов, если число рабочих подходов на этой отметке изменилось."],
  bodyMass: ["Масса тела различается или неизвестна", "При работе со своим весом для сравнения нужна одинаковая записанная масса тела на всех четырёх тренировках."],
  station: ["Тренажёр не указан", "Укажи станцию при записи, чтобы сравнивать нагрузку на одном и том же тренажёре."],
  insufficient: ["Мало истории", "Нужны 4 разных дня за 5 недель и минимум 14 дней между первым и последним. Варианты считаем отдельно."],
  stale: ["Нет свежих подходов", "С последней записи этого варианта прошло не меньше 14 дней."],
};

const amount = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 3 });
function mark({ series }: PersonalTrend, load: number) {
  return series.spec.loadMode === "bodyweight" ? "Свой вес" : `${amount(load)} ${recordingLabel(series.entry)}`;
}

function TrendRow({ row, onStrength, onOpen }: Actions & { row: PersonalTrend }) {
  const [open, setOpen] = useState(false);
  const { visits, series, kind, comparable } = row;
  const { entry, name, spec } = series;
  const variant = [ExecutionIdentity.describe(entry), !entry.machineSnapshot?.nickname && (entry.equipmentNote || entry.machineInstanceId),
    entry.execution?.tempo && `темп ${entry.execution.tempo}`, entry.execution?.startAngle != null && `от ${entry.execution.startAngle}°`,
    entry.execution?.endAngle != null && `до ${entry.execution.endAngle}°`, spec.repsMode === "per_side" && "на сторону"].filter(Boolean).join(" · ");
  const last = visits.at(-1)!;
  const [label, explanation] = reasons[kind];
  return <article className="personal-trend" data-flagged={row.flagged}>
    <button className="pt-toggle" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="pt-line"><strong>{name}</strong><ChevronDown size={18} aria-hidden="true" /></span>
      {variant && <small>{variant}</small>}
      <b>{label}</b>
      {comparable ? <>
        <small>{mark(row, last.load)} · {workingSets(last.sets.length)}</small>
        <span>{visits.map(v => v.total).join(" → ")} повт.</span>
      </> : kind === "insufficient" && <small>{visits.length < 4 ? `Дней с записями: ${visits.length} из 4` : "Между датами меньше 14 дней"}</small>}
      <small>{visits.length > 1 && `${DateText.day(visits[0].workout.date)} — `}{DateText.day(last.workout.date)}</small>
    </button>
    {open && <div className="pt-proof">
      <p>{explanation}</p>
      {comparable && spec.loadMode.includes("bodyweight") && <p>Масса тела: {amount(entry.bodyMassKg!)} кг.</p>}
      <button type="button" className="pt-graph" aria-label={`График: ${name}${variant ? ` · ${variant}` : ""}`} onClick={() => onStrength(series.key)}>
        <ChartNoAxesCombined size={17} aria-hidden="true" />График упражнения
      </button>
      <small>Нажми на подход, чтобы открыть его в истории. RIR — сколько повторов оставалось в запасе.</small>
      {visits.map(({ workout, sets, load, total }) => {
        const day = DateText.day(workout.date);
        return <div key={workout.id} className="pt-day">
          <time dateTime={workout.date}>{day}</time> · {mark(row, load)} · {total} повт.
          <div className="pt-sets">
            {sets.map((set, i) => <button key={set.id} type="button" onClick={() => onOpen({ workout, setId: set.id })}
              aria-label={`Открыть подход: ${day}, №${i + 1} на этой нагрузке, ${set.reps} повт., RIR ${set.rir === null ? "не указан" : amount(set.rir)}`}>
              <strong>{set.reps} повт.</strong><small>RIR {set.rir === null ? "—" : amount(set.rir)}</small>
            </button>)}
          </div>
        </div>;
      })}
    </div>}
  </article>;
}

export function PersonalTrends({ workouts, today, timeZone, onStrength, onOpen }: Props) {
  const result = useMemo(() => personalTrends(workouts, today, timeZone), [workouts, today, timeZone]);
  const { rows, groups, flagged, comparable } = result;
  const [filter, setFilter] = useState<Muscle>();
  const [moreGroups, setMoreGroups] = useState(false);
  const [moreRows, setMoreRows] = useState(false);
  const selected = groups.find(g => g.id === filter);
  const shown = selected ? rows.filter(row => row.primary.includes(selected.id)) : rows;
  return <section className="personal-trends" aria-label="Личная динамика">
    <strong>{!comparable ? "Пока недостаточно сопоставимых серий" : flagged ? `Спад повторов или плато: ${flagged} из ${comparable}` : "Устойчивого спада или плато не видно"}</strong>
    <p>За 5 недель · {DateText.day(result.window.from)} — {DateText.day(today)}{rows.length > 0 && ` · сопоставимо вариантов: ${comparable} из ${rows.length}`}</p>
    {!comparable && <p>{!rows.length && "Нет обычных рабочих подходов с повторами и известным правилом нагрузки. "}Нужны 4 разных дня за 5 недель, минимум 14 дней наблюдений и запас повторов (RIR) в каждом подходе.</p>}
    <details className="pt-rules">
      <summary>Как сравниваем</summary>
      <p>Для каждого варианта берём последние 4 дня с записями, по одной последней тренировке в день. Между первой и последней — минимум 14 дней, последняя — за последние 14 дней.</p>
      <p>Сравниваем две последние серии с двумя предыдущими. Берём подходы на максимальном рабочем весе или с минимальной помощью. Нужны одинаковая нагрузка, число подходов и отметки RIR. Разминка, разгрузка и специальные подходы не входят.</p>
    </details>
    {groups.length > 0 && <section className="pt-groups" aria-label="Основные мышцы">
      <h3>Основные мышцы</h3>
      <p>Это динамика упражнений, не сила мышц. Для общего вывода нужны спад или плато во всех сопоставимых вариантах хотя бы двух разных упражнений, где группа основная.</p>
      {(moreGroups ? groups : groups.slice(0, 2)).map(group => <button className="pt-group" type="button" key={group.id}
        aria-pressed={selected?.id === group.id} onClick={() => { setFilter(selected?.id === group.id ? undefined : group.id); setMoreRows(false); }}>
        <strong>{group.name}</strong>
        <span>{group.signal ? "Спад или плато во всех сравнениях" : group.comparable < 2 ? "Мало сопоставимых упражнений" : "Нет общего спада или плато"}</span>
        <small>Сравнили: {group.comparable} из {group.total}{group.comparable > 0 && ` · спад или плато: ${group.flagged}`}</small>
      </button>)}
      {groups.length > 2 && <button className="pt-link" type="button" aria-expanded={moreGroups} onClick={() => { setMoreGroups(!moreGroups); setFilter(undefined); setMoreRows(false); }}>
        {moreGroups ? "Свернуть группы" : `Все группы (${groups.length})`}
      </button>}
    </section>}
    {shown.length > 0 && <section className="pt-rows" aria-label="Динамика упражнений">
      <h3>Упражнения{selected && ` · ${selected.name}`}</h3>
      {selected && <button className="pt-link" type="button" onClick={() => { setFilter(undefined); setMoreRows(false); }}>Снять фильтр</button>}
      {(moreRows ? shown : shown.slice(0, 3)).map(row => <TrendRow key={row.series.key} row={row} onStrength={onStrength} onOpen={onOpen} />)}
      {shown.length > 3 && <button className="pt-link" type="button" aria-expanded={moreRows} onClick={() => setMoreRows(!moreRows)}>
        {moreRows ? "Свернуть варианты" : `Все варианты (${shown.length})`}
      </button>}
    </section>}
  </section>;
}
