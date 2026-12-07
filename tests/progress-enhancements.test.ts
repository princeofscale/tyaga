import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import initSqlJs from "sql.js";
import { LocalD1 } from "../src/device/LocalD1";
import { AuthError } from "../server/AccountService";
import { NutritionRepository } from "../server/NutritionRepository";
import { InputError } from "../server/validation";
import { NutritionStore, type NutritionState } from "../src/domain/AdaptiveNutritionEngine";
import { JournalBackup } from "../src/domain/JournalBackup";
import { ProgressSeries } from "../src/domain/ProgressSeries";
import { StrengthForecast } from "../src/domain/StrengthForecast";
import { StrengthTotal } from "../src/domain/StrengthTotal";
import { TrainingVolume } from "../src/domain/TrainingVolume";
import { WorkoutImport } from "../src/domain/WorkoutImport";
import { DeviceAccountData } from "../src/lib/deviceAccountData";
import { DEFAULT_SETTINGS, makeWorkout, progressKey, type ProductData } from "../src/lib/model";
import type { Workout } from "../src/lib/types";
import type { ApiClient } from "../src/services/ApiClient";
import { NutritionSync } from "../src/services/NutritionSync";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    map,
  };
}

function makeDoneWorkout(
  name: string,
  date: string,
  entries: Array<{ id: string; weight: number; reps: number; rom?: "shortened_partial" | "lengthened_partial"; warmup?: boolean; done?: boolean }>,
): Workout {
  const w = makeWorkout(entries.map((e) => e.id), undefined, "Europe/Saratov");
  w.name = name;
  w.date = date;
  w.createdAt = `${date}T10:00:00.000Z`;
  w.exercises.forEach((ex, idx) => {
    const spec = entries[idx];
    ex.sets = [
      {
        ...ex.sets[0],
        weight: spec.weight,
        reps: spec.reps,
        rir: 1,
        warmup: Boolean(spec.warmup),
        done: spec.done !== false,
        ...(spec.rom ? { execution: { rom: spec.rom } } : {}),
      },
    ];
  });
  return w;
}

test("TrainingVolume.e1rm, StrengthTotal and StrengthForecast share unified valid e1RM rules and exclude [Разгрузка]", () => {
  const benchWorkout = makeDoneWorkout("Жим штанги", "2026-11-08", [{ id: "bench", weight: 100, reps: 5 }]);
  const benchEntry = benchWorkout.exercises[0];

  assert.equal(Math.round(TrainingVolume.e1rm(benchEntry.sets[0], benchEntry)! * 10) / 10, 116.7);
  assert.equal(TrainingVolume.e1rm({ ...benchEntry.sets[0], reps: 15 }, benchEntry), null);
  assert.equal(
    TrainingVolume.e1rm({ ...benchEntry.sets[0], execution: { rom: "shortened_partial" } }, benchEntry),
    null,
  );
  assert.equal(
    TrainingVolume.e1rm({ ...benchEntry.sets[0], execution: { rom: "lengthened_partial" } }, benchEntry),
    null,
  );
  assert.equal(TrainingVolume.e1rm({ ...benchEntry.sets[0], warmup: true }, benchEntry), null);
  assert.equal(TrainingVolume.e1rm({ ...benchEntry.sets[0], done: false }, benchEntry), null);

  const deloadHuge = makeDoneWorkout("Жим [Разгрузка]", "2026-11-09", [
    { id: "bench", weight: 200, reps: 5 },
    { id: "squat", weight: 250, reps: 5 },
  ]);
  const partialHuge = makeDoneWorkout("Жим с доски", "2026-11-09", [
    { id: "bench", weight: 180, reps: 3, rom: "shortened_partial" },
  ]);

  const total = StrengthTotal.fromWorkouts(
    [benchWorkout, deloadHuge, partialHuge],
    "Europe/Saratov",
    80,
    new Date("2026-11-10T12:00:00Z"),
  );
  assert.equal(total.lifts.bench.e1rmKg, 116.7);
  assert.equal(total.lifts.squat.e1rmKg, null);

  const forecast = new StrengthForecast([benchWorkout, deloadHuge, partialHuge], {
    timeZone: "Europe/Saratov",
    today: "2026-11-10",
    bodyMassKg: 80,
    now: new Date("2026-11-10T12:00:00Z"),
  }).build();
  assert.equal(forecast.lifts.bench.currentE1rm, 116.7);
  assert.equal(forecast.lifts.squat.currentE1rm, null);
});

test("StrengthForecast classifies DOTS tier strictly by official raw DOTS even with longLevers bonus", () => {
  // Total = 395 kg at 80 kg male -> raw DOTS ~ 269 (< 275 "intermediate"), adjusted +4% ~ 279.8 (>= 275).
  const workouts = [
    makeDoneWorkout("Тяжёлая база", "2026-11-08", [
      { id: "squat", weight: 150, reps: 1 },
      { id: "bench", weight: 105, reps: 1 },
      { id: "deadlift-bar", weight: 140, reps: 1 },
    ]),
  ];
  const report = new StrengthForecast(workouts, {
    timeZone: "Europe/Saratov",
    today: "2026-11-10",
    bodyMassKg: 80,
    sex: "male",
    longLevers: true,
    now: new Date("2026-11-10T12:00:00Z"),
  }).build();

  assert.ok(report.dots.dots !== null && report.dots.dots < 275, `expected rawDots < 275, got ${report.dots.dots}`);
  assert.ok(
    report.dots.adjustedDots !== null && report.dots.adjustedDots >= 275,
    `expected adjustedDots >= 275, got ${report.dots.adjustedDots}`,
  );
  assert.equal(report.dots.longLeversBonusPct, 4);
  assert.equal(report.dots.tier?.id, "basic");
  assert.equal(report.dots.tier?.label, "Базовый");
});

test("ProgressSeries.strength calculates per-session working load volume and 0 for bodyweight exercises", () => {
  const w1 = makeDoneWorkout("Силовая", "2026-11-05", [
    { id: "bench", weight: 80, reps: 8 },
    { id: "pullup", weight: 0, reps: 15 },
  ]);
  w1.exercises[0].sets.push({ ...w1.exercises[0].sets[0], id: `${w1.id}:extra`, weight: 90, reps: 5, done: true });

  const benchPoints = ProgressSeries.strength([w1], progressKey(w1.exercises[0]), {
    timeZone: "Europe/Saratov",
    through: "2026-11-10",
  });
  assert.equal(benchPoints.length, 1);
  assert.equal(benchPoints[0].volume, 80 * 8 + 90 * 5);
  assert.equal(benchPoints[0].max, 90);

  const pullupPoints = ProgressSeries.strength([w1], progressKey(w1.exercises[1]), {
    timeZone: "Europe/Saratov",
    through: "2026-11-10",
  });
  assert.equal(pullupPoints.length, 1);
  assert.equal(pullupPoints[0].volume, 0);
  assert.equal(pullupPoints[0].max, 15);
});

test("JournalBackup, WorkoutImport and DeviceAccountData handle Nutrition v5 backup/merge and account key cleanup", () => {
  const nutrition: NutritionState = {
    profile: {
      sex: "male",
      ageYears: 17,
      heightCm: 184,
      weightKg: 78.5,
      bodyFatPct: 14,
      ffmFormula: "janmahasatian",
      neatLevel: "active",
      weeklyTrainingSessions: 4,
      trainingLevel: "intermediate",
      longLevers: true,
    },
    goalMode: "lean_bulk",
    phaseStartedDate: "2026-10-01",
    creatineStartDate: "2026-10-05",
    carbCyclingEnabled: true,
    currentTargetKcal: 2950,
    lastEnergyStatus: "optimal_surplus",
    logs: [
      { date: "2026-11-08", caloriesKcal: 2900, proteinG: 155, dayType: "push", partialLog: false },
      { date: "2026-11-09", caloriesKcal: 3100, proteinG: 160, dayType: "legs", partialLog: false },
    ],
  };

  const product: ProductData = { machines: [], routines: [], customExercises: [], favorites: [] };
  const backup = JournalBackup.create(
    [],
    DEFAULT_SETTINGS,
    product,
    { entries: [], goal: { targetWeightKg: null, startWeightKg: null } },
    "ember",
    { displayName: "Тест", timeZone: "Europe/Saratov", bodyMassKg: 78.5 },
    nutrition,
  );
  const parsed = new WorkoutImport({
    dateOrder: "dmy",
    weightUnit: "kg",
    distanceUnit: "km",
    timeZone: "Europe/Saratov",
  }).parse(JSON.stringify(backup), "tyaga");

  assert.deepEqual(parsed.extras?.nutrition, nutrition);

  const current: NutritionState = {
    ...nutrition,
    goalMode: "maintenance",
    logs: [{ date: "2026-11-08", caloriesKcal: 2500, proteinG: 140, dayType: "push", partialLog: false }],
  };
  const keepMerge = JournalBackup.mergeNutrition(current, nutrition, false);
  assert.equal(keepMerge.added, 1);
  assert.deepEqual(keepMerge.conflictDates, ["2026-11-08"]);
  assert.equal(keepMerge.profileUpdated, false);
  assert.equal(keepMerge.state.goalMode, "maintenance");
  assert.equal(keepMerge.state.logs.find((l) => l.date === "2026-11-08")?.caloriesKcal, 2500);

  const replaceMerge = JournalBackup.mergeNutrition(current, nutrition, true);
  assert.equal(replaceMerge.profileUpdated, true);
  assert.equal(replaceMerge.state.goalMode, "lean_bulk");
  assert.equal(replaceMerge.state.logs.find((l) => l.date === "2026-11-08")?.caloriesKcal, 2900);

  assert.throws(
    () =>
      JournalBackup.nutrition({
        ...nutrition,
        logs: [nutrition.logs[0], nutrition.logs[0]],
      }),
    /повторяются даты/,
  );

  const store = memoryStorage();
  store.setItem("tyaga-nutrition-v5:acc-a", "{}");
  store.setItem("tyaga-nutrition-sync-v5:acc-a", "{}");
  store.setItem("tyaga-nutrition-v5:acc-b", "{}");
  store.setItem("tyaga-nutrition-sync-v5:acc-b", "{}");
  new DeviceAccountData(() => store).purgeOthers("acc-a");
  assert.equal(store.getItem("tyaga-nutrition-v5:acc-a"), "{}");
  assert.equal(store.getItem("tyaga-nutrition-sync-v5:acc-a"), "{}");
  assert.equal(store.getItem("tyaga-nutrition-v5:acc-b"), null);
  assert.equal(store.getItem("tyaga-nutrition-sync-v5:acc-b"), null);
});

test("NutritionSync protects offline edits on reconnect and pulls cloud state when clean", async () => {
  const storage = memoryStorage();
  const store = new NutritionStore("acc-sync", storage);
  let remote: NutritionState | null = {
    ...NutritionStore.createDefaultState("2026-11-10", 80),
    goalMode: "cut",
    logs: [{ date: "2026-11-09", caloriesKcal: 2100, dayType: "rest", partialLog: false }],
  };
  let puts = 0;
  const mockClient: Pick<ApiClient, "request"> = {
    async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
      assert.equal(path, "/api/nutrition");
      if (method === "PUT") {
        puts++;
        const payload = body as { state: NutritionState };
        remote = payload.state;
        return { accountId: "acc-sync", state: remote, updatedAt: 123456 } as T;
      }
      return { accountId: "acc-sync", state: remote, updatedAt: remote ? 123456 : null } as T;
    },
  };

  // Clean local storage -> pull downloads remote state
  const syncer = new NutritionSync("acc-sync", mockClient, storage);
  const pulled = await syncer.pull(store, "2026-11-10");
  assert.equal(pulled.status, "synced");
  assert.equal(pulled.pushedLocal, false);
  assert.equal(store.readRaw("2026-11-10")?.goalMode, "cut");

  // Failed offline push leaves pending flag; subsequent pull uploads local change instead of losing it
  const offlineSync = new NutritionSync(
    "acc-sync",
    {
      async request() {
        throw new Error("offline");
      },
    },
    storage,
  );
  const edited = store.save({ ...pulled.state!, goalMode: "lean_bulk" });
  const pushFail = await offlineSync.push(edited);
  assert.equal(pushFail.ok, false);
  assert.equal(offlineSync.hasPending(), true);

  const onlinePull = await syncer.pull(store, "2026-11-10");
  assert.equal(onlinePull.status, "synced");
  assert.equal(onlinePull.pushedLocal, true);
  assert.equal(puts, 1);
  assert.equal(remote?.goalMode, "lean_bulk");
  assert.equal(syncer.hasPending(), false);
});

test("NutritionRepository persists profile and reconciles logs in D1 with foreign_keys=ON and strict validation", async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of (await readdir("drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(await readFile("drizzle/" + file, "utf8"));
  }
  const d1 = new LocalD1(db) as unknown as D1Database;

  const repoA = new NutritionRepository(d1, "user-a");
  const repoB = new NutritionRepository(d1, "user-b");

  assert.deepEqual(await repoA.read(), { accountId: "user-a", state: null, updatedAt: null });

  const initial: NutritionState = {
    profile: {
      sex: "male",
      ageYears: 19,
      heightCm: 182,
      weightKg: 76.5,
      bodyFatPct: 12.5,
      ffmFormula: "janmahasatian",
      neatLevel: "active",
      weeklyTrainingSessions: 4.5,
      trainingLevel: "intermediate",
      longLevers: true,
    },
    goalMode: "lean_bulk",
    phaseStartedDate: "2026-10-15",
    creatineStartDate: "2026-10-20",
    carbCyclingEnabled: true,
    currentTargetKcal: 3000,
    lastEnergyStatus: "optimal_surplus",
    logs: [
      { date: "2026-11-08", caloriesKcal: 2950, proteinG: 160, dayType: "push", partialLog: false },
      { date: "2026-11-09", caloriesKcal: 3150, proteinG: 170, fatG: 80, carbsG: 430, dayType: "legs", partialLog: true },
    ],
  };

  const savedA = await repoA.save({ accountId: "user-a", state: initial });
  assert.equal(savedA.accountId, "user-a");
  assert.deepEqual((await repoA.read()).state, initial);
  assert.deepEqual(await repoB.read(), { accountId: "user-b", state: null, updatedAt: null });

  // Saving updated state with 1 fewer log must delete removed log row without cascade-wiping profile
  const trimmed: NutritionState = {
    ...initial,
    goalMode: "maintenance",
    logs: [initial.logs[1]],
  };
  await repoA.save({ accountId: "user-a", state: trimmed });
  const reread = await repoA.read();
  assert.equal(reread.state?.goalMode, "maintenance");
  assert.equal(reread.state?.logs.length, 1);
  assert.equal(reread.state?.logs[0].date, "2026-11-09");

  await assert.rejects(() => repoA.save({ accountId: "other-user", state: trimmed }), AuthError);
  await assert.rejects(
    () =>
      repoA.save({
        accountId: "user-a",
        state: { ...trimmed, logs: [{ date: "2026-11-09", caloriesKcal: 25000 }] },
      }),
    InputError,
  );
  await assert.rejects(
    () =>
      repoA.save({
        accountId: "user-a",
        state: { ...trimmed, logs: [initial.logs[0], initial.logs[0]] },
      }),
    InputError,
  );
});
