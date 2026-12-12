import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const playwright = createRequire(import.meta.url).resolve("@playwright/test/cli");

// Scheduling estimates only, not deadlines. After removing startup, the
// non-critical shards in Checks #49006856580 usually spent 3–4s per test.
const defaultSecondsPerTest = 3.5;
const secondsPerTest = new Map([
  // Full room file was 366s before the readiness fix and split; the extracted
  // connectivity/failure cases contain fixed 12–15s observation windows.
  ["live-room-edits-and-swap-filters.spec.ts", 8],
  ["live-room-connection.spec.ts", 16],
  ["live-room-worker-failures.spec.ts", 17],
  // The original multi-tab file took 432s, including ~90s of Laid scenarios.
  // The smaller core file retains the long 20-race and stale-tab cases.
  ["multi-tab-draft-and-signout.spec.ts", 5.5],
  ["multi-tab-workout-controls.spec.ts", 4.5],
  ["laid-programs-and-restore.spec.ts", 4],
  // Laid duplications dominated the old shard 2 (355s across 64 tests).
  ["laid-dup-program.spec.ts", 5.5],
  // The only spec on old shard 7: 113s including ~11s startup.
  ["workout-cancel-undo.spec.ts", 3],
]);

export function countTestsByFile(report) {
  const counts = new Map();
  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      if (spec.tests.length === 0) continue;
      const { file } = spec;
      // Playwright's JSON and --test-list use paths relative to its rootDir.
      // Reject any filename the test-list format could silently misinterpret.
      if (
        !file || file.trim() !== file || isAbsolute(file) ||
        /[\r\n>›]/.test(file) || file.startsWith("#") || file.startsWith("[") || /:\d+$/.test(file)
      ) {
        throw new Error(`Invalid Playwright test-list path: ${JSON.stringify(file)}`);
      }
      counts.set(file, (counts.get(file) ?? 0) + spec.tests.length);
    }
    for (const child of suite.suites ?? []) visit(child);
  }
  for (const suite of report.suites) visit(suite);
  return counts;
}

export function balanceSpecs(counts, shardCount, rates = secondsPerTest) {
  if (!Number.isInteger(shardCount) || shardCount < 1 || shardCount > counts.size) {
    throw new Error(`Cannot distribute ${counts.size} Playwright files over ${shardCount} nonempty shards`);
  }
  const specs = Array.from(counts, ([file, testCount]) => ({
    file, testCount, seconds: testCount * (rates.get(file) ?? defaultSecondsPerTest),
  }));
  specs.sort((a, b) => b.seconds - a.seconds || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const shards = Array.from({ length: shardCount }, () => ({ files: [], tests: 0, seconds: 0 }));
  for (const { file, testCount, seconds } of specs) {
    // Largest-first greedy: put each whole file into the least-loaded shard.
    const lightest = shards.reduce((a, b) => b.seconds < a.seconds ? b : a);
    lightest.files.push(file);
    lightest.tests += testCount;
    lightest.seconds += seconds;
  }
  return shards;
}

function runPlaywright(args, capture = false) {
  const result = spawnSync(process.execPath, [playwright, "test", ...args], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });
  if (result.error) throw result.error;
  if (result.signal) throw new Error(`Playwright terminated by ${result.signal}`);
  return result;
}

function main([index, total, mode, ...extra]) {
  const shard = Number(index);
  const shardCount = Number(total);
  if (!Number.isInteger(shard) || !Number.isInteger(shardCount) ||
      shard < 1 || shard > shardCount || (mode !== undefined && mode !== "--list") || extra.length) {
    throw new Error("Usage: node scripts/e2e-shard.mjs <index> <total> [--list]");
  }

  const inventory = runPlaywright(["--list", "--reporter=json"], true);
  if (inventory.status !== 0) {
    process.stderr.write(inventory.stdout);
    return inventory.status;
  }
  const report = JSON.parse(inventory.stdout);
  const counts = countTestsByFile(report);
  const discovered = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  if (discovered !== report.stats.skipped) throw new Error("Playwright test inventory count mismatch");
  const { files, tests, seconds } = balanceSpecs(counts, shardCount)[shard - 1];
  console.error(`E2E shard ${shard}/${shardCount}: ${files.length} files, ${tests} tests (~${Math.round(seconds)}s estimated)`);

  const directory = mkdtempSync(join(tmpdir(), "tyaga-e2e-shard-"));
  try {
    const testList = join(directory, "tests.txt");
    writeFileSync(testList, files.join("\n") + "\n");
    return runPlaywright(["--test-list", testList, ...(mode ? ["--list", "--reporter=json"] : [])]).status;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
