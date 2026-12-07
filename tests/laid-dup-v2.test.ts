import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LaidDupPlan } from "../src/domain/LaidDupPlan";
import { PeriodizationRules } from "../src/domain/PeriodizationRules";
import { TrainingProgram } from "../src/domain/TrainingProgram";
import { LAID_V2_STIMULUS } from "../src/domain/laidDupData";
import { LaidDupCard } from "../src/components/LaidDupCard";
import { LaidDupSchedule } from "../src/components/LaidDupScheduleModal";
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
    assert.equal(r.periodization!.autoEscalate, true);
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
}): Workout {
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
        exerciseId: params.exerciseId,
        displayNameSnapshot: params.exerciseId,
        catalogRevision: 1,
        recordingSpecRevision: 1,
        muscleMappingRevision: 1,
        muscleModelRevision: 1,
        sets: params.sets.map((s, idx) => ({
          id: `${params.id}-s${idx}`,
          weight: s.weight,
          reps: s.reps,
          rir: s.rir,
          warmup: false,
          done: true,
        })),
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

test("DUP v2 projects future weeks into January (Wave 2, Week 7 deload, Wave 3) and applies repBump at 55 kg TM", () => {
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
  // в Wave 2 (97.5%/87.5%) округление до 2.5 кг даёт те же 52.5 и 47.5, но repBump добавляет +1 повтор!
  const benchW1 = LaidDupPlan.planFor(push1, "2026-12-01", { workouts: [], cycle, today })!;
  const benchW4 = LaidDupPlan.planFor(push1, "2026-12-22", { workouts: [], cycle, today })!;
  assert.equal(benchW1.heavy.weightKg, 52.5);
  assert.equal(benchW1.work.weightKg, 47.5);
  assert.equal(benchW4.position.wave, 2);
  assert.equal(benchW4.heavy.weightKg, 52.5);
  assert.equal(benchW4.heavy.reps, benchW1.heavy.reps + 1);
  assert.equal(benchW4.heavy.repBump, true);
  assert.equal(benchW4.work.reps, benchW1.work.reps + 1);
  assert.match(LaidDupPlan.describe(benchW4), /добавлено \+1 повторение/);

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

test("DUP v2 TM auto-adaptation covers OHP, 0.5 kg fractional precision, >12% heavy overrides, and never loops", () => {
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
  const updatedOhpP = LaidDupPlan.withMaxes(push2.periodization!, ohpAuto.maxes, ohpAuto.fromWeek);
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
  assert.equal(pullSuggestions.length, 1);
  assert.equal(pullSuggestions[0].lift, "deadlift");
  assert.ok(pullSuggestions[0].toMax > 90 && pullSuggestions[0].toMax <= 99);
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
  assert.ok((resumeSquat.sets[0].rir ?? 0) >= 3);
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
