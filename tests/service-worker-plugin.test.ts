import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Script } from "node:vm";
import { buildServiceWorkerSource, computeBundleVersion } from "../scripts/serviceWorkerPlugin";

test("computeBundleVersion changes when un-hashed file contents change", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "tyaga-sw-"));
  try {
    writeFileSync(path.join(dir, "manifest.webmanifest"), '{"name":"v1"}');
    writeFileSync(path.join(dir, "index.html"), "<html>v1</html>");
    const v1 = computeBundleVersion(dir, ["manifest.webmanifest", "index.html"]);

    writeFileSync(path.join(dir, "manifest.webmanifest"), '{"name":"v2"}');
    const v2 = computeBundleVersion(dir, ["manifest.webmanifest", "index.html"]);

    assert.notEqual(v1, v2, "modifying un-hashed manifest content must produce a new SW version");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("generated service worker never self-activates, uses non-atomic precache, guards HTML fallback, and caps catalog cache", () => {
  const sw = buildServiceWorkerSource("abc123def456", ["/", "/manifest.webmanifest", "/assets/index.js"]);
  const installBlock = sw.slice(sw.indexOf('self.addEventListener("install"'), sw.indexOf('self.addEventListener("activate"'));
  assert.doesNotMatch(installBlock, /self\.skipWaiting\(/, "install must not force skipWaiting and break lazy chunks in open tabs");
  assert.match(
    sw,
    /addEventListener\("message"[\s\S]*SKIP_WAITING"[\s\S]*skipWaiting\(\)/,
    "skipWaiting must stay behind the explicit user-triggered SKIP_WAITING message",
  );
  assert.match(sw, /Promise\.allSettled\(/, "precache must tolerate single file failure");
  assert.match(sw, /isHtmlFallback/, "assetFirst must refuse caching HTML SPA fallback under /assets/");
  assert.match(sw, /event\.waitUntil\(network\)/, "catalog SWR must keep SW alive while revalidating");
  assert.match(sw, /MAX_CATALOG_ENTRIES/, "catalog cache must be bounded");
});

test("an HTML fallback is never used in place of a bundled asset during install or after an upgrade", async () => {
  const origin = "https://tyaga.test";
  const asset = "/assets/main.js";
  const css = "/assets/index.css";
  const cached = new Map<string, Response>();
  const listeners = new Map<string, (event: unknown) => void>();
  const html = () => new Response("<html/>", { headers: { "Content-Type": "Text/HTML; charset=utf-8" } });
  const pathname = (key: string | Request) => new URL(typeof key === "string" ? key : key.url, origin).pathname;
  let bundleAvailable = false;
  new Script(buildServiceWorkerSource("test", ["/", asset, css])).runInNewContext({
    URL,
    Request: class extends Request {
      constructor(url: string, init?: RequestInit) { super(new URL(url, origin), init); }
    },
    self: {
      location: { origin },
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    },
    caches: {
      open: async () => ({
        put: async (key: string | Request, response: Response) => { cached.set(pathname(key), response); },
        match: async (key: string | Request) => cached.get(pathname(key))?.clone(),
      }),
    },
    fetch: async (request: Request) => {
      if (pathname(request) === css) return new Response("body {}", { headers: { "Content-Type": "text/css" } });
      if (pathname(request) === asset && bundleAvailable) {
        return new Response("export {}", { headers: { "Content-Type": "text/javascript" } });
      }
      return html();
    },
  });
  const pending: Promise<unknown>[] = [];
  const waitUntil = (work: Promise<unknown>) => pending.push(work);
  listeners.get("install")!({ waitUntil });
  await Promise.all(pending);
  assert.ok(cached.has("/") && cached.has(css), "precache still installs the shell and valid assets");
  assert.equal(cached.has(asset), false, "SPA fallback is not a script");

  // A previous worker may have stored HTML under this URL before the upgrade.
  cached.set(asset, html());
  bundleAvailable = true;
  let response!: Promise<Response>;
  listeners.get("fetch")!({
    request: new Request(origin + asset),
    waitUntil,
    respondWith: (work: Promise<Response>) => { response = work; },
  });
  assert.equal(await (await response).text(), "export {}");
  await Promise.all(pending);
  assert.equal(await cached.get(asset)?.text(), "export {}");
});
