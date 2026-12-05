import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGitHubRelease } from "../src/device/release";

const script = fileURLToPath(new URL("../scripts/prepare-android-release.mjs", import.meta.url));
const gradlePath = "android/app/build.gradle";
const apkDir = "android/app/build/outputs/apk/release";
const outDir = "artifacts/release";
const appId = "app.tyaga.journal";
const versionName = "1.5.0";
const signer = "ab".repeat(32);
const commit = "c".repeat(40);
const marker = (code: number) => `<!-- tyaga-release:${JSON.stringify({ versionCode: code })} -->`;
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function fixture(t: TestContext, base = 4) {
  const cwd = mkdtempSync(join(tmpdir(), "tyaga-apk-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (file: string, value: string | Buffer) => writeFileSync(join(cwd, file), value);
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const json = (file: string, value: unknown) => write(file, JSON.stringify(value));
  const run = (args: string[], env: Record<string, string> = {}) => {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GITHUB_RUN_ID: "12345", GITHUB_RUN_ATTEMPT: "1", GITHUB_OUTPUT: join(cwd, "outputs"), TYAGA_SIGNING_CERT_SHA256: signer, ...env },
    });
    if (result.error) throw result.error;
    return result;
  };
  const resetVersion = (code: number) => write(gradlePath, `android {\r\n    defaultConfig {\r\n        versionCode ${code}\r\n        versionName "${versionName}"\r\n    }\r\n}\r\n`);
  const getCode = () => Number(read(gradlePath).match(/versionCode (\d+)/)?.[1]);
  const plan = (pages: unknown, attempt = "1", commitCount = "1") => {
    json("releases.json", pages);
    return run(["plan", "--releases", "releases.json", "--commit-count", commitCount], { GITHUB_RUN_ATTEMPT: attempt });
  };
  const setManifest = (code: number, extra = "") => write("badging", `package: name='${appId}' versionCode='${code}' versionName='${versionName}'\n${extra}`);
  const setSigningReport = (fingerprint: string, dn = "CN=Tyaga") => write("signature", `Signer #1 certificate DN: ${dn}\nSigner #1 certificate SHA-256 digest: ${fingerprint}\n`);
  const setApk = (code: number) => {
    const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01, 0x02]);
    write(`${apkDir}/app-release.apk`, bytes);
    json(`${apkDir}/output-metadata.json`, { applicationId: appId, variantName: "release", elements: [{ outputFile: "app-release.apk", versionCode: code, versionName }] });
    setSigningReport(signer);
    setManifest(code);
    return bytes;
  };
  const pack = (env: Record<string, string> = {}) => run(["package", "--badging", "badging", "--signature", "signature", "--tag", `android-12345.1+${base}`, "--out-dir", outDir], env);
  const hasPackage = () => existsSync(join(cwd, outDir, "tyaga.apk"));
  mkdirSync(join(cwd, apkDir), { recursive: true });
  resetVersion(base);
  return { write, read, json, run, resetVersion, getCode, plan, setManifest, setSigningReport, setApk, pack, hasPackage };
}

const apkAsset = { name: "tyaga.apk", state: "uploaded" };

// Planning only mutates a fixture checkout and consumes supplied release pages.
test("Android release allocates above the Gradle baseline, legacy checkout count and every published APK page", (t) => {
  const f = fixture(t);
  let result = f.plan([[]], "1", "11");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.getCode(), 12);
  assert.match(f.read("outputs"), /^tag=android-12345\.1\+12\nversion_code=12\nversion_name=1\.5\.0\n/);

  const firstRelease = { draft: false, tag_name: "v1.5.0+25", assets: [apkAsset], body: marker(25) };
  const maxRelease = { draft: false, prerelease: true, tag_name: "v1.5.0-beta", assets: [{ ...apkAsset, name: "tyaga-vc52.apk" }] };
  f.resetVersion(4); // force-pushed/re-run checkout can have an older Gradle code again
  result = f.plan([[firstRelease, { draft: true, tag_name: "draft", assets: [apkAsset], body: marker(99) }], [maxRelease]], "2");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.getCode(), 53);
  assert.match(f.read("outputs"), /tag=android-12345\.2\+53/);

  f.resetVersion(100);
  result = f.plan([[maxRelease]], "3");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.getCode(), 101);
  assert.match(f.read(gradlePath), /versionName "1\.5\.0"\r?\n/);
});

test("version planning fails closed on unknown published APK versions and overflow", (t) => {
  const f = fixture(t);
  const unversioned = { draft: false, tag_name: "manual-apk", assets: [apkAsset] };
  assert.match(f.plan([[unversioned]]).stderr, /manual-apk.*no reliable versionCode/);
  assert.match(f.plan([]).stderr, /Expected paginated GitHub releases/);
  assert.match(f.plan([[{ ...unversioned, body: marker(2_100_000_000) }]]).stderr, /versionCode limit/);
  assert.equal(f.getCode(), 4);
});

test("packages the verified APK with matching metadata and the client release marker", (t) => {
  const f = fixture(t, 52);
  const apk = f.setApk(52);
  const colonPin = signer.toUpperCase().match(/../g)!.join(":");
  const result = f.pack({ TYAGA_SIGNING_CERT_SHA256: colonPin });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.hasPackage(), true);
  const meta = { versionCode: 52, versionName, sha256: sha256(apk) };
  assert.deepEqual(JSON.parse(f.read(`${outDir}/app-version.json`)), meta);
  const downloadUrl = "https://github.com/princeofscale/tyaga/releases/download/android-12345.1%2B52/tyaga.apk";
  assert.deepEqual(parseGitHubRelease({
    draft: false,
    prerelease: false,
    tag_name: "android-12345.1+52",
    body: f.read(`${outDir}/release-notes.md`),
    assets: [{ ...apkAsset, digest: `sha256:${meta.sha256}`, browser_download_url: downloadUrl }],
  }), { ...meta, downloadUrl });
});

test("rejects an absent/wrong signer, debug certificate or manifest, and a mismatched versionCode", (t) => {
  const f = fixture(t, 5);
  f.setApk(5);
  assert.match(f.pack({ TYAGA_SIGNING_CERT_SHA256: "" }).stderr, /TYAGA_SIGNING_CERT_SHA256/);
  f.setSigningReport("cd".repeat(32));
  assert.match(f.pack().stderr, /not signed by the original/);
  f.setSigningReport(signer, "CN=Android Debug,O=Android,C=US");
  assert.match(f.pack().stderr, /not signed by the original/);
  f.setSigningReport(signer);
  f.setManifest(5, "application-debuggable\n");
  assert.match(f.pack().stderr, /must not be debuggable/);
  f.setManifest(4);
  assert.match(f.pack().stderr, /must match the planned/);
  f.resetVersion(4);
  f.setApk(4);
  assert.match(f.pack().stderr, /does not match the allocated release tag/);
  assert.equal(f.hasPackage(), false);
});

test("promotes only an intact draft for the intended commit and rechecks the published floor", (t) => {
  const f = fixture(t, 53);
  const apk = f.setApk(53);
  const packed = f.pack();
  assert.equal(packed.status, 0, packed.stderr);
  const tag = "android-12345.1+53";
  const loaded = (name: string, buffer: Buffer) => ({ name, state: "uploaded", size: buffer.length, digest: `sha256:${sha256(buffer)}` });
  const draft = {
    draft: true,
    prerelease: false,
    tag_name: tag,
    target_commitish: commit,
    body: f.read(`${outDir}/release-notes.md`),
    assets: [loaded("tyaga.apk", apk), loaded("app-version.json", Buffer.from(f.read(`${outDir}/app-version.json`)))],
  };
  const check = (pages: unknown) => {
    f.json("releases.json", pages);
    return f.run(["check-draft", "--releases", "releases.json", "--tag", tag, "--commit", commit, "--out-dir", outDir]);
  };
  const valid = check([[draft]]);
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(check([[{ ...draft, target_commitish: "d".repeat(40) }]]).stderr, /does not match.*target commit/);
  assert.match(check([[{ ...draft, assets: draft.assets.slice(0, 1) }]]).stderr, /missing an uploaded APK or metadata/);
  assert.match(check([[{ ...draft, assets: [draft.assets[0], { ...draft.assets[1], digest: "sha256:wrong" }] }]]).stderr, /expected SHA-256/);
  assert.match(check([[draft], [{ draft: false, tag_name: "v1.5.0+53", assets: [apkAsset] }]]).stderr, /already uses this or a higher versionCode/);
});

test("workflow serializes releases on main and gates promotion behind signing, upload and freshness", () => {
  const yaml = readFileSync(new URL("../.github/workflows/android-release.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.match(yaml, /^on:\n(?: {2}# .*\n)* {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:/m);
  assert.match(yaml, /^concurrency:\n {2}group: tyaga-android-stable\n {2}cancel-in-progress: false/m);
  assert.match(yaml, /if: github\.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(yaml, /^ {2}release:|assembleDebug|--clobber|deploy:cloud|d1 migrations/m);
  const stages = ["plan --releases", "npm run build:android", "assembleRelease", "verify --print-certs", "dump badging", "gh release create", "--draft --latest=false", "check-draft", 'main_sha=$(gh api', "gh release edit"];
  let index = 0;
  for (const stage of stages) {
    index = yaml.indexOf(stage, index);
    assert.notEqual(index, -1, stage);
    index += stage.length;
  }
  assert.match(yaml, /gh release edit "\$TAG" --draft=false --latest=true/);
});
