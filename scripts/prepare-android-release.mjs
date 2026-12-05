// Plans the next Android version in the runner, packages a verified APK, and
// checks a fully uploaded draft immediately before release promotion.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const GRADLE_PATH = "android/app/build.gradle";
const APK_DIR = "android/app/build/outputs/apk/release";
const APK = "tyaga.apk";
const METADATA = "app-version.json";
const NOTES = "release-notes.md";
const APP_ID = "app.tyaga.journal";
const MAX_VERSION_CODE = 2_100_000_000;
const GRADLE_CODE = /^([ \t]*)versionCode[ \t]+(\d+)\b/m;
const MARKER = /<!--\s*tyaga-release:(\{[\s\S]*?\})\s*-->/;
const SHA256 = /^[\da-f]{64}$/i;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readText = (path) => readFileSync(path, "utf8");
const readJson = (path) => JSON.parse(readText(path));

function isVersionCode(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_VERSION_CODE;
}

function gradleVersion(gradle) {
  const versionCode = Number(gradle.match(GRADLE_CODE)?.[2]);
  const versionName = gradle.match(/^[ \t]*versionName[ \t]+"([A-Za-z0-9][A-Za-z0-9.+_-]{0,39})"/m)?.[1];
  if (!isVersionCode(versionCode) || !versionName) {
    throw new Error(`Could not read a valid versionCode and versionName from ${GRADLE_PATH}.`);
  }
  return { versionCode, versionName };
}

function readReleases(path) {
  // gh api --paginate --slurp produces an array of pages, including [ [] ] for an empty repo.
  const pages = readJson(path);
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
    throw new Error("Expected paginated GitHub releases; refusing to guess the previous versionCode.");
  }
  const releases = pages.flat();
  if (releases.some((r) => typeof r?.draft !== "boolean" || typeof r.tag_name !== "string" || !Array.isArray(r.assets))) {
    throw new Error("Invalid release data from GitHub; refusing to guess the previous versionCode.");
  }
  return releases;
}

function highestPublishedCode(releases) {
  let highest = 0;
  for (const release of releases) {
    if (release.draft) continue;
    // Published prereleases can be installed too, so count them for the version floor.
    const apks = release.assets.filter((asset) => /\.apk$/i.test(asset?.name) && asset.state !== "starter");
    if (!apks.length) continue;

    const body = typeof release.body === "string" ? release.body : "";
    const marker = body.match(MARKER);
    const codes = [];
    if (marker) codes.push(JSON.parse(marker[1])?.versionCode);
    const hints = [
      release.tag_name.match(/\+(\d+)$/)?.[1],
      body.match(/\bversionCode\s*[:=]\s*(\d+)\b/i)?.[1],
      ...apks.map((apk) => apk.name.match(/(?:^|[-_+])vc(\d+)(?:\D|$)/i)?.[1]),
    ];
    for (const hint of hints) if (hint !== undefined) codes.push(Number(hint));
    if (!codes.length || !codes.every(isVersionCode)) {
      throw new Error(`Published APK release ${JSON.stringify(release.tag_name)} has no reliable versionCode. Verify its APK manifest and add the versionCode to that release before retrying.`);
    }
    highest = Math.max(highest, ...codes);
  }
  return highest;
}

function plan(releasesPath, commitCount, runId, runAttempt) {
  if (!/^[1-9]\d*$/.test(runId ?? "") || !/^[1-9]\d*$/.test(runAttempt ?? "")) {
    throw new Error("GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT are required to make a unique release tag.");
  }
  if (!isVersionCode(Number(commitCount))) throw new Error("Expected a valid commit count from the full checkout.");
  const gradle = readText(GRADLE_PATH);
  const { versionCode: base, versionName } = gradleVersion(gradle);
  // Older manual builds could use the commit count. It is a floor, not the allocator.
  const versionCode = Math.max(base, highestPublishedCode(readReleases(releasesPath)), Number(commitCount)) + 1;
  if (!isVersionCode(versionCode)) throw new Error("Android versionCode limit reached.");
  const tag = `android-${runId}.${runAttempt}+${versionCode}`;
  // This is the ephemeral checkout only. Set the code before Vite embeds it and Gradle builds the APK.
  writeFileSync(GRADLE_PATH, gradle.replace(GRADLE_CODE, `$1versionCode ${versionCode}`));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\nversion_code=${versionCode}\nversion_name=${versionName}\n`);
  }
  console.log(`Planned ${tag}: Android ${versionName} (${versionCode}).`);
}

function verifyPlannedCode(tag, versionCode) {
  const planned = tag.match(/^android-[1-9]\d*\.[1-9]\d*\+([1-9]\d*)$/)?.[1];
  if (Number(planned) !== versionCode) throw new Error("Actual APK versionCode does not match the allocated release tag.");
}

function packageApk({ badging, signature, tag, "out-dir": outDir }) {
  const pin = process.env.TYAGA_SIGNING_CERT_SHA256?.trim().replaceAll(":", "");
  if (!pin || !SHA256.test(pin)) {
    throw new Error("TYAGA_SIGNING_CERT_SHA256 must contain the original stable signing certificate's SHA-256 digest.");
  }
  const report = readText(signature);
  const signers = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest:[ \t]*([a-f0-9]{64})[ \t]*\r?$/gim)];
  if (signers.length !== 1 || signers[0][1].toLowerCase() !== pin.toLowerCase() || /\bCN\s*=\s*Android Debug\b/i.test(report)) {
    throw new Error("Built APK is not signed by the original stable signing certificate.");
  }

  const { versionCode, versionName } = gradleVersion(readText(GRADLE_PATH));
  verifyPlannedCode(tag, versionCode);
  const manifest = readText(badging);
  const header = manifest.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  if (!header || header[1] !== APP_ID || Number(header[2]) !== versionCode || header[3] !== versionName || /^application-debuggable\b/m.test(manifest)) {
    throw new Error("APK manifest must match the planned package, versionCode and versionName, and must not be debuggable.");
  }
  const metadata = readJson(join(APK_DIR, "output-metadata.json"));
  const output = metadata.elements?.[0];
  if (metadata.applicationId !== APP_ID || metadata.variantName !== "release" || metadata.elements?.length !== 1 ||
    output?.outputFile !== "app-release.apk" || output.versionCode !== versionCode || output.versionName !== versionName) {
    throw new Error("Gradle release output metadata does not match the verified APK manifest.");
  }

  const apk = readFileSync(join(APK_DIR, "app-release.apk"));
  if (!apk.length) throw new Error("Release APK is empty.");
  const release = { versionCode, versionName, sha256: sha256(apk) };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, APK), apk);
  writeFileSync(join(outDir, METADATA), JSON.stringify(release, null, 2) + "\n");
  writeFileSync(join(outDir, NOTES), `Подписанная сборка Android APK.\n\n<!-- tyaga-release:${JSON.stringify(release)} -->\n`);
  console.log(`Packaged signed Android ${versionName} (${versionCode}).`);
}

function checkDraft({ releases: releasesPath, tag, commit, "out-dir": outDir }) {
  const releases = readReleases(releasesPath);
  const apk = readFileSync(join(outDir, APK));
  const metadata = readFileSync(join(outDir, METADATA));
  const release = JSON.parse(metadata.toString("utf8"));
  const { versionCode, versionName } = gradleVersion(readText(GRADLE_PATH));
  verifyPlannedCode(tag, versionCode);
  if (release.versionCode !== versionCode || release.versionName !== versionName || release.sha256 !== sha256(apk)) {
    throw new Error("Packaged APK or metadata no longer matches the planned release.");
  }
  if (highestPublishedCode(releases) >= versionCode) {
    throw new Error("Another published APK already uses this or a higher versionCode. Rerun to allocate a new version.");
  }

  const matches = releases.filter((r) => r.tag_name === tag);
  const draft = matches[0];
  if (matches.length !== 1 || !draft.draft || draft.prerelease !== false || draft.target_commitish !== commit ||
    draft.body?.trim() !== readText(join(outDir, NOTES)).trim()) {
    throw new Error("GitHub draft does not match the planned tag, target commit, or release notes.");
  }
  const expected = new Map([[APK, [`sha256:${release.sha256}`, apk.length]], [METADATA, [`sha256:${sha256(metadata)}`, metadata.length]]]);
  if (draft.assets.length !== expected.size || !draft.assets.every((asset) => {
    const entry = expected.get(asset.name);
    if (!entry || asset.state !== "uploaded" || asset.digest !== entry[0] || asset.size !== entry[1]) return false;
    expected.delete(asset.name);
    return true;
  })) {
    throw new Error("GitHub draft is missing an uploaded APK or metadata asset with the expected SHA-256 and size.");
  }
  console.log(`Draft ${tag} verified and ready for promotion.`);
}

function main([command, ...args]) {
  const options = {
    plan: ["releases", "commit-count"],
    package: ["badging", "signature", "tag", "out-dir"],
    "check-draft": ["releases", "tag", "commit", "out-dir"],
  };
  if (!Object.hasOwn(options, command)) throw new Error("Expected plan, package or check-draft.");
  const flags = options[command];
  const { values } = parseArgs({ args, options: Object.fromEntries(flags.map((flag) => [flag, { type: "string" }])) });
  for (const flag of flags) if (!values[flag]) throw new Error(`Missing --${flag}.`);

  if (command === "plan") plan(values.releases, values["commit-count"], process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT);
  if (command === "package") packageApk(values);
  if (command === "check-draft") checkDraft(values);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`Android release: ${error.message}`);
  process.exitCode = 1;
}
