import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GymInventoryStore } from "../src/domain/GymInventory";
import { LaidV2Log } from "../src/domain/LaidV2Log";
import { LaidDupPlan } from "../src/domain/LaidDupPlan";
import { buildWeekGuide } from "../src/domain/laidDupGuidance";
import { PeriodizationRules } from "../src/domain/PeriodizationRules";
import { ProgressionEngine } from "../src/domain/ProgressionEngine";
import { TrainingProgram } from "../src/domain/TrainingProgram";
import { makeExerciseEntry } from "../src/lib/model";
import { LAID_V2_STIMULUS } from "../src/domain/laidDupData";
import { LaidDupCard } from "../src/components/LaidDupCard";
import LaidDupModal from "../src/components/LaidDupModal";
import { LaidDupSchedule } from "../src/components/LaidDupScheduleModal";
import { LaidSubstitutionsModal } from "../src/components/LaidSubstitutionsModal";
import { LaidRoutineLine } from "../src/components/LaidStatus";
import type { Routine, Workout } from "../src/lib/types";

const MAXES = { squat: 100, bench: 80, deadlift: 140, ohp: 60 };
const START = "2026-11-09";

test("DUP v2 creates exact 124 working sets/cycle (21+19+19+21+23+21), 10-week schedule with week 7 deload, and zero duplicates", () => {
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: MAXES,
    extras: true,
    light: true,
    startMonday: START,
  });

  assert.equal(cycle.length, 6);
  // Rhythm 3+1+3 (Mon, Tue, Wed, Fri, Sat, Sun)
  assert.deepEqual(
    cycle.map((r) => r.days),
    [[0], [1], [2], [4], [5], [6]],
  );

  // Every routine passes PeriodizationRules (shared with Cloudflare Worker)
  for (const r of cycle) {
    const check = PeriodizationRules.check(r.periodization);
    assert.equal(check.ok, true, `PeriodizationRules failed for ${r.name}`);
    assert.equal(r.periodization!.version, "v2");
    assert.equal(r.periodization!.weekMode, undefined);
    assert.equal(LaidDupPlan.usesRollingWeek(r.periodization), false);
    assert.equal(r.periodization!.autoEscalate, false);
    assert.deepEqual(r.periodization!.deloadWeeks, [6]);

    // Zero duplicate exercise IDs within any day
    const ids = r.exercises.map((e) => e.exerciseId);
    assert.equal(new Set(ids).size, ids.length, `duplicate exercise in ${r.name}`);
  }

  // Exact set counts per day: 21 + 19 + 19 + 21 + 23 + 21 = 124
  const perDaySets = cycle.map((r) =>
    r.exercises.reduce((sum, e) => sum + e.sets.filter((s) => !s.warmup).length, 0),
  );
  assert.deepEqual(perDaySets, [21, 19, 19, 21, 23, 21]);
  assert.equal(
    perDaySets.reduce((a, b) => a + b, 0),
    124,
  );

  // Pull 1 uses trap-bar deadlift; Pull 2 has NO floor deadlift (uses chest-supported row)
  const pull1 = cycle.find((r) => r.periodization!.day === "pull1")!;
  const pull2 = cycle.find((r) => r.periodization!.day === "pull2")!;
  assert.equal(pull1.exercises[0].exerciseId, "trap-bar-deadlift");
  assert.equal(pull2.exercises[0].exerciseId, "row-chest-supported");
  assert.ok(!pull2.exercises.some((e) => e.exerciseId === "deadlift-bar" || e.exerciseId === "trap-bar-deadlift"));

  // Total cycle weeks = 10 (9 productive + 1 deload on week 7)
  assert.equal(LaidDupPlan.totalWeeks(cycle[0].periodization), 10);

  // Axial load dramatically reduced compared to v1 original
  const v1Vol = LaidDupPlan.weeklyMuscleVolume({ version: "v1", extras: true });
  const v2Vol = LaidDupPlan.weeklyMuscleVolume({ version: "v2", extras: true });
  assert.ok(v2Vol.axialSets <= 18, `expected <= 18 axial sets in v2, got ${v2Vol.axialSets}`);
  assert.ok(v2Vol.axialSets < v1Vol.axialSets * 0.45);
});

test("DUP v2 staggered stimulus matrix never pairs S-squat with S-deadlift or S-bench with S-OHP, and Wave 1/2/3 + Deload match exact percentages", () => {
  // Check staggered S stimuli across inWave 0, 1, 2
  for (let inWave = 0; inWave < 3; inWave++) {
    const sSquat = LAID_V2_STIMULUS.legs1[inWave] === "S" || LAID_V2_STIMULUS.legs2[inWave] === "S";
    const sDeadlift = LAID_V2_STIMULUS.pull1[inWave] === "S";
    assert.equal(sSquat && sDeadlift, false, `Week ${inWave + 1} overlaps S squat and S trap-bar`);

    const sBench = LAID_V2_STIMULUS.push1[inWave] === "S";
    const sOhp = LAID_V2_STIMULUS.push2[inWave] === "S";
    assert.equal(sBench && sOhp, false, `Week ${inWave + 1} overlaps S bench and S OHP`);
  }

  // Week 1 (Wave 1, A): Legs 1 = H (1×6 @ 85% + 3×10 @ 72.5%), Push 1 = S (1×3 @ 95% + 3×5 @ 85%), Pull 1 = S (1×3 @ 92.5% + 2×4 @ 87.5%)
  const l1w1 = LaidDupPlan.day("legs1", 0, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(l1w1.stimulus, "H");
  assert.equal(l1w1.heavy.reps, 6);
  assert.equal(l1w1.heavy.percent, 85);
  assert.equal(l1w1.heavy.weightKg, 85);
  assert.equal(l1w1.work.sets, 3);
  assert.equal(l1w1.work.reps, 10);
  assert.equal(l1w1.work.percent, 72.5);
  assert.equal(l1w1.work.weightKg, 72.5);

  const l2w1 = LaidDupPlan.day("legs2", 0, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(l2w1.stimulus, "M");
  assert.equal(l2w1.work.sets, 2); // Legs 2 has 2 back-off sets (3 total) to save lumbar for RDL

  const p1w1 = LaidDupPlan.day("push1", 0, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(p1w1.stimulus, "S");
  assert.equal(p1w1.heavy.reps, 3);
  assert.equal(p1w1.heavy.percent, 95);
  assert.equal(p1w1.work.sets, 3);
  assert.equal(p1w1.work.reps, 5);
  assert.equal(p1w1.work.percent, 85);

  const pu1w1 = LaidDupPlan.day("pull1", 0, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(pu1w1.liftExerciseId, "trap-bar-deadlift");
  assert.equal(pu1w1.heavy.reps, 3);
  assert.equal(pu1w1.heavy.percent, 92.5);
  assert.equal(pu1w1.work.sets, 2);
  assert.equal(pu1w1.work.reps, 4);
  assert.equal(pu1w1.work.percent, 87.5);

  // Cycle 7 (index 6) = Active Deload: 2×5 @ 75% TM for squat/bench/ohp, 2×3 @ 75% TM for trap-bar
  const deloadSq = LaidDupPlan.day("legs1", 6, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(deloadSq.isDeload, true);
  assert.equal(deloadSq.heavy.reps, 5);
  assert.equal(deloadSq.heavy.percent, 75);
  assert.equal(deloadSq.heavy.weightKg, 75);
  assert.equal(deloadSq.work.sets, 1);
  assert.equal(deloadSq.work.reps, 5);

  const deloadTrap = LaidDupPlan.day("pull1", 6, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(deloadTrap.isDeload, true);
  assert.equal(deloadTrap.heavy.reps, 3);
  assert.equal(deloadTrap.heavy.percent, 75);
  assert.equal(deloadTrap.work.sets, 1);
  assert.equal(deloadTrap.work.reps, 3);

  // Wave 3 (index 7 = Cycle 8, week A): Push 1 S = 1×3 @ 100% TM + 3×4 @ 90% TM
  const p1w8 = LaidDupPlan.day("push1", 7, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.equal(p1w8.position.wave, 3);
  assert.equal(p1w8.heavy.reps, 3);
  assert.equal(p1w8.heavy.percent, 100);
  assert.equal(p1w8.work.reps, 4);
  assert.equal(p1w8.work.percent, 90);
});

test("upgradeCycleToV2 upgrades an existing classic v1 cycle in place and TrainingProgram builds DUP v2 Push 2 wave aux", () => {
  const v1 = LaidDupPlan.routines({
    maxes: MAXES,
    extras: true,
    light: false,
    startMonday: START,
  });
  const upgraded = LaidDupPlan.upgradeCycleToV2(v1);
  assert.equal(upgraded.length, 6);
  assert.equal(upgraded[0].periodization!.cycleId, v1[0].periodization!.cycleId);
  assert.equal(upgraded[0].periodization!.startMonday, START);
  assert.equal(upgraded[0].periodization!.version, "v2");
  assert.deepEqual(upgraded[0].periodization!.deloadWeeks, [6]);

  const push2 = upgraded.find((r) => r.periodization!.day === "push2")!;
  const workout = new TrainingProgram(push2).start([], "UTC", "2026-11-10");
  const inclineDb = workout.exercises.find((e) => e.exerciseId === "incline-db")!;
  assert.equal(inclineDb.repMin, 12);
  assert.equal(inclineDb.repMax, 12);
});

function makeCompletedLiftWorkout(params: {
  id: string;
  date: string;
  programDate?: string;
  routine: Routine;
  exerciseId: string;
  sets: Array<{ weight: number; reps: number; rir: number | null }>;
  legacy?: boolean;
}): Workout {
  const entry = makeExerciseEntry(params.exerciseId);
  const planned = params.routine.periodization?.version === "v2" && !params.legacy
    ? new TrainingProgram(params.routine).start([], "UTC", params.date, params.programDate).exercises.find((e) => e.exerciseId === params.exerciseId)
    : undefined;
  return {
    id: params.id,
    name: params.routine.name,
    date: params.date,
    programDate: params.programDate,
    routineId: params.routine.id,
    createdAt: `${params.date}T10:00:00.000Z`,
    duration: 60,
    notes: "",
    exercises: [
      {
        ...entry,
        sets: params.sets.map((s, idx) => {
          const plan = planned?.sets[idx]?.laidV2?.plan;
          const t = plan?.target;
          const rest = t?.restSeconds ?? 120;
          const load = plan?.role === "top" && plan.tmKg ? t?.loadKg : s.weight;
          return {
          id: `${params.id}-s${idx}`,
          weight: s.weight,
          reps: s.reps,
          rir: s.rir,
          warmup: false,
          done: true,
          ...(plan && t ? { laidV2: { plan: { ...plan, target: { ...t, loadKg: load ?? 0 } },
            ...(s.rir !== null ? { rirSource: "explicit" as const } : {}),
            startedAt: Date.parse(params.date + "T10:00:00Z"), endedAt: Date.parse(params.date + "T10:01:00Z"),
            rest: { source: "measured" as const, ...(plan.role === "top" ? { warmupSeconds: rest } : { sameSeconds: rest }) },
          } } : {}),
        }; }),
      },
    ],
  };
}

test("DUP v2 never gets stuck on Week 1 / Wave 1 when workouts are skipped — even for legacy saved weekMode: 'rolling'", () => {
  const startMonday = "2026-11-30";
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 65, bench: 55, deadlift: 70, ohp: 40 },
    extras: true,
    light: true,
    startMonday,
  }).map((r) => ({
    ...r,
    // Воспроизводим сохранённый ранее цикл в D1 с legacy weekMode: "rolling"
    periodization: { ...r.periodization!, weekMode: "rolling" as const },
  }));

  // В первую неделю пользователь выполнил только 3 тренировки из 6 (остальные пропустил)
  const completed: Workout[] = [
    makeCompletedLiftWorkout({
      id: "w-legs1",
      date: "2026-11-30",
      routine: cycle[0],
      exerciseId: "squat",
      sets: [{ weight: 55, reps: 6, rir: 2 }],
    }),
    makeCompletedLiftWorkout({
      id: "w-push1",
      date: "2026-12-01",
      routine: cycle[1],
      exerciseId: "bench",
      sets: [{ weight: 52.5, reps: 3, rir: 2 }],
    }),
    makeCompletedLiftWorkout({
      id: "w-pull1",
      date: "2026-12-02",
      routine: cycle[2],
      exerciseId: "trap-bar-deadlift",
      sets: [{ weight: 65, reps: 3, rir: 2 }],
    }),
  ];

  const week2Today = "2026-12-07";
  const state = LaidDupPlan.cycleState(cycle, completed, week2Today);
  assert.equal(state.rawWeek, 1); // Неделя 2 из 10
  assert.equal(state.position.wave, 1);
  assert.equal(state.position.inWave, 1);
  assert.equal(state.statusWeek, 1);

  const label = LaidDupPlan.weekLabel(state.position, {
    isDeload: state.isCurrentDeload,
    totalWeeks: state.totalWeeks,
    version: "v2",
  });
  assert.match(label, /Неделя 2 из 10/);
  assert.match(label, /круг 2\/3/);

  // Фокус недели 2 отличается от фокуса недели 1 (не статичная строка)
  const w1Guide = LaidDupPlan.weekGuide(LaidDupPlan.weekPosition(cycle[0].periodization!, 0), {
    light: true,
    deload: false,
    totalWeeks: 10,
    version: "v2",
  });
  assert.notEqual(state.weekGuide.focusTitle, w1Guide.focusTitle);

  // Через 3 недели даже с пропусками наступает Волна 2 (неделя 4 из 10)
  const wave2State = LaidDupPlan.cycleState(cycle, completed, "2026-12-21");
  assert.equal(wave2State.rawWeek, 3);
  assert.equal(wave2State.position.wave, 2);
});

test("DUP v2 projects future weeks into January (Wave 2, Week 7 deload, Wave 3) without adding reps at 55 kg TM", () => {
  const startMonday = "2026-11-30";
  const today = "2026-12-07";
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 65, bench: 55, deadlift: 70, ohp: 40 },
    extras: true,
    light: true,
    startMonday,
  }).map((r) => ({
    ...r,
    periodization: { ...r.periodization!, weekMode: "rolling" as const },
  }));
  const push1 = cycle.find((r) => r.periodization!.day === "push1")!;
  const pull1 = cycle.find((r) => r.periodization!.day === "pull1")!;

  // На 55 кг ТМ в S-неделе Wave 1 (95%/85%) -> 52.5 × 3 и 47.5 × 5;
  // в Wave 2 (97.5%/87.5%) округление даёт те же веса и сохраняет программные повторы.
  const benchW1 = LaidDupPlan.planFor(push1, "2026-12-01", { workouts: [], cycle, today })!;
  const benchW4 = LaidDupPlan.planFor(push1, "2026-12-22", { workouts: [], cycle, today })!;
  assert.equal(benchW1.heavy.weightKg, 52.5);
  assert.equal(benchW1.work.weightKg, 47.5);
  assert.equal(benchW4.position.wave, 2);
  assert.equal(benchW4.heavy.weightKg, 52.5);
  assert.equal(benchW4.heavy.reps, benchW1.heavy.reps);
  assert.equal(benchW4.heavy.repBump, undefined);
  assert.equal(benchW4.work.reps, benchW1.work.reps);
  assert.doesNotMatch(LaidDupPlan.describe(benchW4), /добавлено \+1 повторение/);

  // Будущие даты января: разгрузка 7-й недели (11 янв) и Волна 3 (25 янв, +прогресс весов)
  const janDeload = LaidDupPlan.planFor(pull1, "2027-01-13", { workouts: [], cycle, today })!;
  assert.equal(janDeload.isDeload, true);
  assert.equal(janDeload.heavy.percent, 75);

  const janWave3 = LaidDupPlan.planFor(pull1, "2027-01-27", { workouts: [], cycle, today })!;
  assert.equal(janWave3.position.wave, 3);
  assert.equal(Boolean(janWave3.isDeload), false);
  assert.ok(janWave3.heavy.weightKg > benchW1.heavy.weightKg);

  const futureWorkout = new TrainingProgram(push1).start([], "UTC", today, "2027-01-19", { cycle });
  const futureBench = futureWorkout.exercises.find((e) => e.exerciseId === "bench")!;
  assert.match(futureWorkout.notes, /волна 3/i);
  assert.equal(futureBench.sets[0].weight, 55); // 100% от 55 кг ТМ в Волне 3 vs 52.5 кг в Волне 1
});

test("DUP v2 TM auto-adaptation covers OHP, 0.5 kg fractional precision, rejects >12% heavy overrides, and never loops", () => {
  const startMonday = "2026-11-30";
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 80, bench: 60, deadlift: 90, ohp: 40 },
    extras: true,
    light: true,
    startMonday,
  });
  const push2 = cycle.find((r) => r.periodization!.day === "push2")!;
  const pull1 = cycle.find((r) => r.periodization!.day === "pull1")!;

  // 2 лёгких подряд жима стоя (OHP) с +2 повторения при RIR 3 (pDelta >= 1.5, цель волны 1: RIR 2.5) -> адаптация TM для OHP
  const ohpW1 = LaidDupPlan.day("push2", 0, push2.periodization!.maxes, { version: "v2", deloadWeeks: [6] });
  const ohpW2 = LaidDupPlan.day("push2", 1, push2.periodization!.maxes, { version: "v2", deloadWeeks: [6] });
  const ohpHistory: Workout[] = [
    makeCompletedLiftWorkout({
      id: "ohp-1",
      date: "2026-12-04",
      programDate: "2026-12-04",
      routine: push2,
      exerciseId: ohpW1.liftExerciseId,
      sets: [{ weight: ohpW1.heavy.weightKg, reps: ohpW1.heavy.reps + 2, rir: 3 }],
    }),
    makeCompletedLiftWorkout({
      id: "ohp-2",
      date: "2026-12-11",
      programDate: "2026-12-11",
      routine: push2,
      exerciseId: ohpW2.liftExerciseId,
      sets: [{ weight: ohpW2.heavy.weightKg, reps: ohpW2.heavy.reps + 2, rir: 3 }],
    }),
  ];
  const ohpAuto = LaidDupPlan.autoMaxes(push2.periodization!, ohpHistory, "2026-12-12");
  assert.ok(ohpAuto);
  assert.equal(ohpAuto.maxes.ohp, 40.5); // сохраняется дробный шаг 0,5 кг (+1,25% от 40 кг)
  // После применения на следующую неделю повторный вызов в ту же неделю не зацикливается
  const updatedOhpP = LaidDupPlan.applyAutoMaxes(push2.periodization!, ohpAuto);
  assert.equal(LaidDupPlan.autoMaxes(updatedOhpP, ohpHistory, "2026-12-12"), null);

  // Пользователь сознательно поднял в тяге > +12% выше плана с RIR 2 -> TM подтягивается вверх (до +10%)
  const heavyOverrideHistory: Workout[] = [
    makeCompletedLiftWorkout({
      id: "pull-over",
      date: "2026-12-02",
      programDate: "2026-12-02",
      routine: pull1,
      exerciseId: "trap-bar-deadlift",
      sets: [{ weight: 105, reps: 3, rir: 2 }],
    }),
  ];
  const pullSuggestions = LaidDupPlan.tmAutoregSuggestions(pull1.periodization!, heavyOverrideHistory, "2026-12-03");
  assert.deepEqual(pullSuggestions, []);
});

test("DUP v2 applies soft detraining on TrainingProgram.start when cycle pause >= 7 days, but not on future previews", () => {
  const startMonday = "2026-11-16";
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 100, bench: 80, deadlift: 120, ohp: 50 },
    extras: true,
    light: true,
    startMonday,
  });
  const legs1 = cycle.find((r) => r.periodization!.day === "legs1")!;
  const staleHistory: Workout[] = [
    makeCompletedLiftWorkout({
      id: "stale-legs",
      date: "2026-11-23",
      routine: legs1,
      exerciseId: "squat",
      sets: [{ weight: 85, reps: 6, rir: 2 }],
    }),
  ];

  // Сегодня 2026-12-07 — прошло 14 дней без тренировок цикла: вес снижен (85%) и задан RIR >= 3
  assert.equal(LaidDupPlan.cycleGapDays(cycle, staleHistory, "2026-12-07"), 14);
  const resumeToday = new TrainingProgram(legs1).start(staleHistory, "UTC", "2026-12-07", "2026-12-07", { cycle });
  const resumeSquat = resumeToday.exercises.find((e) => e.exerciseId === "squat")!;
  const freshPlanSquat = LaidDupPlan.planFor(legs1, "2026-12-07", { workouts: [], cycle, today: "2026-12-07" })!;
  assert.ok(resumeSquat.sets[0].weight < freshPlanSquat.heavy.weightKg);
  assert.equal(resumeSquat.sets[0].rir, null);
  assert.ok((LaidV2Log.target(resumeSquat.sets[0])?.rir ?? 0) >= 3);
  assert.match(resumeToday.notes, /14 дн\. без тренировок/);

  // Будущий просмотр января не получает ложный штраф сегодняшней паузы
  const janPreview = new TrainingProgram(legs1).start(staleHistory, "UTC", "2026-12-07", "2027-01-25", { cycle });
  const janSquat = janPreview.exercises.find((e) => e.exerciseId === "squat")!;
  const janPlan = LaidDupPlan.planFor(legs1, "2027-01-25", { workouts: staleHistory, cycle, today: "2026-12-07" })!;
  assert.equal(janSquat.sets[0].weight, janPlan.heavy.weightKg);
});

test("LaidDupCard, LaidDupSchedule, and LaidRoutineLine render DUP v2 calendar wave, pause guidance, and future schedule weights", () => {
  const startMonday = "2026-11-30";
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 65, bench: 55, deadlift: 70, ohp: 40 },
    extras: true,
    light: true,
    startMonday,
  });

  // На неделе 2 ("2026-12-07") без единой тренировки DUP v2 всё равно показывает Неделю 2 и круг 2/3, без «плавающая»
  const cardHtml = renderToStaticMarkup(
    createElement(LaidDupCard, {
      cycle,
      workouts: [],
      today: "2026-12-07",
      busy: false,
      onSchedule: () => {},
      onEditDays: () => {},
      onUpdate: () => {},
      onRecalc: () => {},
      onStartDay: () => {},
      onEditDay: () => {},
    }),
  );
  assert.match(cardHtml, /Неделя 2 из 10/);
  assert.match(cardHtml, /круг 2\/3/);
  assert.doesNotMatch(cardHtml, /плавающая/);

  // Расписание на 10 недель показывает разгрузку v2 (75 % ТМ) и компактную прогрессию вплоть до Волны 3
  const schedHtml = renderToStaticMarkup(
    createElement(LaidDupSchedule, {
      cycle,
      workouts: [],
      today: "2026-12-07",
      busy: false,
      onUpdate: () => {},
      onRecalc: () => {},
      onClose: () => {},
    }),
  );
  assert.match(schedHtml, /75 % ТМ/);
  assert.match(schedHtml, /55 кг/);

  // compactLine для январской недели (используется плитками ProgramWeek) показывает будущие веса Волны 3
  const futurePush1W8 = LaidDupPlan.planFor(cycle[1], "2027-01-19", {
    workouts: [],
    cycle,
    today: "2026-12-07",
  })!;
  assert.equal(futurePush1W8.position.wave, 3);
  assert.match(LaidDupPlan.compactLine(futurePush1W8), /55 кг/);

  const futurePush1W9 = LaidDupPlan.planFor(cycle[1], "2027-01-26", {
    workouts: [],
    cycle,
    today: "2026-12-07",
  })!;
  assert.equal(futurePush1W9.position.wave, 3);
  assert.match(LaidDupPlan.compactLine(futurePush1W9), /1×4 52,5 кг · 3×6 47,5 кг/);

  const lineHtml = renderToStaticMarkup(
    createElement(LaidRoutineLine, {
      routine: cycle[1],
      workouts: [],
      today: "2026-12-07",
    }),
  );
  assert.match(lineHtml, /Неделя 2 из 10/);
  assert.match(lineHtml, /круг 2\/3/);
});

function withStorage(run: () => void) {
  const orig = (globalThis as { localStorage?: unknown }).localStorage;
  const map = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
  try {
    run();
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = orig;
  }
}

test("evaluateTmUpdate treats null RIR as neutral deltaRir = 0 across Wave 1 without false penalty", () => {
  const holdDecision = ProgressionEngine.evaluateTmUpdate({
    currentTM: 80,
    targetReps: 5,
    targetRIR: 2.5,
    actualReps: 5,
    actualRIR: null,
    positiveStreak: 0,
    negativeStreak: 0,
  });
  assert.equal(holdDecision.pDelta, 0);
  assert.equal(holdDecision.status, "hold");
  assert.equal(holdDecision.stateUpdated.negativeStreak, 0);
});

test("DUP v2 quantization invariants fix M regression (55 kg), avoid failure on 65 kg Wave 3 H, and honor microplates", () => {
  // M stimulus at 55 kg TM: Wave 1 47.5x5 -> Wave 2 50x5 -> Wave 3 52.5x4 (no regression)
  const smallMax = { squat: 65, bench: 55, deadlift: 70, ohp: 40 };
  const mW1 = LaidDupPlan.day("legs2", 0, smallMax, { version: "v2", deloadWeeks: [6] });
  const mW2 = LaidDupPlan.day("legs2", 3, smallMax, { version: "v2", deloadWeeks: [6] });
  const mW3 = LaidDupPlan.day("legs2", 7, smallMax, { version: "v2", deloadWeeks: [6] });
  assert.equal(mW1.heavy.weightKg <= mW2.heavy.weightKg, true);
  assert.equal(mW2.heavy.weightKg <= mW3.heavy.weightKg, true);
  assert.ok(mW2.heavy.weightKg >= 57.5);

  const benchM1 = LaidDupPlan.day("push1", 1, smallMax, { version: "v2", deloadWeeks: [6] });
  const benchM2 = LaidDupPlan.day("push1", 4, smallMax, { version: "v2", deloadWeeks: [6] });
  const benchM3 = LaidDupPlan.day("push1", 8, smallMax, { version: "v2", deloadWeeks: [6] });
  assert.equal(benchM1.heavy.weightKg, 47.5);
  assert.equal(benchM1.heavy.reps, 5);
  assert.equal(benchM2.heavy.weightKg, 50);
  assert.equal(benchM2.heavy.reps, 5);
  assert.equal(benchM3.heavy.weightKg, 52.5);
  assert.equal(benchM3.heavy.reps, 4);

  // H stimulus at 65 kg TM in Wave 3: 57.5x6 stays safe via step-up 60x5 (not failure 57.5x7)
  const sqH1 = LaidDupPlan.day("legs1", 0, smallMax, { version: "v2", deloadWeeks: [6] });
  const sqH2 = LaidDupPlan.day("legs1", 3, smallMax, { version: "v2", deloadWeeks: [6] });
  const sqH3 = LaidDupPlan.day("legs1", 7, smallMax, { version: "v2", deloadWeeks: [6] });
  assert.equal(sqH1.heavy.weightKg, 55);
  assert.equal(sqH2.heavy.weightKg, 57.5);
  assert.equal(sqH3.heavy.weightKg, 57.5);
  assert.equal(sqH3.heavy.reps, 6);
  assert.equal(sqH3.heavy.repBump, undefined);

  // Pull 1 trap bar Wave 3 progresses work sets beyond Wave 2 instead of repeating flat %
  const pullW2 = LaidDupPlan.day("pull1", 3, MAXES, { version: "v2", deloadWeeks: [6] });
  const pullW3 = LaidDupPlan.day("pull1", 7, MAXES, { version: "v2", deloadWeeks: [6] });
  assert.ok(pullW3.work.percent > pullW2.work.percent);

  // Coarse inventory (minPlateKg = 2.5 -> 5 kg barbell steps) applies 5 kg increments when accountId is provided
  withStorage(() => {
    GymInventoryStore.save({ barWeightKg: 20, minPlateKg: 2.5 }, "coarse-acc");
    const benchCoarse = LaidDupPlan.day("push1", 3, smallMax, { version: "v2", deloadWeeks: [6], accountId: "coarse-acc" });
    assert.equal(benchCoarse.heavy.weightKg, 55); // 55 * 0.975 = 53.625 -> 55 kg on 5 kg steps
  });
});

test("DUP v2 caps confirmed upward TM bumps in deficit, independent of limb length, and rejects typo >65% outliers", () => {
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 100, bench: 80, deadlift: 120, ohp: 60 },
    extras: true,
    light: true,
    startMonday: "2026-11-30",
  });
  const push1 = cycle.find((r) => r.periodization!.day === "push1")!;
  const p1W1 = LaidDupPlan.day("push1", 0, push1.periodization!.maxes, { version: "v2", deloadWeeks: [6] });
  const p1W2 = LaidDupPlan.day("push1", 1, push1.periodization!.maxes, { version: "v2", deloadWeeks: [6] });
  const easyBench = [
    makeCompletedLiftWorkout({
      id: "b-def-1",
      date: "2026-12-01",
      programDate: "2026-12-01",
      routine: push1,
      exerciseId: "bench",
      sets: [{ weight: p1W1.heavy.weightKg, reps: p1W1.heavy.reps + 3, rir: 3 }],
    }),
    makeCompletedLiftWorkout({
      id: "b-def-2",
      date: "2026-12-08",
      programDate: "2026-12-08",
      routine: push1,
      exerciseId: "bench",
      sets: [{ weight: p1W2.heavy.weightKg, reps: p1W2.heavy.reps + 3, rir: 3 }],
    }),
  ];
  const suggest = (deficit: boolean, longLevers: boolean) =>
    LaidDupPlan.tmAutoregSuggestions(push1.periodization!, easyBench, "2026-12-09", {
      energyStatus: deficit ? "deficit" : "optimal_surplus", longLevers,
    });
  assert.deepEqual(suggest(true, false).map(s => s.toMax), [81]);
  assert.deepEqual(suggest(false, false).map(s => s.toMax), [82]);
  assert.deepEqual(suggest(true, true), suggest(true, false));
  assert.deepEqual(suggest(false, true), suggest(false, false));

  // Obvious typo weight (> +65% above planned heavy weight) must not corrupt TM
  const typoLog = [
    makeCompletedLiftWorkout({
      id: "b-typo",
      date: "2026-12-01",
      programDate: "2026-12-01",
      routine: push1,
      exerciseId: "bench",
      sets: [{ weight: p1W1.heavy.weightKg * 2.5, reps: 3, rir: 2 }],
    }),
  ];
  assert.equal(LaidDupPlan.tmAutoregSuggestions(push1.periodization!, typoLog, "2026-12-02").length, 0);
});

test("DUP v2 multi-session comeback ramp persists across rampSessions, syncs preview, respects manualDeload, and rewinds start", () => {
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 100, bench: 80, deadlift: 120, ohp: 50 },
    extras: true,
    light: true,
    startMonday: "2026-11-16",
  });
  const legs1 = cycle.find((r) => r.periodization!.day === "legs1")!;
  const stale = [
    makeCompletedLiftWorkout({
      id: "pause-1",
      date: "2026-11-21",
      routine: legs1,
      exerciseId: "squat",
      sets: [{ weight: 85, reps: 6, rir: 2 }],
    }),
  ];

  // 16 days break -> rampSessions = 2; day 1 back (2026-12-07) gets 0.85 multiplier on BOTH start() and dayExercisesPreview()
  const stateDay1 = LaidDupPlan.cycleReturnState(cycle, stale, "2026-12-07");
  assert.equal(stateDay1.plan.active, true);
  assert.equal(stateDay1.plan.weightMultiplier, 0.85);
  assert.equal(stateDay1.sessionIndex, 1);
  assert.ok(stateDay1.rewind !== null);
  assert.equal(stateDay1.rewind!.toRawWeek, 1);

  const previewDay1 = LaidDupPlan.dayExercisesPreview(legs1, 3, stale, "2026-12-07", { cycle });
  const startedDay1 = new TrainingProgram(legs1).start(stale, "UTC", "2026-12-07", "2026-12-07", { cycle });
  const squatStarted1 = startedDay1.exercises.find((e) => e.exerciseId === "squat")!;
  assert.equal(previewDay1[0].weightSource, "deload");
  assert.match(previewDay1[0].weightLabel, new RegExp(String(squatStarted1.sets[0].weight).replace(".", ",")));

  // Log session 1 on 2026-12-07 -> next day (2026-12-08) must STILL be in ramp step 2/2 (0.925 multiplier) instead of snapping to 100%
  const withSession1 = [
    ...stale,
    makeCompletedLiftWorkout({
      id: "comeback-1",
      date: "2026-12-07",
      routine: legs1,
      exerciseId: "squat",
      sets: [{ weight: squatStarted1.sets[0].weight, reps: 6, rir: 3 }],
    }),
  ];
  const stateDay2 = LaidDupPlan.cycleReturnState(cycle, withSession1, "2026-12-08");
  assert.equal(stateDay2.plan.active, true);
  assert.equal(stateDay2.plan.weightMultiplier, 0.925);
  assert.equal(stateDay2.sessionIndex, 2);

  // Manual deload suppresses comeback weight reduction
  const suppressed = LaidDupPlan.cycleReturnState(cycle, stale, "2026-12-07", { manualDeload: true });
  assert.equal(suppressed.plan.active, false);

  // Rewind startMonday shifts schedule cleanly without losing routines
  const rewound = LaidDupPlan.rewindCycleStart(cycle, stateDay1.rewind!.newStartMonday);
  assert.equal(rewound[0].periodization!.startMonday, stateDay1.rewind!.newStartMonday);
  assert.equal(LaidDupPlan.cycleState(rewound, stale, "2026-12-07").rawWeek, 1);
});

test("DUP v2 rescales wave aux incline-db weights via e1RM across 12->6->8 and applies DDP on Pull 2 / accessories", () => {
  const cycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 100, bench: 80, deadlift: 120, ohp: 60 },
    extras: true,
    light: true,
    startMonday: "2026-11-30",
  });
  const push2 = cycle.find((r) => r.periodization!.day === "push2")!;
  const pull2 = cycle.find((r) => r.periodization!.day === "pull2")!;

  // Week 1 Push 2 incline-db: 3x12 @ 20 kg RIR 2; Week 2 shifts to S (6 reps) -> weight must scale UP via e1RM (~24 kg)
  const week1Push2 = makeCompletedLiftWorkout({
    id: "p2-incline-w1",
    date: "2026-12-05",
    programDate: "2026-12-05",
    routine: push2,
    exerciseId: "incline-db",
    sets: [
      { weight: 20, reps: 12, rir: 2 },
      { weight: 20, reps: 12, rir: 2 },
      { weight: 20, reps: 12, rir: 2 },
    ],
  });
  const between = makeCompletedLiftWorkout({ id: "between", date: "2026-12-08", routine: cycle[0], exerciseId: "squat", sets: [{ weight: 85, reps: 6, rir: 2 }] });
  const startedPush2W2 = new TrainingProgram(push2).start([week1Push2, between], "UTC", "2026-12-12", "2026-12-12", { cycle });
  const inclineW2 = startedPush2W2.exercises.find((e) => e.exerciseId === "incline-db")!;
  assert.equal(inclineW2.repMin, 6);
  assert.ok(inclineW2.sets[0].weight > 20, `expected >20 kg for 6 reps, got ${inclineW2.sets[0].weight}`);

  const previewPush2W2 = LaidDupPlan.dayExercisesPreview(push2, 1, [week1Push2, between], "2026-12-12", { cycle });
  const inclinePreview = previewPush2W2.find((e) => e.exerciseId === "incline-db")!;
  assert.match(inclinePreview.weightLabel, new RegExp(String(inclineW2.sets[0].weight).replace(".", ",")));

  // Пользователь не делал 7-дневной паузы в цикле (была тренировка 2026-12-08), поэтому Pull 2 row-chest-supported
  // после закрытия верхней границы 10 повт. при RIR 2 повышает вес через DDP (>60 кг)
  const legs1 = cycle.find((r) => r.periodization!.day === "legs1")!;
  const midCycleSession = makeCompletedLiftWorkout({
    id: "mid-legs",
    date: "2026-12-08",
    programDate: "2026-12-08",
    routine: legs1,
    exerciseId: "squat",
    sets: [{ weight: 85, reps: 6, rir: 2 }],
  });
  const week1Pull2 = makeCompletedLiftWorkout({
    id: "pull2-row-w1",
    date: "2026-12-06",
    programDate: "2026-12-06",
    routine: pull2,
    exerciseId: "row-chest-supported",
    sets: [
      { weight: 60, reps: 10, rir: 2 },
      { weight: 60, reps: 10, rir: 2 },
      { weight: 60, reps: 10, rir: 2 },
      { weight: 60, reps: 10, rir: 2 },
    ],
  });
  const pull2History = [week1Pull2, midCycleSession];
  const startedPull2W2 = new TrainingProgram(pull2).start(pull2History, "UTC", "2026-12-13", "2026-12-13", { cycle });
  const rowW2 = startedPull2W2.exercises.find((e) => e.exerciseId === "row-chest-supported")!;
  assert.equal(rowW2.sets[0].reps, 6);
  assert.ok(rowW2.sets[0].weight >= 60 && rowW2.sets[0].weight <= 72);
  const previewPull2W2 = LaidDupPlan.dayExercisesPreview(pull2, 1, pull2History, "2026-12-13", { cycle });
  assert.match(previewPull2W2[0].weightLabel, new RegExp(String(rowW2.sets[0].weight)));
});

test("DUP v2 heals desynced cycle substitutions, graduates single-session once-a-week ohp-bar/deadlift-bar calibrations, and preserves later maxesFromWeek stages", () => {
  const startMonday = "2026-11-30";
  const baseCycle = LaidDupPlan.routines({
    version: "v2",
    maxes: { squat: 100, bench: 55, deadlift: 100, ohp: 100 },
    extras: true,
    light: true,
    startMonday,
    calibrationLifts: ["squat", "deadlift", "ohp"],
  });

  // Reproduce exact prod D1 split-brain state:
  // - only pull1 has substitutions {"trap-bar-deadlift": "deadlift-bar"} while push1 (cycle[0]) has none
  // - bench already scheduled to drop 55 -> 53.5 at maxesFromWeek = 2
  // - legacy weekMode: "rolling" still lingering on routines
  const desynced = baseCycle.map((r) => {
    const p = r.periodization!;
    const staged = LaidDupPlan.withMaxes(p, { squat: 100, bench: 53.5, deadlift: 100, ohp: 100 }, 2);
    return {
      ...r,
      ...(p.day === "pull1"
        ? {
            exercises: r.exercises.map((e, i) => (i === 0 ? makeExerciseEntry("deadlift-bar") : e)),
          }
        : {}),
      periodization: {
        ...staged,
        weekMode: "rolling" as const,
        ...(p.day === "pull1" ? { substitutions: { "trap-bar-deadlift": "deadlift-bar" } } : {}),
      },
    };
  });
  // Sort like LaidDupPlan.cycles when push1 is Mon (0) and pull1 is Tue (1)
  const reordered = desynced.map((r) => {
    const map: Record<string, number> = { push1: 0, pull1: 1, legs1: 2, push2: 3, pull2: 4, legs2: 6 };
    return { ...r, days: [map[r.periodization!.day]] };
  });
  const ordered = LaidDupPlan.cycles(reordered)[0];
  assert.equal(ordered[0].periodization!.day, "push1");
  assert.equal(ordered[0].periodization!.substitutions, undefined);

  const canonical = LaidDupPlan.cyclePeriodization(ordered)!;
  assert.deepEqual(canonical.substitutions, { "trap-bar-deadlift": "deadlift-bar" });
  assert.equal(canonical.weekMode, undefined);

  // One full Push 2 session (4 working sets of ohp-bar @ RIR 2) + one Pull 1 session (deadlift-bar @ RIR 2)
  const ohpSession = makeCompletedLiftWorkout({
    id: "ohp-cal-1",
    date: "2026-12-03",
    programDate: "2026-12-03",
    routine: ordered.find((r) => r.periodization!.day === "push2")!,
    exerciseId: "ohp-bar",
    sets: [
      { weight: 20, reps: 8, rir: 2 },
      { weight: 20, reps: 6, rir: 2 },
      { weight: 20, reps: 8, rir: 2 },
      { weight: 20, reps: 8, rir: 2 },
    ],
  });
  const dlSession = makeCompletedLiftWorkout({
    id: "dl-cal-1",
    date: "2026-12-08",
    programDate: "2026-12-08",
    routine: ordered.find((r) => r.periodization!.day === "pull1")!,
    exerciseId: "deadlift-bar",
    sets: [
      { weight: 40, reps: 5, rir: 2 },
      { weight: 40, reps: 6, rir: 2 },
      { weight: 40, reps: 6, rir: 2 },
    ],
  });

  const ready = LaidDupPlan.calibrationReady(canonical, [ohpSession, dlSession], "2026-12-09");
  assert.deepEqual(
    ready.map((g) => [g.lift, g.exerciseId, g.estimated1Rm, g.suggestedTm]),
    [
      ["deadlift", "deadlift-bar", 50.7, 45.5],
      ["ohp", "ohp-bar", 26.7, 24],
    ],
  );

  // Graduating at Week 2 (fromWeek = 1) keeps Week 3 bench drop (53.5 at fromWeek = 2) intact and propagates substitutions
  const graduated = LaidDupPlan.graduateCalibration(ordered, ready, 1);
  assert.equal(graduated.length, 6);
  for (const r of graduated) {
    assert.equal(PeriodizationRules.check(r.periodization).ok, true);
    assert.deepEqual(r.periodization!.substitutions, { "trap-bar-deadlift": "deadlift-bar" });
    assert.deepEqual(r.periodization!.calibrationLifts, ["squat"]);
    assert.equal(r.periodization!.weekMode, undefined);
    // Week 2 (index 1): ohp = 24, deadlift = 45.5, bench STILL 55!
    assert.deepEqual(LaidDupPlan.maxesFor(r.periodization!, 1), {
      squat: 100,
      bench: 55,
      deadlift: 45.5,
      ohp: 24,
    });
    // Week 3 (index 2): ohp = 24, deadlift = 45.5, bench drops to 53.5!
    assert.deepEqual(LaidDupPlan.maxesFor(r.periodization!, 2), {
      squat: 100,
      bench: 53.5,
      deadlift: 45.5,
      ohp: 24,
    });
  }

  // Modal renders 10-week badge, defaults to TM 90% in update mode, and surfaces history estimate while calibrating
  const modalUpdateHtml = renderToStaticMarkup(
    createElement(LaidDupModal, {
      mode: "update",
      routines: ordered,
      cycle: ordered,
      workouts: [ohpSession, dlSession],
      today: "2026-12-09",
      onSave: async (r) => r,
      onClose: () => {},
      onDone: () => {},
    }),
  );
  assert.match(modalUpdateHtml, /10 недель \(с разгрузкой\)/);
  assert.match(modalUpdateHtml, /Ввожу готовый ТМ/);
  assert.match(modalUpdateHtml, /Калибровка по RIR/);

  // Create modal auto-fills 90% TM directly into values when matching exercise history exists
  const trapSession = makeCompletedLiftWorkout({
    id: "trap-cal-1",
    date: "2026-12-08",
    routine: ordered.find((r) => r.periodization!.day === "pull1")!,
    exerciseId: "trap-bar-deadlift",
    sets: [{ weight: 100, reps: 6, rir: 2 }], // Epley 100*(1+6/30)=120 -> TM 90% = 108 kg
  });
  const modalCreateHtml = renderToStaticMarkup(
    createElement(LaidDupModal, {
      mode: "create",
      initialVersion: "v2",
      routines: [],
      workouts: [ohpSession, trapSession],
      today: "2026-12-09",
      onSave: async (r) => r,
      onClose: () => {},
      onDone: () => {},
    }),
  );
  assert.doesNotMatch(modalCreateHtml, /value="23"|value="108"/); // A lone session is not an anchor for a different cycle.

  // Substitutions modal on v2 shows TM 90% calibration shortcuts while calibrating and TM (90% 1PM) label once graduated
  const subsHtml = renderToStaticMarkup(
    createElement(LaidSubstitutionsModal, {
      cycle: ordered,
      workouts: [ohpSession, dlSession],
      today: "2026-12-09",
      onSave: async () => {},
      onClose: () => {},
    }),
  );
  assert.match(subsHtml, /Калибровка по RIR/);

  const graduatedSubsHtml = renderToStaticMarkup(
    createElement(LaidSubstitutionsModal, {
      cycle: graduated,
      workouts: [ohpSession, dlSession],
      today: "2026-12-09",
      onSave: async () => {},
      onClose: () => {},
    }),
  );
  assert.match(graduatedSubsHtml, /ТМ \(90 % 1ПМ\) для Становая тяга со штангой/);
});

test("DUP v2 dayLiftExerciseId, upgradeCycleToV2 sub preservation, buildWeekGuide totalWeeks, and cross-cycle squat calibration", () => {
  assert.equal(LaidDupPlan.dayLiftExerciseId("pull2", undefined, "v2"), "row-chest-supported");
  assert.equal(LaidDupPlan.dayLiftExerciseId("legs2", undefined, "v3"), "rdl");

  const v1WithSub = LaidDupPlan.routines({
    maxes: MAXES,
    extras: true,
    light: false,
    startMonday: "2026-11-30",
    substitutions: { squat: "legpress" },
    calibrationLifts: ["squat"],
  });
  const upgraded = LaidDupPlan.upgradeCycleToV2(v1WithSub);
  assert.deepEqual(upgraded[0].periodization!.substitutions, { squat: "legpress" });

  // Prior session within 182 days + 1 cycle session graduates cross-cycle 2-session squat calibration
  const preCycleSquat = makeCompletedLiftWorkout({
    id: "sq-pre",
    date: "2026-11-25",
    routine: v1WithSub[0],
    exerciseId: "legpress",
    sets: [{ weight: 150, reps: 8, rir: 2 }],
  });
  const inCycleSquat = makeCompletedLiftWorkout({
    id: "sq-in",
    date: "2026-12-01",
    routine: v1WithSub[0],
    exerciseId: "legpress",
    sets: [{ weight: 160, reps: 8, rir: 2 }],
  });
  const sqReady = LaidDupPlan.calibrationReady(v1WithSub[0].periodization!, [preCycleSquat, inCycleSquat], "2026-12-03");
  assert.equal(sqReady.length, 1);
  assert.equal(sqReady[0].lift, "squat");
  assert.equal(sqReady[0].sessions, 2);

  // buildWeekGuide without explicit totalWeeks defaults to 10 on v2 and has consistent Wave 2 percentages
  const w5Guide = buildWeekGuide(LaidDupPlan.weekPosition({ version: "v2", deloadWeeks: [6] }, 4), { version: "v2" });
  assert.equal(w5Guide.totalWeeks, 10);
  assert.match(w5Guide.summary, /1×5 @ 90 %/);
});
