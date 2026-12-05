// Android only: parsing of /app-version.json and GitHub Releases API payloads.
// Kept free of Capacitor imports so the comparison can be tested in Node,
// where there is no WebView.
export type Release = {
  versionCode: number;
  versionName: string;
  sha256?: string;
  downloadUrl?: string;
};

export type InstallableRelease = Release & { sha256: string; downloadUrl: string };

export function isInstallableRelease(release: Release | null): release is InstallableRelease {
  return !!release?.sha256 && !!release.downloadUrl;
}

const SHA256_HEX = /^[a-f0-9]{64}$/;
const RELEASE_MARKER = /<!--\s*tyaga-release:(\{[\s\S]*?\})\s*-->/;
const VERSION_CODE_TEXT = /\bversionCode\s*[:=]\s*(\d+)\b/i;
const ASSET_VC_SUFFIX = /(?:^|[-_+])vc(\d+)(?:\D|$)/i;

function normalizeSha256(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toLowerCase().replace(/^sha256:/, "");
  return SHA256_HEX.test(trimmed) ? trimmed : undefined;
}

function normalizeDownloadUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function normalizeVersionCode(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

/** A release record from the website, or null when the shape is not a release. */
export function parseRelease(value: unknown): Release | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const versionCode = normalizeVersionCode(record.versionCode);
  if (versionCode === null) return null;
  const versionName =
    typeof record.versionName === "string" ? record.versionName.slice(0, 40) : "";
  const sha256 = normalizeSha256(record.sha256);
  const downloadUrl = normalizeDownloadUrl(record.downloadUrl);
  return {
    versionCode,
    versionName,
    ...(sha256 ? { sha256 } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

/** The release only when it is newer than the installed build. */
export function newerRelease(value: unknown, currentCode: number): Release | null {
  const release = parseRelease(value);
  return release && release.versionCode > currentCode ? release : null;
}

type GitHubAsset = {
  name?: unknown;
  state?: unknown;
  digest?: unknown;
  browser_download_url?: unknown;
};

function selectApkAsset(assets: unknown): { name: string; url: string; sha256?: string } | null {
  if (!Array.isArray(assets)) return null;
  const candidates: { name: string; url: string; sha256?: string }[] = [];
  for (const raw of assets) {
    if (!raw || typeof raw !== "object") continue;
    const asset = raw as GitHubAsset;
    if (typeof asset.name !== "string" || !asset.name.toLowerCase().endsWith(".apk")) continue;
    if (typeof asset.state === "string" && asset.state !== "uploaded") continue;
    const url = normalizeDownloadUrl(asset.browser_download_url);
    if (!url) continue;
    candidates.push({
      name: asset.name,
      url,
      sha256: normalizeSha256(asset.digest),
    });
  }
  if (!candidates.length) return null;
  return candidates.find((a) => a.name.toLowerCase() === "tyaga.apk") ?? candidates[0];
}

/**
 * Parses a GitHub Releases API `/releases/latest` payload into a Release.
 * Drafts, prereleases, and releases without an uploaded APK asset return null.
 */
export function parseGitHubRelease(value: unknown): Release | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (record.draft === true || record.prerelease === true) return null;
  const apk = selectApkAsset(record.assets);
  if (!apk) return null;

  const body = typeof record.body === "string" ? record.body : "";
  const markerMatch = body.match(RELEASE_MARKER);
  let meta: Release | null = null;
  if (markerMatch) {
    try {
      meta = parseRelease(JSON.parse(markerMatch[1]));
    } catch {
      meta = null;
    }
  }

  const tagName = typeof record.tag_name === "string" ? record.tag_name.trim() : "";
  const tagPlus = tagName.match(/\+(\d+)$/)?.[1];
  const assetVc = apk.name.match(ASSET_VC_SUFFIX)?.[1];
  const bodyVc = body.match(VERSION_CODE_TEXT)?.[1];
  const fallbackCode = Number(tagPlus ?? assetVc ?? bodyVc ?? 0);
  const versionCode = meta?.versionCode ?? normalizeVersionCode(fallbackCode);
  if (versionCode === null) return null;

  const fallbackName = tagName.replace(/^v/i, "").split("+")[0].slice(0, 40);
  const versionName = meta?.versionName || fallbackName;
  const sha256 = meta?.sha256 ?? apk.sha256;

  return {
    versionCode,
    versionName,
    ...(sha256 ? { sha256 } : {}),
    downloadUrl: apk.url,
  };
}

export function latestInstallableGitHubRelease(value: unknown): InstallableRelease | null {
  if (!Array.isArray(value)) return null;
  let latest: InstallableRelease | null = null;
  for (const payload of value) {
    const release = parseGitHubRelease(payload);
    if (isInstallableRelease(release) && (!latest || release.versionCode > latest.versionCode)) latest = release;
  }
  return latest;
}

/** The GitHub release only when it is newer than the installed build. */
export function newerGitHubRelease(value: unknown, currentCode: number): Release | null {
  const release = parseGitHubRelease(value);
  return release && release.versionCode > currentCode ? release : null;
}
