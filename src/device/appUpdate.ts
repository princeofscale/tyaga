// Android only: checks GitHub Releases (and falls back to CLOUD_URL/app-version.json
// when configured). A newer version shows a banner; installing downloads the APK,
// verifies its SHA-256 checksum, and opens Android's installer.
import { registerPlugin } from "@capacitor/core";
import { Directory, Filesystem, type FilesystemPlugin } from "@capacitor/filesystem";
import { CLOUD_URL } from "./cloudSync";
import { isInstallableRelease, latestInstallableGitHubRelease, parseRelease, type InstallableRelease } from "./release";

export type { InstallableRelease } from "./release";
const ApkInstaller = registerPlugin<{ install(options: { path: string }): Promise<void> }>("ApkInstaller");
const UPDATE_APK_FILE = "tyaga-update.apk";
const DEFAULT_GITHUB_REPO = "princeofscale/tyaga";
const REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const envGithubRepo = (import.meta.env?.VITE_GITHUB_REPO ?? "").trim();
const GITHUB_REPO = REPO_SLUG.test(envGithubRepo) ? envGithubRepo : DEFAULT_GITHUB_REPO;

const toHex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function fetchGitHubRelease(repo: string, fetcher: typeof fetch, signal: AbortSignal) {
  const response = await fetcher(`https://api.github.com/repos/${repo}/releases?per_page=10`, {
    cache: "no-store",
    headers: { Accept: "application/vnd.github+json" },
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Релизы на GitHub недоступны");
  return latestInstallableGitHubRelease(await response.json());
}

async function fetchCloudRelease(cloudUrl: string, fetcher: typeof fetch, signal: AbortSignal) {
  const response = await fetcher(`${cloudUrl}/app-version.json`, { cache: "no-store", signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Версия приложения недоступна");
  // The SPA can answer 200 with its HTML shell when an APK has not been published.
  if (!response.headers.get("content-type")?.includes("application/json")) return null;
  const release = parseRelease(await response.json());
  if (!release) return null;
  const candidate = { ...release, downloadUrl: release.downloadUrl ?? `${cloudUrl}/tyaga.apk` };
  return isInstallableRelease(candidate) ? candidate : null;
}

export async function findUpdate({
  currentCode = __APP_VERSION__.code,
  githubRepo = GITHUB_REPO,
  cloudUrl = CLOUD_URL,
  fetcher = fetch,
} = {}): Promise<InstallableRelease | null> {
  // Older Android WebViews do not have AbortSignal.timeout.
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 10000);
  try {
    const checks = [fetchGitHubRelease(githubRepo, fetcher, controller.signal)];
    if (cloudUrl) checks.push(fetchCloudRelease(cloudUrl, fetcher, controller.signal));
    const results = await Promise.allSettled(checks);
    let latest: InstallableRelease | null = null;
    for (const result of results) {
      if (result.status !== "fulfilled" || !result.value || result.value.versionCode <= currentCode) continue;
      if (!latest || result.value.versionCode > latest.versionCode) latest = result.value;
    }
    if (latest) return latest;
    // Lack of network is not confirmation that there is no update. Retry sooner.
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    return null;
  } finally {
    clearTimeout(deadline);
  }
}

const CHECK_INTERVAL_MS = 15 * 60_000;
const CHECK_RETRY_MS = 60_000;

export function watchForUpdate(
  onRelease: (release: InstallableRelease | null) => void,
  check = findUpdate,
  page: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener"> = document,
  browser: EventTarget & { navigator: Pick<Navigator, "onLine"> } = window,
) {
  let active = true;
  let checking = false;
  let lastCheckAt = -Infinity;
  let dueAt = 0;
  const run = (wake = false, reconnected = false) => {
    const now = Date.now();
    if (!active || checking || page.visibilityState !== "visible" || browser.navigator.onLine === false) return;
    if (!reconnected && (now - lastCheckAt < CHECK_RETRY_MS || (!wake && now < dueAt))) return;
    checking = true;
    lastCheckAt = now;
    dueAt = now + CHECK_RETRY_MS;
    void check().then((release) => {
      dueAt = Date.now() + CHECK_INTERVAL_MS;
      if (active) onRelease(release);
    }).catch(() => {
      // A failure does not hide a previously discovered release.
    }).finally(() => { checking = false; });
  };
  const foreground = () => run(true);
  const online = () => run(true, true);
  run();
  page.addEventListener("visibilitychange", foreground);
  browser.addEventListener("online", online);
  const timer = setInterval(run, CHECK_RETRY_MS);
  return () => {
    active = false;
    clearInterval(timer);
    page.removeEventListener("visibilitychange", foreground);
    browser.removeEventListener("online", online);
  };
}

type InstallIO = {
  files: Pick<FilesystemPlugin, "addListener" | "downloadFile" | "readFile" | "deleteFile">;
  installer: typeof ApkInstaller;
};

export async function installUpdate(
  release: InstallableRelease,
  onProgress: (percent: number) => void,
  { files, installer }: InstallIO = { files: Filesystem, installer: ApkInstaller },
) {
  const progress = await files.addListener("progress", (p) => {
    if (p.url === release.downloadUrl && p.contentLength > 0) {
      onProgress(Math.min(100, Math.round((100 * p.bytes) / p.contentLength)));
    }
  });
  let handedOff = false;
  try {
    const { path } = await files.downloadFile({
      url: release.downloadUrl,
      path: UPDATE_APK_FILE,
      directory: Directory.Cache,
      progress: true,
    });
    if (!path) throw new Error("APK не найден после скачивания.");
    const file = await files.readFile({
      path: UPDATE_APK_FILE,
      directory: Directory.Cache,
    });
    const bytes =
      typeof file.data === "string"
        ? base64ToBytes(file.data)
        : new Uint8Array(await file.data.arrayBuffer());
    const actualHash = toHex(await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer));
    if (actualHash !== release.sha256) {
      throw new Error("Контрольная сумма APK не совпала. Установка отменена.");
    }
    await installer.install({ path });
    handedOff = true;
  } finally {
    await progress.remove().catch(() => {});
    // Android opens the FileProvider URI asynchronously. Keep that one cache file
    // after handoff; the next download replaces it and Android can evict it.
    if (!handedOff) {
      await files.deleteFile({
        path: UPDATE_APK_FILE,
        directory: Directory.Cache,
      }).catch(() => {});
    }
  }
}
