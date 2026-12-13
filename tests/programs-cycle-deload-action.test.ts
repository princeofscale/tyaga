import test from "node:test";
import assert from "node:assert/strict";
import { LaidDupPlan } from "../src/domain/LaidDupPlan";
import { useLaidCycleActions as cycleActions } from "../src/features/programs/useLaidCycleActions";
import type { Routine } from "../src/lib/types";

const cycle = (version: "v1" | "v2" | "v3", deloadWeeks?: number[]) =>
  LaidDupPlan.routines({
    startMonday: "2026-03-16", extras: true, light: false, version, deloadWeeks,
    maxes: { squat: 100, bench: 80, deadlift: 140, ohp: 60 },
  });

function mount(maxSaves = Infinity) {
  const saved: Routine[] = [];
  let message = "", error = "";
  const actions = cycleActions({
    today: "2026-03-16", workouts: [],
    onSave: async (routine) => {
      if (saved.length >= maxSaves) throw new Error("Сохранение прервалось.");
      saved.push(routine);
      return routine;
    },
    replaceRoutinesBatch: async () => {},
    setBusy: () => {},
    setError: (value) => { error = value; },
    setNotice: (value) => { message = value; },
  });
  return { ...actions, saved, get message() { return message; }, get error() { return error; } };
}

test("programs: a fourth deload is rejected instead of silently evicting an existing week", async () => {
  const ui = mount();
  await ui.toggleLaidDeloadWeek(cycle("v1", [2, 4, 6]), 1, true);
  assert.equal(ui.saved.length, 0);
  assert.match(ui.error, /уже три/);
  assert.equal(ui.message, "");
});

test("programs: v3 uses its actual six-week cycle without a generic v1 prescription", async () => {
  const ui = mount();
  const v3 = cycle("v3");
  await ui.toggleLaidDeloadWeek(v3, 6, true);
  assert.match(ui.error, /нет в цикле/);
  assert.equal(ui.saved.length, 0);
  await ui.toggleLaidDeloadWeek(v3, 2, true);
  assert.ok(ui.saved.length > 0);
  assert.match(ui.message, /Неделя 3 отмечена как разгрузочная/);
  assert.doesNotMatch(ui.message, /55–65|Длина цикла/);
  assert.equal(LaidDupPlan.totalWeeks(ui.saved[0].periodization), 6);
});

test("programs: only display a cycle extension if the plan actually got longer", async () => {
  const ui = mount();
  await ui.toggleLaidDeloadWeek(cycle("v2"), 1, true);
  assert.match(ui.message, /Неделя 2 отмечена как разгрузочная/);
  assert.match(ui.message, /Длина цикла: 10 → 11 нед/);
  assert.doesNotMatch(ui.message, /55–65/);
});

test("programs: a failed mid-cycle save never reports the whole change as complete", async () => {
  const ui = mount(1);
  const plans = cycle("v1");
  await ui.toggleLaidDeloadWeek(plans, 1, true);
  assert.equal(ui.saved.length, 1);
  assert.equal(ui.message, "");
  assert.match(ui.error, new RegExp(`Сохранено 1 из ${plans.length}`));
});
