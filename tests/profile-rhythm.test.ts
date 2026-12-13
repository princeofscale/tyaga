import test from "node:test";
import assert from "node:assert/strict";
import { profileRhythm } from "../src/features/profile/profileRhythm";

test("profile rhythm groups 12 Monday-based weeks and excludes invalid, future and older dates", () => {
  const weeks = profileRhythm("2025-03-26", [
    "2025-01-05", "2025-01-06", "2025-02-29", "2025-03-23",
    "2025-03-24", "2025-03-26", "2025-03-26", "2025-03-27",
  ]);
  assert.equal(weeks.length, 12);
  assert.deepEqual(weeks.map((w) => w.count), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3]);
  assert.equal(weeks[0].from, "2025-01-06");
  assert.equal(weeks[11].through, "2025-03-30");
  assert.deepEqual(weeks[11].days[2], { date: "2025-03-26", count: 2, future: false });
  assert.deepEqual(weeks[11].days[3], { date: "2025-03-27", count: 0, future: true });
});

test("profile rhythm shows an empty current window without suggested or fake training", () => {
  const weeks = profileRhythm("2026-01-01", []);
  assert.equal(weeks[11].from, "2025-12-29");
  assert.ok(weeks.every((w) => w.count === 0));
});
