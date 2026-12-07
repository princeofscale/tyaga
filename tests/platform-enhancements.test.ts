import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import initSqlJs from "sql.js";
import { setup } from "./fixtures/api";
import { LocalD1 } from "../src/device/LocalD1";
import { AuthError } from "../server/AccountService";
import { NutritionRepository } from "../server/NutritionRepository";
import { PreferencesRepository } from "../server/PreferencesRepository";
import { InputError } from "../server/validation";
import type { NutritionCheckinRecord, NutritionState } from "../src/domain/AdaptiveNutritionEngine";
import { ExerciseNotesStore } from "../src/domain/ExerciseNotesStore";
import { GymInventoryStore } from "../src/domain/GymInventory";
import { JournalBackup } from "../src/domain/JournalBackup";
import { UserPreferences, type UserPreferencesPayload } from "../src/domain/UserPreferences";
import { WorkoutImport } from "../src/domain/WorkoutImport";
import { DeviceAccountData } from "../src/lib/deviceAccountData";
import { DEFAULT_SETTINGS, makeWorkout, type ProductData } from "../src/lib/model";
import type { ApiClient } from "../src/services/ApiClient";
import { PreferencesSync } from "../src/services/PreferencesSync";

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

test("UserPreferences normalizes, isolates local stores by account and merges non-destructively", () => {
  const storage = memoryStorage();
  GymInventoryStore.setActiveAccount("acc-a");
  GymInventoryStore.save({ barWeightKg: 15, minPlateKg: 2.5 }, "acc-a", storage);
  GymInventoryStore.save({ barWeightKg: 10, minPlateKg: 1.25 }, "acc-b", storage);

  assert.deepEqual(GymInventoryStore.read("acc-a", storage), { barWeightKg: 15, minPlateKg: 2.5 });
  assert.deepEqual(GymInventoryStore.read("acc-b", storage), { barWeightKg: 10, minPlateKg: 1.25 });

  ExerciseNotesStore.writeAll({ bench: "Средний хват", row: "Сиденье 4" }, "acc-a", storage);
  assert.deepEqual(ExerciseNotesStore.readAll("acc-b", storage), {});

  const prefsA: UserPreferencesPayload = UserPreferences.normalize({
    gymInventory: { barWeightKg: 15, minPlateKg: 2.5 },
    exerciseNotes: { bench: "Пауза внизу" },
    supplements: {
      version: 1,
      stack: [
        {
          id: "supp-creatine",
          catalogId: "creatine",
          name: "Креатин моногидрат",
          category: "base",
          timing: "morning",
          dose: "5 г",
          doseAmount: 5,
          doseUnit: "г",
        },
      ],
      logs: { "2026-11-10": ["supp-creatine"] },
    },
    dotsSex: "female",
    liftTargets: { bench: 100.3, squat: 140 },
    longLevers: true,
  });

  UserPreferences.writeLocal("acc-a", prefsA, storage);
  const rereadA = UserPreferences.readLocal("acc-a", storage);
  assert.equal(rereadA.dotsSex, "female");
  assert.equal(rereadA.liftTargets.bench, 100.5);
  assert.equal(rereadA.longLevers, true);
  assert.equal(rereadA.supplements.stack.length, 1);

  const incoming: UserPreferencesPayload = UserPreferences.normalize({
    gymInventory: { barWeightKg: 20, minPlateKg: 1.25 },
    exerciseNotes: { bench: "Другая заметка", squat: "Пояс на 3 дырку" },
    supplements: {
      version: 1,
      stack: [
        {
          id: "supp-mag",
          catalogId: "magnesium",
          name: "Магний",
          category: "vitamins",
          timing: "evening",
          dose: "400 мг",
          doseAmount: 400,
          doseUnit: "мг",
        },
      ],
      logs: { "2026-11-10": ["supp-mag"], "2026-11-11": ["supp-mag"] },
    },
    dotsSex: "male",
    liftTargets: { bench: 110, deadlift: 180 },
    longLevers: false,
  });

  const keepCurrent = UserPreferences.merge(rereadA, incoming, false);
  assert.equal(keepCurrent.merged.exerciseNotes.bench, "Пауза внизу");
  assert.equal(keepCurrent.merged.exerciseNotes.squat, "Пояс на 3 дырку");
  assert.equal(keepCurrent.merged.supplements.stack.length, 2);
  assert.deepEqual(keepCurrent.merged.supplements.logs["2026-11-10"], ["supp-creatine", "supp-mag"]);
  assert.equal(keepCurrent.merged.liftTargets.bench, 100.5);
  assert.equal(keepCurrent.merged.liftTargets.deadlift, 180);
  assert.equal(keepCurrent.notesAdded, 1);
  assert.equal(keepCurrent.supplementsAdded, 1);
  assert.ok(keepCurrent.conflicts > 0);

  const replaced = UserPreferences.merge(rereadA, incoming, true);
  assert.equal(replaced.merged.exerciseNotes.bench, "Другая заметка");
  assert.equal(replaced.merged.dotsSex, "male");
  assert.equal(replaced.merged.longLevers, false);
  assert.equal(replaced.merged.gymInventory.barWeightKg, 20);
});

test("DeviceAccountData.purgeOthers clears new per-account and legacy unscoped preference keys", () => {
  const storage = memoryStorage();
  const keysToDrop = [
    "tyaga-supplements:acc-old",
    "tyaga-exercise-notes-v1:acc-old",
    "tyaga-gym-inventory-v1:acc-old",
    "tyaga-prefs-sync-v1:acc-old",
    "tyaga-nutrition-checkins-v5:acc-old",
    "tyaga-gym-inventory-v1",
  ];
  const keysToKeep = [
    "tyaga-supplements:acc-keep",
    "tyaga-exercise-notes-v1:acc-keep",
    "tyaga-gym-inventory-v1:acc-keep",
    "tyaga-prefs-sync-v1:acc-keep",
    "tyaga-nutrition-checkins-v5:acc-keep",
  ];
  for (const key of [...keysToDrop, ...keysToKeep]) storage.setItem(key, "{}");

  const removed = new DeviceAccountData(() => storage).purgeOthers("acc-keep");
  for (const key of keysToDrop) {
    assert.ok(removed.includes(key), `expected purge for ${key}`);
    assert.equal(storage.getItem(key), null);
  }
  for (const key of keysToKeep) {
    assert.equal(storage.getItem(key), "{}");
  }
});

test("JournalBackup and WorkoutImport round-trip preferences without dropping workouts", () => {
  const w = makeWorkout(["bench"], undefined, "UTC");
  w.exercises[0].sets[0].done = true;
  const product: ProductData = { routines: [], customExercises: [], favorites: ["bench"] };
  const prefs = UserPreferences.normalize({
    gymInventory: { barWeightKg: 15, minPlateKg: 2.5 },
    exerciseNotes: { bench: "Лопатки сведены" },
    supplements: { version: 1, stack: [], logs: {} },
    dotsSex: "male",
    liftTargets: { bench: 120 },
    longLevers: true,
  });

  const backup = JournalBackup.create(
    [w],
    DEFAULT_SETTINGS,
    product,
    { entries: [], goal: { targetWeightKg: null, startWeightKg: null } },
    "lime",
    undefined,
    undefined,
    prefs,
  );
  const parsed = new WorkoutImport({
    dateOrder: "dmy",
    weightUnit: "kg",
    distanceUnit: "km",
    timeZone: "UTC",
  }).parse(JSON.stringify(backup), "tyaga");
  assert.equal(parsed.format, "tyaga");
  assert.equal(parsed.extras?.preferences?.gymInventory.barWeightKg, 15);
  assert.equal(parsed.extras?.preferences?.exerciseNotes.bench, "Лопатки сведены");
  assert.equal(parsed.extras?.preferences?.liftTargets.bench, 120);
  assert.equal(parsed.extras?.preferences?.longLevers, true);

  const prefsOnlyBackup = JournalBackup.create(
    [],
    DEFAULT_SETTINGS,
    { routines: [], customExercises: [], favorites: [] },
    { entries: [], goal: { targetWeightKg: null, startWeightKg: null } },
    "lime",
    undefined,
    undefined,
    prefs,
  );
  const parsedPrefsOnly = new WorkoutImport({
    dateOrder: "dmy",
    weightUnit: "kg",
    distanceUnit: "km",
    timeZone: "UTC",
  }).parse(JSON.stringify(prefsOnlyBackup), "tyaga");
  assert.equal(parsedPrefsOnly.extras?.preferences?.liftTargets.bench, 120);

  const merged = JournalBackup.mergePreferences(
    UserPreferences.normalize({}),
    parsed.extras!.preferences!,
    false,
  );
  assert.equal(merged.merged.exerciseNotes.bench, "Лопатки сведены");
  assert.equal(merged.merged.liftTargets.bench, 120);
});

test("PreferencesSync protects pending offline edits on reconnect and guards account mismatch", async () => {
  const storage = memoryStorage();
  const prefs = UserPreferences.normalize({
    gymInventory: { barWeightKg: 15, minPlateKg: 2.5 },
    exerciseNotes: { squat: "Глубоко" },
    supplements: { version: 1, stack: [], logs: {} },
    dotsSex: "male",
    liftTargets: { squat: 160 },
    longLevers: false,
  });
  UserPreferences.writeLocal("acc-1", prefs, storage);

  let online = false;
  let remote: { preferences: UserPreferencesPayload | null; updatedAt: number | null; accountId: string } = {
    accountId: "acc-1",
    preferences: UserPreferences.normalize({ exerciseNotes: { squat: "Старое" } }),
    updatedAt: 100,
  };
  let puts = 0;

  const client: Pick<ApiClient, "request"> = {
    async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
      assert.equal(path, "/api/preferences");
      if (!online) throw new Error("offline");
      if (method === "PUT") {
        puts++;
        const p = (body as { preferences: UserPreferencesPayload }).preferences;
        remote = { accountId: remote.accountId, preferences: p, updatedAt: 200 };
        return remote as T;
      }
      return remote as T;
    },
  };

  const syncer = new PreferencesSync("acc-1", client, storage);
  const off = await syncer.push(prefs);
  assert.equal(off.ok, false);
  assert.equal(syncer.hasPending(), true);

  online = true;
  const pulled = await syncer.pull();
  assert.equal(pulled.synced, true);
  assert.equal(pulled.pushedLocal, true);
  assert.equal(puts, 1);
  assert.equal(syncer.hasPending(), false);
  assert.equal(remote.preferences?.exerciseNotes.squat, "Глубоко");

  remote.accountId = "other-user";
  const mismatched = await syncer.pull();
  assert.equal(mismatched.synced, false);
  assert.equal(mismatched.pushedLocal, false);
});

test("D1 migration 0016 drops bodyweight_logs, adds user_preferences and saves check-ins", async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of (await readdir("drizzle")).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(await readFile("drizzle/" + file, "utf8"));
  }

  const tables = db
    .exec("SELECT name FROM sqlite_master WHERE type='table'")[0]
    ?.values.map((r) => String(r[0])) ?? [];
  assert.ok(!tables.includes("bodyweight_logs"), "bodyweight_logs should be dropped by 0016");
  assert.ok(tables.includes("user_preferences"), "user_preferences should exist after 0016");

  const d1 = new LocalD1(db) as unknown as D1Database;
  const prefsA = new PreferencesRepository(d1, "user-a");
  const prefsB = new PreferencesRepository(d1, "user-b");

  assert.deepEqual(await prefsA.read(), { accountId: "user-a", preferences: null, updatedAt: null });
  const payloadA = UserPreferences.normalize({
    gymInventory: { barWeightKg: 15, minPlateKg: 2.5 },
    exerciseNotes: { deadlift: "В лямках" },
    supplements: { version: 1, stack: [], logs: {} },
    dotsSex: "female",
    liftTargets: { deadlift: 175 },
    longLevers: true,
  });
  await prefsA.save({ accountId: "user-a", preferences: payloadA });
  assert.deepEqual((await prefsA.read()).preferences, payloadA);
  assert.deepEqual(await prefsB.read(), { accountId: "user-b", preferences: null, updatedAt: null });
  await assert.rejects(() => prefsA.save({ accountId: "user-b", preferences: payloadA }), AuthError);

  const nutA = new NutritionRepository(d1, "user-a");
  const nutB = new NutritionRepository(d1, "user-b");
  const checkin: NutritionCheckinRecord = {
    checkinDate: "2026-11-10",
    engineMode: "pro",
    tdeeStatus: "ready",
    goalMode: "lean_bulk",
    priorTdeeKcal: 2650,
    adaptiveTdeeKcal: 2810,
    uncertaintySdKcal: 85,
    confidence: 0.78,
    trendWeightKg: 76.4,
    ratePctPerWeek: 0.24,
    nextTargetKcal: 3000,
    kcalDeltaHint: 50,
    safetyFloorKcal: 2150,
    safetyFloorHit: false,
    achievedEaKcalPerKgFfm: 42.5,
    neatPlateauDetected: false,
    dietBreakRecommended: false,
    dietBreakReason: null,
    energyStatus: "optimal_surplus",
    capacityMultiplier: 1.04,
    adjustmentReason: "Плавный профицит в целевом коридоре",
  };

  await assert.rejects(() => nutA.saveCheckin({ accountId: "user-a", checkin }), InputError);

  const stateA: NutritionState = {
    profile: {
      sex: "male",
      ageYears: 19,
      heightCm: 180,
      weightKg: 76.4,
      bodyFatPct: 13,
      ffmFormula: "janmahasatian",
      neatLevel: "active",
      weeklyTrainingSessions: 4,
      trainingLevel: "intermediate",
      longLevers: true,
    },
    goalMode: "lean_bulk",
    phaseStartedDate: "2026-10-01",
    creatineStartDate: null,
    carbCyclingEnabled: true,
    currentTargetKcal: 3000,
    lastEnergyStatus: "optimal_surplus",
    logs: [],
  };

  const savedCheckin = await nutA.saveCheckin({ accountId: "user-a", checkin, state: stateA });
  assert.equal(savedCheckin.checkin.achievedEaKcalPerKgFfm, 42.5);

  const updatedCheckin = { ...checkin, adaptiveTdeeKcal: 2860, achievedEaKcalPerKgFfm: 43.2 };
  await nutA.saveCheckin({ accountId: "user-a", checkin: updatedCheckin });
  const listA = await nutA.listCheckins();
  assert.equal(listA.checkins.length, 1);
  assert.equal(listA.checkins[0].adaptiveTdeeKcal, 2860);
  assert.equal(listA.checkins[0].achievedEaKcalPerKgFfm, 43.2);
  assert.deepEqual((await nutB.listCheckins()).checkins, []);
});

test("DELETE /api/account deletes user_preferences and cascades nutrition_checkins", async () => {
  const { call, ids, db } = await setup();
  try {
    const accountA = ids.get("a")!;
    const accountB = ids.get("b")!;

    assert.equal(
      (
        await call("a", "/api/preferences", "PUT", {
          accountId: accountA,
          preferences: UserPreferences.normalize({ exerciseNotes: { bench: "A" } }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("b", "/api/preferences", "PUT", {
          accountId: accountB,
          preferences: UserPreferences.normalize({ exerciseNotes: { bench: "B" } }),
        })
      ).status,
      200,
    );

    const nutritionState: NutritionState = {
      profile: {
        sex: "male",
        ageYears: 20,
        heightCm: 178,
        weightKg: 74,
        bodyFatPct: 14,
        ffmFormula: "janmahasatian",
        neatLevel: "moderate",
        weeklyTrainingSessions: 4,
        trainingLevel: "intermediate",
        longLevers: false,
      },
      goalMode: "maintenance",
      phaseStartedDate: "2026-10-01",
      creatineStartDate: null,
      carbCyclingEnabled: true,
      currentTargetKcal: 2600,
      lastEnergyStatus: "maintenance",
      logs: [],
    };
    const checkin: NutritionCheckinRecord = {
      checkinDate: "2026-11-10",
      engineMode: "lite",
      tdeeStatus: "prior",
      goalMode: "maintenance",
      priorTdeeKcal: 2600,
      adaptiveTdeeKcal: 2600,
      confidence: 0.2,
      trendWeightKg: 74,
      ratePctPerWeek: 0,
      nextTargetKcal: 2600,
      safetyFloorKcal: 2100,
      safetyFloorHit: false,
      neatPlateauDetected: false,
      dietBreakRecommended: false,
      dietBreakReason: null,
      energyStatus: "maintenance",
      capacityMultiplier: 1,
      adjustmentReason: "Поддержка",
    };
    assert.equal(
      (await call("a", "/api/nutrition/checkins", "POST", { accountId: accountA, checkin, state: nutritionState })).status,
      200,
    );

    const del = await call("a", "/api/account", "DELETE", {
      currentPassword: "test daily workflow passphrase",
    });
    assert.equal(del.status, 200);

    const prefsARows = db.exec("SELECT COUNT(*) FROM user_preferences WHERE user_id = ?", [accountA])[0]?.values[0]?.[0];
    const checkinsARows = db.exec("SELECT COUNT(*) FROM nutrition_checkins WHERE user_id = ?", [accountA])[0]?.values[0]?.[0];
    const prefsBRows = db.exec("SELECT COUNT(*) FROM user_preferences WHERE user_id = ?", [accountB])[0]?.values[0]?.[0];

    assert.equal(prefsARows, 0);
    assert.equal(checkinsARows, 0);
    assert.equal(prefsBRows, 1);
  } finally {
    db.close();
  }
});
