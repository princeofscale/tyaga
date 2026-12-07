import test from "node:test";
import assert from "node:assert/strict";
import { SmartCoach } from "../src/domain/SmartCoach";
import { DeloadEngine } from "../src/domain/DeloadEngine";
import { PersonalRecordsCalculator } from "../src/domain/PersonalRecords";
import { AnatomyPresenter } from "../src/domain/AnatomyPresenter";
import { DeviceAccountData } from "../src/lib/deviceAccountData";
import { addCalendarDays } from "../src/lib/calendar";
import {
  exerciseById,
  exerciseCatalog,
  makeExerciseEntry,
  makeWorkout,
  progressKey,
  volumeSummary,
} from "../src/lib/model";
import type { Exercise, Routine, Workout } from "../src/lib/types";

function makeSession(
  id: string,
  date: string,
  entries: Array<{
    exerciseId: string;
    sets: Array<{ weight: number; reps: number; rir: number | null; durationSeconds?: number; assistanceKg?: number }>;
  }>,
  opts?: { name?: string; routineId?: string },
): Workout {
  const w = makeWorkout(
    entries.map((e) => e.exerciseId),
    [],
    "UTC",
  );
  w.id = id;
  w.date = date;
  w.createdAt = `${date}T10:00:00.000Z`;
  w.updatedAt = `${date}T11:00:00.000Z`;
  if (opts?.name) w.name = opts.name;
  if (opts?.routineId) w.routineId = opts.routineId;
  w.exercises = w.exercises.map((ex, idx) => ({
    ...ex,
    sets: entries[idx].sets.map((s, si) => ({
      id: `${id}-${idx}-${si}`,
      weight: s.weight,
      reps: s.reps,
      rir: s.rir,
      ...(s.durationSeconds !== undefined ? { durationSeconds: s.durationSeconds } : {}),
      ...(s.assistanceKg !== undefined ? { assistanceKg: s.assistanceKg } : {}),
      warmup: false,
      done: true,
    })),
  }));
  return w;
}

function makeFatiguedDupHistory(today: string): Workout[] {
  const workouts: Workout[] = [];
  for (let offset = 31; offset >= 0; offset--) {
    const dayIndex = 31 - offset;
    const mod = dayIndex % 4;
    if (mod === 3) continue;
    const date = addCalendarDays(today, -offset);
    const inFatigue = offset <= 6;
    const weekBoost = Math.floor(dayIndex / 8) * 1.25;
    const loadMult = inFatigue ? 0.94 : 1.0;
    const rir = inFatigue ? 0 : 2;
    if (mod === 0) {
      workouts.push(
        makeSession(`reg-legs-${offset}`, date, [
          { exerciseId: "squat", sets: Array.from({ length: 4 }, () => ({ weight: Math.round((110 + weekBoost) * loadMult * 2) / 2, reps: 5, rir })) },
          { exerciseId: "legpress", sets: Array.from({ length: 6 }, () => ({ weight: 160, reps: 10, rir })) },
          { exerciseId: "leg-extension", sets: Array.from({ length: 5 }, () => ({ weight: 55, reps: 12, rir })) },
          { exerciseId: "calf-legpress", sets: Array.from({ length: 5 }, () => ({ weight: 120, reps: 15, rir })) },
        ]),
      );
    } else if (mod === 1) {
      workouts.push(
        makeSession(`reg-push-${offset}`, date, [
          { exerciseId: "bench", sets: Array.from({ length: 5 }, () => ({ weight: Math.round((85 + weekBoost) * loadMult * 2) / 2, reps: 5, rir })) },
          { exerciseId: "incline-db", sets: Array.from({ length: 5 }, () => ({ weight: 28, reps: 10, rir })) },
          { exerciseId: "lateral-cable-single", sets: Array.from({ length: 6 }, () => ({ weight: 10, reps: 15, rir })) },
          { exerciseId: "extension-v-pushdown", sets: Array.from({ length: 5 }, () => ({ weight: 30, reps: 12, rir })) },
        ]),
      );
    } else {
      workouts.push(
        makeSession(`reg-pull-${offset}`, date, [
          { exerciseId: "trap-bar-deadlift", sets: Array.from({ length: 2 }, () => ({ weight: Math.round((130 + weekBoost) * loadMult * 2) / 2, reps: 5, rir })) },
          { exerciseId: "row-chest-supported", sets: Array.from({ length: 4 }, () => ({ weight: 65, reps: 10, rir })) },
          { exerciseId: "lat-pulldown", sets: Array.from({ length: 5 }, () => ({ weight: 65, reps: 10, rir })) },
          { exerciseId: "rear-delt-fly", sets: Array.from({ length: 5 }, () => ({ weight: 10, reps: 15, rir })) },
          { exerciseId: "curl-bar", sets: Array.from({ length: 4 }, () => ({ weight: 25, reps: 12, rir })) },
        ]),
      );
    }
  }
  return workouts;
}

test("SmartCoach week-1 guard leaves ACWR null when prior 21 days have < 6 sets", () => {
  const today = "2026-11-22";
  const workouts = [
    makeSession("w1-a", "2026-11-18", [{ exerciseId: "bench", sets: Array.from({ length: 7 }, () => ({ weight: 80, reps: 8, rir: 2 })) }]),
    makeSession("w1-b", "2026-11-20", [{ exerciseId: "squat", sets: Array.from({ length: 7 }, () => ({ weight: 100, reps: 6, rir: 2 })) }]),
  ];
  const report = SmartCoach.analyze(workouts, [], today, "UTC", new Date(`${today}T12:00:00Z`));
  assert.equal(report.acwr, null);
  assert.notEqual(report.status, "overloaded");
});

test("SmartCoach aligns nextSession.recommendedRir with OVERLOAD_WARNING and detraining v2 states", () => {
  const today = "2026-11-26";
  const overloadHistory = makeFatiguedDupHistory(today);
  const overloadReport = SmartCoach.analyze(
    overloadHistory,
    [],
    today,
    "UTC",
    new Date(`${today}T12:00:00Z`),
    undefined,
    undefined,
    { isLongLimbed: true, energyStatus: "optimal_surplus" },
  );
  assert.equal(overloadReport.v2.state, "OVERLOAD_WARNING");
  const expectedFloor = overloadReport.v2.deload.protocolParams?.targetRIRFloor;
  assert.ok(expectedFloor !== undefined);
  assert.equal(overloadReport.nextSession.recommendedRir, `RIR ${expectedFloor}+`);

  const detrainingHistory = [
    makeSession("detrain-1", "2026-11-05", [
      { exerciseId: "bench", sets: Array.from({ length: 4 }, () => ({ weight: 85, reps: 8, rir: 2 })) },
    ]),
  ];
  const detrainReport = SmartCoach.analyze(
    detrainingHistory,
    [],
    today,
    "UTC",
    new Date(`${today}T12:00:00Z`),
  );
  assert.equal(detrainReport.v2.detraining.active, true);
  assert.equal(detrainReport.nextSession.recommendedRir, `RIR ${detrainReport.v2.detraining.rirFloor}+`);
});

test("SmartCoach suppresses coach-junk during active deload and excludes [Разгрузка] from liftTrends", () => {
  const today = "2026-11-22";
  const workouts = [
    makeSession("t-p1", "2026-10-15", [{ exerciseId: "bench", sets: [{ weight: 85, reps: 5, rir: 1 }] }]),
    makeSession("t-p2", "2026-10-25", [{ exerciseId: "bench", sets: [{ weight: 87.5, reps: 5, rir: 1 }] }]),
    makeSession("t-r1", "2026-11-12", [{ exerciseId: "bench", sets: [{ weight: 92.5, reps: 5, rir: 1 }] }]),
    makeSession("t-r2", "2026-11-18", [{ exerciseId: "bench", sets: [{ weight: 95, reps: 5, rir: 1 }] }]),
    makeSession(
      "t-deload",
      "2026-11-21",
      [{ exerciseId: "bench", sets: Array.from({ length: 4 }, () => ({ weight: 50, reps: 5, rir: 5 })) }],
      { name: "[Разгрузка] Жим" },
    ),
  ];
  const report = SmartCoach.analyze(
    workouts,
    [],
    today,
    "UTC",
    new Date(`${today}T12:00:00Z`),
    undefined,
    { mode: "volume", from: "2026-11-20", until: "2026-11-27", programs: ["Push"] },
  );
  assert.equal(report.v2.state, "DELOAD_ACTIVE");
  assert.equal(report.nextSession.recommendedRir, "RIR 3–4");
  assert.equal(report.insights.some((i) => i.id === "coach-junk"), false);
  const benchTrend = report.liftTrends.find((t) => t.exerciseId === "bench");
  assert.ok(benchTrend, "bench liftTrend should exist");
  assert.equal(benchTrend.key, progressKey(workouts[3].exercises[0]));
  assert.ok(benchTrend.recentE1rm > 100, `Expected non-deload e1RM > 100, got ${benchTrend.recentE1rm}`);
});

test("SmartCoach DDP weightIncreaseRecommendations checks top set recs[0] only", () => {
  const today = "2026-11-22";
  const ddpRoutine: Routine = {
    id: "r-ddp",
    name: "Жим DDP",
    notes: "",
    days: [1, 3, 5],
    exercises: [makeExerciseEntry("bench")],
    restSeconds: 120,
    progression: "double",
    repMin: 6,
    repMax: 8,
    incrementKg: 2.5,
    revision: 1,
  };

  const backoffOnly = [
    makeSession("ddp-backoff", "2026-11-20", [
      {
        exerciseId: "bench",
        sets: [
          { weight: 80, reps: 7, rir: 1 },
          { weight: 60, reps: 10, rir: 3 },
        ],
      },
    ]),
  ];
  const noUpgrade = SmartCoach.analyze(backoffOnly, [ddpRoutine], today, "UTC", new Date(`${today}T12:00:00Z`));
  assert.equal(noUpgrade.v2.weightIncreaseRecommendations.length, 0);

  const topSuccess = [
    makeSession("ddp-top", "2026-11-20", [
      {
        exerciseId: "bench",
        sets: [
          { weight: 80, reps: 8, rir: 2 },
          { weight: 75, reps: 6, rir: 2 },
        ],
      },
    ]),
  ];
  const upgrade = SmartCoach.analyze(topSuccess, [ddpRoutine], today, "UTC", new Date(`${today}T12:00:00Z`));
  assert.equal(upgrade.v2.weightIncreaseRecommendations.length, 1);
  assert.equal(upgrade.v2.weightIncreaseRecommendations[0].exerciseId, "bench");
  assert.ok(upgrade.v2.weightIncreaseRecommendations[0].toKg > 80);
});

test("SmartCoach ignores abandoned periodic deload routine (> 35d without workouts)", () => {
  const today = "2026-11-22";
  const periodicRoutine: Routine = {
    id: "r-abandoned-periodic",
    name: "Старый цикл",
    notes: "",
    days: [1, 3, 5],
    exercises: [makeExerciseEntry("bench")],
    cycle: { weeks: 4, deloadWeek: 3, setFactor: 0.6, weightFactor: 0.85, deloadRir: 4 },
    restSeconds: 120,
    progression: "repeat",
    repMin: 6,
    repMax: 8,
    incrementKg: 2.5,
    revision: 1,
  };
  const workouts = [
    // 2026-10-04 is 49d before 2026-11-22 (week delta = 7, 7 % 4 === 3 deloadWeek)
    makeSession("old-cyc", "2026-10-04", [{ exerciseId: "bench", sets: [{ weight: 80, reps: 8, rir: 2 }] }], {
      routineId: periodicRoutine.id,
    }),
    makeSession("recent-free", "2026-11-20", [{ exerciseId: "bench", sets: [{ weight: 85, reps: 8, rir: 2 }] }]),
  ];
  const report = SmartCoach.analyze(workouts, [periodicRoutine], today, "UTC", new Date(`${today}T12:00:00Z`));
  assert.equal(report.activeDeload, null);
  assert.notEqual(report.v2.state, "DELOAD_ACTIVE");
});

test("DeloadEngine.evaluateV2 excludes duration sets from heavy low-rep axial weighting", () => {
  const today = "2026-11-22";
  const baseBench = exerciseById("bench")!;
  const durationHold: Exercise = {
    ...baseBench,
    id: "custom:audit-reg-hold:1",
    name: "Удержание штанги",
    equipment: "gym",
    primary: ["back", "core"],
    secondary: ["biceps"],
    muscles: [],
    catalogRevision: 3,
    custom: { familyId: "audit-reg-hold", declaredZones: ["back"] },
    recording: {
      ...baseBench.recording,
      type: "duration",
      loadMode: "total_external",
      e1rmEligible: false,
    },
  };
  const normalRepsSameGear: Exercise = {
    ...durationHold,
    id: "custom:audit-reg-reps:1",
    name: "Повторная тяга",
    custom: { familyId: "audit-reg-reps", declaredZones: ["back"] },
    recording: {
      ...durationHold.recording,
      type: "reps",
    },
  };
  exerciseCatalog.register([durationHold, normalRepsSameGear]);

  const buildWorkouts = (ex: Exercise, reps: number, durationSeconds?: number): Workout[] =>
    [0, 2, 4].map((d, i) => {
      const w = makeWorkout([], [], "UTC");
      w.id = `dur-${ex.id}-${i}`;
      w.date = addCalendarDays(today, -d);
      w.exercises = [
        {
          exerciseId: ex.id,
          catalogRevision: 3,
          recordingSpecRevision: 3,
          muscleMappingRevision: 3,
          externalDefinition: ex,
          sets: Array.from({ length: 4 }, (_, si) => ({
            id: `s-${ex.id}-${i}-${si}`,
            weight: 40,
            reps,
            rir: 1,
            ...(durationSeconds !== undefined ? { durationSeconds } : {}),
            warmup: false,
            done: true,
          })),
        },
      ];
      return w;
    });

  const durEval = DeloadEngine.evaluateV2(buildWorkouts(durationHold, 1, 45), {
    today,
    now: new Date(`${today}T12:00:00Z`),
    timeZone: "UTC",
  });
  const reps12Eval = DeloadEngine.evaluateV2(buildWorkouts(normalRepsSameGear, 12), {
    today,
    now: new Date(`${today}T12:00:00Z`),
    timeZone: "UTC",
  });
  const heavyReps5Eval = DeloadEngine.evaluateV2(buildWorkouts(normalRepsSameGear, 5), {
    today,
    now: new Date(`${today}T12:00:00Z`),
    timeZone: "UTC",
  });
  assert.equal(durEval.axialUtilization, reps12Eval.axialUtilization);
  assert.ok(durEval.axialUtilization < heavyReps5Eval.axialUtilization);
  assert.notEqual(durEval.recommendedMode, "heavy_intensity_deload");
});

test("PersonalRecordsCalculator handles lowerIsBetter, volume parity, maxRir, and custom declaredZones", () => {
  const customChest: Exercise = {
    ...exerciseById("bench")!,
    id: "custom:audit-reg-chest:1",
    name: "Свой жим груди",
    primary: [],
    secondary: [],
    muscles: [],
    catalogRevision: 3,
    custom: { familyId: "audit-reg-chest", declaredZones: ["chest"] },
  };
  const customBack: Exercise = {
    ...exerciseById("row")!,
    id: "custom:audit-reg-back:1",
    name: "Своя тяга спины",
    primary: [],
    secondary: [],
    muscles: [],
    catalogRevision: 3,
    custom: { familyId: "audit-reg-back", declaredZones: ["back"] },
  };
  exerciseCatalog.register([customChest, customBack]);

  const w1 = makeSession("pr-1", "2026-11-18", [
    { exerciseId: "bench", sets: [{ weight: 80, reps: 8, rir: 1 }, { weight: 80, reps: 8, rir: 5 }] },
    { exerciseId: "pullup-assisted", sets: [{ weight: 0, assistanceKg: 20, reps: 8, rir: 2 }, { weight: 0, assistanceKg: 10, reps: 8, rir: 2 }] },
  ]);
  const w2 = makeWorkout([], [], "UTC");
  w2.id = "pr-2";
  w2.date = "2026-11-19";
  w2.exercises = [
    {
      exerciseId: customChest.id,
      catalogRevision: 3,
      recordingSpecRevision: 3,
      muscleMappingRevision: 3,
      externalDefinition: customChest,
      sets: [{ id: "cc-1", weight: 50, reps: 10, rir: 2, warmup: false, done: true }],
    },
    {
      exerciseId: customBack.id,
      catalogRevision: 3,
      recordingSpecRevision: 3,
      muscleMappingRevision: 3,
      externalDefinition: customBack,
      sets: [{ id: "cb-1", weight: 60, reps: 10, rir: 2, warmup: false, done: true }],
    },
  ];

  const calc = new PersonalRecordsCalculator([w1, w2], new Date("2026-11-22T12:00:00Z"));
  const prs = calc.calculateRecords("UTC");
  const assistedPr = prs.find((p) => p.exerciseId === "pullup-assisted")!;
  assert.equal(assistedPr.lowerIsBetter, true);
  assert.equal(assistedPr.bestWeight.weight, 10);

  const benchPr = prs.find((p) => p.exerciseId === "bench")!;
  assert.equal(benchPr.lowerIsBetter, false);
  assert.equal(benchPr.totalVolume, volumeSummary([{ ...w1, exercises: [w1.exercises[0]] }], "working", { now: new Date("2026-11-22T12:00:00Z"), timeZone: "UTC" }).total);

  const customChestPr = prs.find((p) => p.exerciseId === customChest.id)!;
  assert.deepEqual(customChestPr.category, ["chest"]);

  const ratiosAll = calc.calculateRatios("UTC");
  const ratiosHard = calc.calculateRatios("UTC", { maxRir: 2 });
  // Push: 2 bench + 2 pull? pullup-assisted is pull, bench is push, customChest is push, customBack is pull.
  assert.equal(ratiosAll.pushSets, 3);
  assert.equal(ratiosHard.pushSets, 2);
  assert.ok(ratiosAll.pullSets >= 1);
  assert.ok(ratiosAll.upperSets >= 4);
});

test("AnatomyPresenter matches zone-* part slug for custom exercises using declaredZones", () => {
  const customChest: Exercise = {
    ...exerciseById("bench")!,
    id: "custom:audit-reg-zone:1",
    name: "Кастомная грудь",
    primary: [],
    secondary: [],
    muscles: [],
    catalogRevision: 3,
    custom: { familyId: "audit-reg-zone", declaredZones: ["chest"] },
  };
  const presenter = new AnatomyPresenter([]);
  const role = presenter.exerciseRole(
    { slug: "zone-chest", name: "Грудь", zone: "chest", muscles: [], wgerIds: [] },
    customChest,
  );
  assert.equal(role, "primary");
});

test("DeviceAccountData.purgeOthers removes scoped and legacy DOTS/target keys for other accounts", () => {
  const map = new Map<string, string>([
    ["tyaga-dots-sex-v1:acc-a", "female"],
    ["tyaga-lift-targets-v1:acc-a", '{"bench":100}'],
    ["tyaga-dots-sex-v1", "male"],
    ["tyaga-lift-targets-v1", '{"bench":90}'],
    ["tyaga-dots-sex-v1:acc-b", "male"],
    ["tyaga-lift-targets-v1:acc-b", '{"squat":140}'],
  ]);
  const storage = {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
  new DeviceAccountData(() => storage).purgeOthers("acc-b");
  assert.equal(map.has("tyaga-dots-sex-v1:acc-a"), false);
  assert.equal(map.has("tyaga-lift-targets-v1:acc-a"), false);
  assert.equal(map.has("tyaga-dots-sex-v1"), false);
  assert.equal(map.has("tyaga-lift-targets-v1"), false);
  assert.equal(map.get("tyaga-dots-sex-v1:acc-b"), "male");
  assert.equal(map.get("tyaga-lift-targets-v1:acc-b"), '{"squat":140}');
});
