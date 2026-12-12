import assert from "node:assert/strict";
import { test } from "node:test";
import { balanceSpecs, countTestsByFile } from "./e2e-shard.mjs";

test("inventory counts nested suites and every discovered project without splitting files", () => {
  const counts = countTestsByFile({ suites: [
    { specs: [{ file: "a.spec.ts", tests: [{}, {}] }],
      suites: [{ specs: [{ file: "a.spec.ts", tests: [{}] }] }] },
    { specs: [{ file: "sub/b.spec.ts", tests: [{}] }, { file: "c.spec.ts", tests: [] }] },
  ] });
  assert.deepEqual([...counts], [["a.spec.ts", 3], ["sub/b.spec.ts", 1]]);
  assert.throws(() => countTestsByFile({ suites: [
    { specs: [{ file: "#comment.spec.ts", tests: [{}] }] },
  ] }), /Invalid Playwright test-list path/);
});

test("heavier files go to different shards; new files use test counts with stable tie-breaking", () => {
  const entries = [["d.spec.ts", 2], ["c.spec.ts", 2], ["b.spec.ts", 3], ["a.spec.ts", 2]];
  const rates = new Map([["a.spec.ts", 10]]);
  const shards = balanceSpecs(new Map(entries), 3, rates);
  assert.deepEqual(shards, [
    { files: ["a.spec.ts"], tests: 2, seconds: 20 },
    { files: ["b.spec.ts"], tests: 3, seconds: 10.5 },
    { files: ["c.spec.ts", "d.spec.ts"], tests: 4, seconds: 14 },
  ]);
  assert.deepEqual(balanceSpecs(new Map(entries.reverse()), 3, rates), shards);
  assert.throws(() => balanceSpecs(new Map(entries), 5, rates), /nonempty shards/);
});
