import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { gymDeltas, readGymActions, writeGymActions } from "../src/components/workout/gymActionSettings";

const defaults = { weightStep: null, repStep: 1, timeStep: 5, showWeight: true, showReps: true, showRir: true };
const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

test("Быстрые действия: корректные шаги и скрытые ряды переживают перезапуск, неподдерживаемые значения не попадают в редактор", () => {
  let value: string | null = null;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  } });
  assert.deepEqual(readGymActions(), defaults);
  const customized = { ...defaults, weightStep: 1.25, repStep: 2, timeStep: 10, showReps: false, showRir: false };
  writeGymActions(customized);
  assert.deepEqual(readGymActions(), customized);
  value = JSON.stringify({ weightStep: -1, repStep: "2", timeStep: 0, showWeight: false, showRir: "false" });
  assert.deepEqual(readGymActions(), { ...defaults, showWeight: false });
  value = "{";
  assert.deepEqual(readGymActions(), defaults);
});

test("Блокировка локальных настроек не мешает редактированию", () => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("disabled"); } });
  assert.deepEqual(readGymActions(), defaults);
  assert.doesNotThrow(() => writeGymActions(defaults));
});

test("Дробный вес, целые повторы и исходные шаги по времени не смешиваются", () => {
  assert.deepEqual(gymDeltas(1.25), [-2.5, -1.25, 1.25, 2.5]);
  assert.deepEqual(gymDeltas(5), [-10, -5, 5, 10]);
  assert.deepEqual(gymDeltas(5, true), [-15, -5, 5, 15]);
  assert.deepEqual(gymDeltas(10, true), [-20, -10, 10, 20]);
});
