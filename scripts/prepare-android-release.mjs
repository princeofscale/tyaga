// Prepares Android versionCode/versionName before a CI release build (`--bump`)
// and packages the built APK with app-version.json + release marker (`--package`).
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const GRADLE_PATH = "android/app/build.gradle";

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function parseGradleVersion(content) {
  const codeMatch = content.match(/versionCode\s+(\d+)/);
  const nameMatch = content.match(/versionName\s+"([^"]+)"/);
  if (!codeMatch || !nameMatch) {
    throw new Error(`Could not parse versionCode/versionName in ${GRADLE_PATH}`);
  }
  return {
    versionCode: Number(codeMatch[1]),
    versionName: nameMatch[1],
  };
}

function deriveVersionName(tag, fallback) {
  if (!tag) return fallback;
  const cleaned = tag.trim().replace(/^v/i, "").split("+")[0];
  return cleaned && !/["\\]/.test(cleaned) ? cleaned.slice(0, 40) : fallback;
}

function commitCount() {
  try {
    const out = execSync("git rev-list --count HEAD", { encoding: "utf8" }).trim();
    const n = Number(out);
    return Number.isInteger(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}

if (hasFlag("--bump")) {
  const tag = readArg("--tag");
  const explicitCode = readArg("--version-code");
  const gradle = readFileSync(GRADLE_PATH, "utf8");
  const current = parseGradleVersion(gradle);

  const requestedCode = explicitCode ? Number(explicitCode) : commitCount();
  if (!Number.isInteger(requestedCode) || requestedCode < 1) {
    throw new Error(`Invalid versionCode: ${explicitCode}`);
  }
  const nextCode = Math.max(current.versionCode, requestedCode);
  const nextName = deriveVersionName(tag, current.versionName);

  const updated = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${nextCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${nextName}"`);
  writeFileSync(GRADLE_PATH, updated);
  console.log(`Prepared ${GRADLE_PATH}: versionName="${nextName}", versionCode=${nextCode}`);
}

if (hasFlag("--package")) {
  const variant = hasFlag("--debug") ? "debug" : "release";
  const outDir = readArg("--out-dir") ?? "artifacts/release";
  const dir = `android/app/build/outputs/apk/${variant}/`;
  const apkFile = `${dir}app-${variant}.apk`;
  const metadataFile = `${dir}output-metadata.json`;

  if (!existsSync(apkFile) || !existsSync(metadataFile)) {
    throw new Error(`Missing built APK or metadata: ${apkFile}`);
  }

  const meta = JSON.parse(readFileSync(metadataFile, "utf8"));
  const { versionCode, versionName } = meta.elements[0];
  const sha256 = createHash("sha256").update(readFileSync(apkFile)).digest("hex");
  const releaseJson = { versionCode, versionName, sha256 };

  mkdirSync(outDir, { recursive: true });
  copyFileSync(apkFile, `${outDir}/tyaga.apk`);
  writeFileSync(`${outDir}/app-version.json`, JSON.stringify(releaseJson, null, 2) + "\n");
  writeFileSync(
    `${outDir}/release-marker.txt`,
    `<!-- tyaga-release:${JSON.stringify(releaseJson)} -->\n`,
  );
  console.log(
    `Packaged ${outDir}/tyaga.apk (${variant}) ${versionName} (${versionCode}) sha256=${sha256.slice(0, 12)}…`,
  );
}
