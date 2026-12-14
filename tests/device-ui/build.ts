import { build } from "vite";

export default async function buildDevice() {
  // Reserved test domain. No test can contact a production account or use a user's DB.
  process.env.VITE_CLOUD_URL = "https://cloud.tyaga.test";
  await build({ mode: "device", build: { outDir: "dist/device-tests" }, logLevel: "warn" });
}
