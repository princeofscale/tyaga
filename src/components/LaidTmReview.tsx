import { ChevronDown } from "lucide-react";
import { m, useReducedMotion } from "motion/react";
import { LaidDupPlan, type V2TmReview } from "../domain/LaidDupPlan";
import { LAID_V2_WAVE_RIR } from "../domain/laidDupData";
import type { V2SessionSignal } from "../domain/LaidV2Progression";
import { dateLabel } from "../lib/calendar";
import type { RoutinePeriodization } from "../lib/types";
import { formatWorkoutClock as clock } from "./workout/formatWorkoutClock";

type Props = {
  updates: V2TmReview[]; scheduled: V2TmReview[]; week: number; busy: boolean;
  plan: RoutinePeriodization; accountId?: string;
  onApply?: (changes: Pick<V2TmReview, "lift" | "toMax">[]) => void;
};
const kg = LaidDupPlan.kg;
const reserve = (n: number) => String(n).replace(".", ",");
const stimulus = { S: "Силовой", M: "Средний", H: "Объёмный" };

function Comparison({ signal: s, prior }: { signal: V2SessionSignal; prior?: V2SessionSignal }) {
  const { target: t } = s;
  const wave = LAID_V2_WAVE_RIR[s.wave];
  const planned = t.rir === wave.heavyTarget ? wave.heavyLabel : reserve(t.rir);
  return (
    <section className="laid-tm-set">
      <h5><time dateTime={s.date}>{dateLabel(s.date)}</time> · {stimulus[s.stimulus]} день</h5>
      <dl>
        <dt>План</dt><dd>{kg(t.loadKg)} кг × {t.reps} · RIR {planned}</dd>
        <dt>Факт</dt><dd><strong>{kg(s.weight)} кг × {s.reps} · RIR {reserve(s.rir)}</strong></dd>
        <dt>Пауза</dt><dd>{clock(s.restSeconds)} · план {clock(t.restSeconds)}{!s.normalRest && " · длинная"}</dd>
      </dl>
      {prior && <p>Раньше, <time dateTime={prior.date}>{dateLabel(prior.date)}</time>: {kg(prior.weight)} кг × {prior.reps} · RIR {reserve(prior.rir)} · пауза {clock(prior.restSeconds)}.</p>}
    </section>
  );
}

type Preview = ReturnType<typeof LaidDupPlan.v2TmPreview>;

function NextWeek({ days, week }: { days: Preview; week: number }) {
  const load = (before: number, after: number) => {
    if (!before || !after) return "вес вручную";
    return before === after ? `${kg(after)} кг · без изменений` : `${kg(before)} → ${kg(after)} кг`;
  };
  return days.map(({ slot, before, after }) => (
    <section key={slot} className="laid-tm-set laid-tm-preview">
      <h5>Неделя {week}{days.length > 1 && ` · ноги ${slot === "legs1" ? 1 : 2}`}
        {after.stimulus && ` · ${stimulus[after.stimulus].toLowerCase()} день`}</h5>
      <dl>
        <dt>1 × {after.heavy.reps}</dt><dd>{load(before.heavy.weightKg, after.heavy.weightKg)}</dd>
        <dt>{after.work.sets} × {after.work.reps}</dt><dd>{load(before.work.weightKg, after.work.weightKg)}</dd>
      </dl>
    </section>
  ));
}

function Change({ review, name, saved, days, week }: {
  review: V2TmReview; name: string; saved: boolean; days: Preview; week: number;
}) {
  const { pair, improvedOver } = review.evidence;
  const up = review.status === "increased";
  const reason = !up ? "Дважды тяжелее плана" : improvedOver ? "Два улучшения по журналу" : "Дважды легче плана";
  return (
    <details className="laid-tm-change">
      <summary>
        <span><b>{name}</b><strong>{kg(review.fromMax)} → {kg(review.toMax)} кг</strong></span>
        <span>{reason}{!saved && review.needsConfirmation && " · без силового дня, только вручную"}</span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="laid-tm-evidence">
        <p>{!up ? "Дважды не хватило повторов или запаса. Можно снизить ТМ."
          : improvedOver ? "В обоих сравнениях вырос вес или число повторов, а запас не уменьшился. Это не замер 1ПМ."
            : "Возможно, ТМ был занижен. По этим данным рост силы не подтверждён."}</p>
        <NextWeek days={days} week={week} />
        {pair.map((s, i) => <Comparison key={s.id} signal={s} prior={improvedOver?.[i]} />)}
        {pair.some(s => s.rir > 4) && <p>Запас больше 4 записан как есть. Для расчёта учитываем не больше 4.</p>}
        {pair.some(s => !s.normalRest) && <p>Пауза длиннее обычной. Этот подход сравниваем только с планом.</p>}
      </div>
    </details>
  );
}

export function LaidTmReview({ updates, scheduled, plan, accountId, week, busy, onApply }: Props) {
  const reduced = useReducedMotion();
  const list = (items: V2TmReview[], saved: boolean) => items.map(review => (
    <Change key={`${review.lift}:${saved}`} review={review} saved={saved}
      days={LaidDupPlan.v2TmPreview(plan, week - 1, review, accountId)} week={week}
      name={LaidDupPlan.liftLabel(review.lift, plan.substitutions, "v2")} />
  ));
  return (
    <m.div className="laid-suggest laid-tm-review" initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }} exit={reduced ? undefined : { opacity: 0 }} transition={{ duration: 0.18 }}>
      {scheduled.length > 0 && <>
        <b role="status">ТМ на неделю {week} · запланировано</b>
        {list(scheduled, true)}
      </>}
      {!!updates.length && onApply && <>
        <b>Поправка к тренировочному максимуму</b>
        {list(updates, false)}
        <p className="tiny">Текущая неделя не изменится. Это не новый рекорд.</p>
        <button type="button" className="button secondary" disabled={busy}
          onClick={() => onApply(updates.map(({ lift, toMax }) => ({ lift, toMax })))}>
          Применить ТМ с недели {week}
        </button>
      </>}
    </m.div>
  );
}
