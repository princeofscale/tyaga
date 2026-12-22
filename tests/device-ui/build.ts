import { build } from "vite";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { unzipSync } from "fflate";

// TYAGA_TEST_APK points to a locally assembled APK. Run against the exact device build
// only after checking every file against the package, including lazy chunks and SQLite.
function verifyPackage(apk: string) {
  const prefix = "assets/public/";
  const files = unzipSync(readFileSync(apk), { filter: file => file.name.startsWith(prefix) });
  const root = "dist/device";
  const assets = readdirSync(root, { recursive: true, withFileTypes: true }).filter(file => file.isFile());
  if (!files[prefix + "index.html"] || !assets.some(file => file.name.endsWith(".wasm"))) {
    throw new Error("В сборке нет клиента или SQLite");
  }
  for (const asset of assets) {
    const path = join(asset.parentPath, asset.name);
    const name = relative(root, path).split(sep).join("/");
    const packaged = files[prefix + name];
    if (!packaged || !readFileSync(path).equals(packaged)) throw new Error(`Ресурс APK не совпадает со сборкой: ${name}`);
  }
  console.log(`Проверены ресурсы APK: ${assets.length} файлов, включая SQLite`);
}

export default async function buildDevice() {
  if (process.env.TYAGA_TEST_APK) return verifyPackage(process.env.TYAGA_TEST_APK);
  // Reserved test domain. No test can contact a production account or use a user's DB.
  process.env.VITE_CLOUD_URL = "https://cloud.tyaga.test";
  await build({ mode: "device", build: { outDir: "dist/device-tests" }, logLevel: "warn" });
}
