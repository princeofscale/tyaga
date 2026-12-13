/**
 * npm run build && node --import tsx scripts/bench-mobile.ts [dist/client] [second/dist/client]
 * Fresh browser context per observation, AB/BA for two builds. Synthetic data, no production calls.
 * Browser timings end one animation frame after the target is visible, not at a Playwright poll.
 */
import { chromium, type Browser } from "@playwright/test";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import { gzipSync } from "node:zlib";
import { DEFAULT_SETTINGS } from "../src/lib/model";
import { doneWorkout, nav, NOW } from "../tests/e2e/fixtures/round01";

const runs = Number(process.env.RUNS ?? 4);
const builds = process.argv.slice(2);
if (!builds.length) builds.push("dist/client");
if (!Number.isInteger(runs) || runs < 1 || builds.length > 2) throw Error("Use a positive RUNS and one or two builds.");
const options = { width: 390, height: 844, latencyMs: 50, bytesPerSecond: 1_000_000, cpu: 2 };
const history = Array.from({ length: 12 }, (_, i) =>
  doneWorkout("Занятие " + (i + 1), new Date(Date.UTC(2026, 10, 9 - i * 2)).toISOString().slice(0, 10),
    [["bench", 80 - i, 6, 3], ["squat", 110 - i, 5, 3], ["row", 70 - i, 8, 3]]));

// Serve only compiled assets and the entry point, precompressed so server CPU isn't measured.
async function serve(dir: string) {
  const files = new Map<string, { bytes: Buffer; type: string }>();
  const types = new Map([[".js", "text/javascript"], [".css", "text/css"], [".html", "text/html"], [".woff2", "font/woff2"], [".svg", "image/svg+xml"], [".webp", "image/webp"]]);
  for (const path of ["index.html", "favicon.svg", ...readdirSync(join(dir, "assets")).map(name => "assets/" + name)]) {
    const type = types.get(extname(path));
    if (type) files.set(path === "index.html" ? "/" : "/" + path, { type, bytes: gzipSync(readFileSync(join(dir, path))) });
  }
  const accountId = "bench-local";
  const api: Record<string, unknown> = {
    "/api/auth/session": { registered: true, profile: { id: accountId, email: "bench@example.test",
      displayName: "Саша", timeZone: "Europe/Saratov", bodyMassKg: null, revision: 1, createdAt: NOW.toISOString() } },
    "/api/product": { routines: [], favorites: [], customExercises: [] },
    "/api/data": { workouts: history, settings: { ...DEFAULT_SETTINGS, timeZone: "Europe/Saratov" } },
    "/api/bodyweight": { accountId, documents: [] },
    "/api/preferences": { accountId, preferences: null, updatedAt: null },
    "/api/nutrition": { accountId, state: null, updatedAt: null },
    "/api/nutrition/checkins": { accountId, checkins: [] },
    "/api/challenges": { accountId, challenges: [] },
    "/api/import/runs": { runs: [], pending: [] },
    "/api/friends/live": { room: null },
    "/api/friends": { me: { id: accountId, displayName: "Саша" }, friends: [], requests: [], feed: [], meetups: [], weekStart: "2026-11-09", today: "2026-11-10", serverTime: NOW.getTime() },
  };
  for (const [path, body] of Object.entries(api)) files.set(path, { bytes: gzipSync(JSON.stringify(body)), type: "application/json" });
  const server = createServer((req, res) => {
    const file = files.get((req.url ?? "").split("?")[0]);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": file.type, "Content-Encoding": "gzip", "Content-Length": file.bytes.length, "Cache-Control": "no-store" });
    res.end(file.bytes);
  });
  await new Promise<void>((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  return { baseURL: "http://127.0.0.1:" + address.port, server };
}

async function observe(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, locale: "ru-RU", timezoneId: "Europe/Saratov",
    isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: "block", reducedMotion: "reduce",
    viewport: { width: options.width, height: options.height } });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: options.cpu });
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: options.latencyMs,
      downloadThroughput: options.bytesPerSecond, uploadThroughput: options.bytesPerSecond });

    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { if (!r.ok() && /\/(api|assets)\//.test(r.url())) errors.push(r.url()); });
    // Only the wall date is fixed; retain native monotonic timing and animation frames.
    await page.addInitScript({ content: `{
      const RealDate = Date, fixed = ${NOW.getTime()};
      window.Date = new Proxy(RealDate, {
        apply: () => new RealDate(fixed).toString(),
        construct: (ctor, args) => Reflect.construct(ctor, args.length ? args : [fixed]),
        get: (ctor, key) => key === "now" ? () => fixed : Reflect.get(ctor, key),
      });
    }` });
    await page.addInitScript({ path: "scripts/bench-mobile-marks.js" });
    await page.goto("/");

    const marked = (name: string) => page.waitForFunction(key => performance.getEntriesByName(key).length > 0, name, { timeout: 30000 });
    await marked("today");
    await nav(page, "Прогресс").tap();
    await marked("chart");
    await nav(page, "Упражнения").tap();
    const search = page.getByRole("searchbox", { name: "Поиск упражнений" });
    await search.waitFor();
    if (await page.locator(".exlib-card").first().getAttribute("data-exercise-id") === "deadlift-bar") throw Error("Search target is already first");
    await search.fill("становая тяга со штангой");
    await marked("result");
    if (errors.length) throw Error(errors.join(", "));
    return await page.evaluate(() => {
      const marks = Object.fromEntries(performance.getEntriesByType("mark").map(e => [e.name, e.startTime]));
      const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        .filter(x => x.name.includes("/assets/") && x.startTime < marks.chart)
        .map(x => ({ file: x.name.split("/").pop(), start: Math.round(x.startTime), end: Math.round(x.responseEnd), gzip: x.encodedBodySize }));
      const chartFiles = resources.filter(x => x.start >= Math.round(marks.tap) && /\.(js|css)$/.test(x.file ?? ""));
      const lastResource = Math.max(marks.tap, ...chartFiles.map(x => x.end));
      return { chartJsCssBytes: chartFiles.reduce((sum, x) => sum + x.gzip, 0), chartJsCssEndMs: Math.round(lastResource - marks.tap),
        todayMs: Math.round(marks.today), chartMs: Math.round(marks.chart - marks.tap),
        searchMs: Math.round(marks.result - marks.query), tapMs: Math.round(marks.tap), resources };
    });
  } finally { await context.close(); }
}

const servers = await Promise.all(builds.map(serve));
const browser = await chromium.launch();
const samples = builds.map(() => [] as Awaited<ReturnType<typeof observe>>[]);
try {
  console.log(JSON.stringify({ options, builds, runs, chromium: browser.version() }));
  for (let i = 0; i < runs; i++) {
    const order = [...servers.keys()];
    if (i % 2) order.reverse();
    for (const index of order) {
      const sample = await observe(browser, servers[index].baseURL);
      samples[index].push(sample);
      console.log(JSON.stringify({ round: i + 1, index, ...sample }));
    }
  }
  const median = (series: number[]) => {
    const sorted = series.slice().sort((a, b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  };
  console.log(JSON.stringify({ medians: samples.map((series, index) => ({ build: builds[index],
    todayMs: median(series.map(x => x.todayMs)), chartMs: median(series.map(x => x.chartMs)),
    searchMs: median(series.map(x => x.searchMs)), chartJsCssBytes: median(series.map(x => x.chartJsCssBytes)),
    chartJsCssEndMs: median(series.map(x => x.chartJsCssEndMs)) })) }));
} finally {
  await browser.close();
  servers.forEach(({ server }) => server.close());
}
