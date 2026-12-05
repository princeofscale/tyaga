import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { findUpdate, installUpdate, watchForUpdate, type InstallableRelease } from "../src/device/appUpdate";
import {
  parseRelease,
  newerRelease,
  parseGitHubRelease,
  newerGitHubRelease,
} from "../src/device/release";

test("a published release record is parsed, and anything else is not a release", () => {
  assert.deepEqual(parseRelease({ versionCode: 3, versionName: "1.2" }), {
    versionCode: 3,
    versionName: "1.2",
  });
  assert.deepEqual(parseRelease({ versionCode: 4 }), {
    versionCode: 4,
    versionName: "",
  });
  for (const broken of [
    null,
    undefined,
    "1.2",
    42,
    [],
    {},
    { versionCode: "3" },
    { versionCode: 3.5 },
    { versionCode: 0 },
  ])
    assert.equal(parseRelease(broken), null, JSON.stringify(broken));
});

test("the banner appears only for a newer build, never for the same or an older one", () => {
  assert.equal(newerRelease({ versionCode: 4, versionName: "1.3" }, 3)?.versionCode, 4);
  assert.equal(newerRelease({ versionCode: 3, versionName: "1.2" }, 3), null);
  assert.equal(newerRelease({ versionCode: 2, versionName: "1.1" }, 3), null);
  assert.equal(newerRelease({ versionCode: 4 }, 3)?.versionName, "");
  // A missing file answers 200 with the site shell: not a release, no banner.
  assert.equal(newerRelease("<html>", 3), null);
  assert.equal(newerRelease(null, 3), null);
});

test("the version the app compares against is read from the Android build itself", () => {
  const gradle = readFileSync(
    new URL("../android/app/build.gradle", import.meta.url),
    "utf8",
  );
  const versionCode = Number(gradle.match(/versionCode (\d+)/)![1]);
  const versionName = gradle.match(/versionName "([^"]+)"/)![1];
  const published = parseRelease({ versionCode, versionName });
  assert.equal(published?.versionCode, versionCode);
  // Its own version is never an update, and the app cannot compare nothing.
  assert.equal(newerRelease(published, versionCode), null);
  assert.ok(newerRelease({ versionCode: versionCode + 1 }, versionCode));
});

test("GitHub Releases payload is parsed with marker, digest, and APK asset selection", () => {
  const hash = "a".repeat(64);
  const digestHash = "b".repeat(64);
  const apkUrl = "https://github.com/princeofscale/tyaga/releases/download/v1.6.0/tyaga.apk";
  const payload = {
    tag_name: "v1.6.0",
    draft: false,
    prerelease: false,
    body: `Обновление\n<!-- tyaga-release:${JSON.stringify({ versionCode: 250, versionName: "1.6.0", sha256: hash })} -->`,
    assets: [
      {
        name: "app-version.json",
        state: "uploaded",
        browser_download_url: "https://github.com/princeofscale/tyaga/releases/download/v1.6.0/app-version.json",
      },
      {
        name: "tyaga-extra.apk",
        state: "uploaded",
        digest: `sha256:${digestHash}`,
        browser_download_url: "https://github.com/princeofscale/tyaga/releases/download/v1.6.0/tyaga-extra.apk",
      },
      {
        name: "tyaga.apk",
        state: "uploaded",
        digest: `sha256:${digestHash}`,
        browser_download_url: apkUrl,
      },
    ],
  };

  assert.deepEqual(parseGitHubRelease(payload), {
    versionCode: 250,
    versionName: "1.6.0",
    sha256: hash,
    downloadUrl: apkUrl,
  });

  // Uses GitHub's native asset.digest when sha256 is absent from marker.
  assert.deepEqual(
    parseGitHubRelease({
      ...payload,
      body: '<!-- tyaga-release:{"versionCode":251,"versionName":"1.6.1"} -->',
    }),
    {
      versionCode: 251,
      versionName: "1.6.1",
      sha256: digestHash,
      downloadUrl: apkUrl,
    },
  );

  // Fallback parsing when marker is omitted (tag +digest).
  assert.deepEqual(
    parseGitHubRelease({
      tag_name: "v1.7.0+260",
      body: "",
      assets: [{ name: "tyaga.apk", state: "uploaded", digest: `sha256:${digestHash}`, browser_download_url: apkUrl }],
    }),
    {
      versionCode: 260,
      versionName: "1.7.0",
      sha256: digestHash,
      downloadUrl: apkUrl,
    },
  );

  assert.equal(newerGitHubRelease(payload, 249)?.versionCode, 250);
  assert.equal(newerGitHubRelease(payload, 250), null);
});

test("GitHub Releases ignores drafts, prereleases, uploading assets, and non-HTTPS URLs", () => {
  const apkUrl = "https://github.com/princeofscale/tyaga/releases/download/v1.6.0/tyaga.apk";
  const body = '<!-- tyaga-release:{"versionCode":250,"versionName":"1.6.0"} -->';
  assert.equal(
    parseGitHubRelease({
      draft: true,
      tag_name: "v1.6.0",
      body,
      assets: [{ name: "tyaga.apk", state: "uploaded", browser_download_url: apkUrl }],
    }),
    null,
  );
  assert.equal(
    parseGitHubRelease({
      prerelease: true,
      tag_name: "v1.6.0",
      body,
      assets: [{ name: "tyaga.apk", state: "uploaded", browser_download_url: apkUrl }],
    }),
    null,
  );
  assert.equal(
    parseGitHubRelease({
      tag_name: "v1.6.0",
      body,
      assets: [{ name: "tyaga.apk", state: "uploading", browser_download_url: apkUrl }],
    }),
    null,
  );
  assert.equal(
    parseGitHubRelease({
      tag_name: "v1.6.0",
      body,
      assets: [{ name: "tyaga.apk", state: "uploaded", browser_download_url: "http://example.com/tyaga.apk" }],
    }),
    null,
  );
  assert.equal(parseGitHubRelease({ tag_name: "v1.6.0", body, assets: [] }), null);
});

const apkUrl = "https://github.com/princeofscale/tyaga/releases/download/v1.6.0/tyaga.apk";
const checksum = "a".repeat(64);
const publishedApk = (code: number, sha256?: string) => ({
  tag_name: `v1.6.0+${code}`,
  body: `<!-- tyaga-release:${JSON.stringify({ versionCode: code, versionName: "1.6.0", sha256 })} -->`,
  assets: [{ name: "tyaga.apk", state: "uploaded", browser_download_url: apkUrl }],
});

test("the Android notice uses the newest installable release, not a website-only, draft or unchecked APK", async () => {
  const fetcher: typeof fetch = async () => Response.json([
    { tag_name: "v1.8.0", assets: [] },
    publishedApk(280),
    { ...publishedApk(270, checksum), draft: true },
    { ...publishedApk(265, checksum), prerelease: true },
    publishedApk(260, checksum),
    publishedApk(250, checksum),
  ]);
  assert.deepEqual(await findUpdate({ currentCode: 255, cloudUrl: "", fetcher }), {
    versionCode: 260, versionName: "1.6.0", sha256: checksum, downloadUrl: apkUrl,
  });
  assert.equal(await findUpdate({ currentCode: 260, cloudUrl: "", fetcher }), null);
});

test("the APK check compares both channels and retries a network failure", async () => {
  const cloudUrl = "https://tyaga.example";
  const fetcher: typeof fetch = async (input) => String(input).startsWith(cloudUrl)
    ? Response.json({ versionCode: 270, versionName: "1.7.0", sha256: checksum })
    : Response.json([publishedApk(260, checksum)]);
  assert.deepEqual(await findUpdate({ currentCode: 260, cloudUrl, fetcher }), {
    versionCode: 270, versionName: "1.7.0", sha256: checksum, downloadUrl: `${cloudUrl}/tyaga.apk`,
  });

  const noApk: typeof fetch = async (input) => String(input).startsWith(cloudUrl)
    ? new Response("<title>Тяга</title>", { headers: { "content-type": "text/html" } })
    : new Response(null, { status: 404 });
  assert.equal(await findUpdate({ currentCode: 1, cloudUrl, fetcher: noApk }), null);
  await assert.rejects(findUpdate({ currentCode: 1, cloudUrl: "", fetcher: async () => {
    throw new Error("offline");
  } }), /offline/);
});

test("the APK check wakes up on reconnection, skips hidden screens and polls while open", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 });
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const browser = Object.assign(new EventTarget(), { navigator: { onLine: false } });
  const release = { versionCode: 270, versionName: "1.7.0", sha256: checksum, downloadUrl: apkUrl };
  const updates: Array<InstallableRelease | null> = [];
  let requests = 0;
  const tick = () => new Promise<void>((done) => setImmediate(done));
  const stop = watchForUpdate((next) => updates.push(next), async () => {
    requests++;
    return release;
  }, page, browser);
  try {
    assert.equal(requests, 0);
    browser.navigator.onLine = true;
    browser.dispatchEvent(new Event("online"));
    page.dispatchEvent(new Event("visibilitychange"));
    await tick();
    assert.equal(requests, 1);
    assert.deepEqual(updates, [release]);

    page.visibilityState = "hidden";
    context.mock.timers.tick(15 * 60_000);
    assert.equal(requests, 1);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await tick();
    assert.equal(requests, 2);
    context.mock.timers.tick(15 * 60_000);
    await tick();
    assert.equal(requests, 3);
  } finally {
    stop();
  }
  browser.dispatchEvent(new Event("online"));
  assert.equal(requests, 3);
});

test("only a verified APK reaches Android and it remains readable after handoff", async () => {
  const content = Buffer.from("test APK bytes");
  const sha256 = createHash("sha256").update(content).digest("hex");
  const calls: string[] = [];
  const io = {
    files: {
      async addListener() { return { async remove() { calls.push("unsubscribe"); } }; },
      async downloadFile() { calls.push("download"); return { path: "file:///cache/tyaga-update.apk" }; },
      async readFile() { calls.push("read"); return { data: content.toString("base64") }; },
      async deleteFile() { calls.push("delete"); },
    },
    installer: { async install({ path }: { path: string }) { calls.push(`install ${path}`); } },
  };
  const release = { versionCode: 270, versionName: "1.7.0", sha256, downloadUrl: apkUrl };
  await installUpdate(release, () => {}, io);
  assert.deepEqual(calls, ["download", "read", "install file:///cache/tyaga-update.apk", "unsubscribe"]);
  calls.length = 0;
  await assert.rejects(installUpdate({ ...release, sha256: "0".repeat(64) }, () => {}, io), /Контрольная сумма/);
  assert.deepEqual(calls, ["download", "read", "unsubscribe", "delete"]);
});
