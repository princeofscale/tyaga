import test from "node:test";
import assert from "node:assert/strict";
import { MUSCLES } from "../src/data/muscles";
import { VolumeReferences, type VolumeReference } from "../src/domain/VolumeReferences";
import { DEFAULT_SETTINGS, makeWorkout, muscleLoad } from "../src/lib/model";
import { InputError, validSettings } from "../server/validation";

const customChest = { mv: 3, mev: 7.5, mavLow: 11, mavHigh: 16, mrv: 24 };
const customBack = { mv: 2, mev: 5, mavLow: 9, mavHigh: 17, mrv: 19 };

test("volume references: legacy settings resolve all five published defaults for each group", () => {
  assert.equal(VolumeReferences.parse(undefined), undefined);
  assert.equal(VolumeReferences.parse({}), undefined);
  for (const { id, mv, mev, mavLow, mavHigh, mrv } of MUSCLES) {
    assert.deepEqual(VolumeReferences.resolve(id), { mv, mev, mavLow, mavHigh, mrv });
    assert.equal(VolumeReferences.parse({ [id]: { mv, mev, mavLow, mavHigh, mrv } }), undefined);
  }
  const row = VolumeReferences.resolve("chest");
  row.mv = 0;
  assert.equal(VolumeReferences.resolve("chest").mv, 4);
});

test("volume references: edit/reset one group or all without deleting other settings or changing goals", () => {
  const chest = VolumeReferences.withDraftRow(undefined, "chest", customChest);
  const both = VolumeReferences.withDraftRow(chest, "back", customBack);
  assert.deepEqual(chest, { chest: customChest }); // previous draft is unchanged
  assert.deepEqual(VolumeReferences.resolve("chest", both), customChest);
  assert.deepEqual(VolumeReferences.resolve("back", both), customBack);
  assert.deepEqual(VolumeReferences.resolve("core", both), VolumeReferences.resolve("core"));
  const goals = { ...DEFAULT_SETTINGS.goals, chest: 9 };
  const settings = { ...DEFAULT_SETTINGS, goals, restSeconds: 120 };
  const workout = makeWorkout(["bench"], [], "UTC");
  workout.exercises[0].sets[0].done = true;
  workout.exercises[0].sets[0].weight = 60;
  const direct = (volumeReferences?: typeof both) => muscleLoad([workout], { ...settings, volumeReferences }).find((row) => row.id === "chest");
  assert.equal(direct(both)?.goal, 9);
  assert.equal(direct(both)?.direct, 1);
  assert.deepEqual(direct(both), direct());
  const backOnly = VolumeReferences.withDraftRow(both, "chest");
  assert.deepEqual(backOnly, { back: customBack });
  assert.deepEqual(VolumeReferences.resolve("chest", backOnly), VolumeReferences.resolve("chest"));
  assert.equal(VolumeReferences.withDraftRow(backOnly, "back", VolumeReferences.resolve("back")), undefined);
  assert.deepEqual(validSettings({ ...settings, volumeReferences: {} }), { ...settings, revision: 0 });
});

test("volume references: shared client and server reject malformed, reversed and non-finite rows", () => {
  const invalid: unknown[] = [null, [], 5, { unknown: customChest }, { chest: null }, { chest: {} },
    { chest: { ...customChest, goal: 20 } }, { chest: { ...customChest, mv: -0.5 } },
    { chest: { ...customChest, mev: 2 } }, { chest: { ...customChest, mavLow: 5 } },
    { chest: { ...customChest, mavHigh: 8 } }, { chest: { ...customChest, mrv: 14 } },
    { chest: { ...customChest, mv: 2.25 } }, { chest: { ...customChest, mv: "3" } },
    { chest: { ...customChest, mrv: NaN } }, { chest: { ...customChest, mrv: Infinity } },
    JSON.parse('{"__proto__":{}}')];
  for (const bad of invalid) {
    assert.ok(VolumeReferences.validationMessage(bad));
    assert.throws(() => VolumeReferences.parse(bad), RangeError);
    assert.throws(() => validSettings({ ...DEFAULT_SETTINGS, volumeReferences: bad }), InputError);
  }
  // Dirty offline/cached rows must not poison a chart; actual saves must still fail closed.
  assert.deepEqual(VolumeReferences.resolve("chest", { chest: { ...customChest, mrv: NaN } }), VolumeReferences.resolve("chest"));
  const row: VolumeReference = { mv: 0, mev: 0, mavLow: 20.5, mavHigh: 20.5, mrv: 125 };
  assert.equal(VolumeReferences.validationMessage({ back: row }), null); // ties, halves, no physiological cap
  assert.deepEqual(validSettings({ ...DEFAULT_SETTINGS, volumeReferences: { back: row } }).volumeReferences, { back: row });
});
