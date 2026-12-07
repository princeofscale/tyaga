import { ApiClient, apiClient } from "./ApiClient";
import { CLOUD_URL, cloudState } from "../device/cloudSync";

/**
 * Returns the cloud-connected Bearer client in APK (`device`) mode when signed into cloud,
 * falling back cleanly to the local origin client (offline LocalD1 or standard web Worker API).
 */
export function cloudAwareClient(): Pick<ApiClient, "request"> {
  if (import.meta.env?.MODE !== "device") return apiClient;
  const identity = cloudState();
  if (!identity || !CLOUD_URL) return apiClient;
  return new ApiClient(async (input, init) => {
    const current = cloudState();
    if (!current || !CLOUD_URL || current.token !== identity.token) {
      throw new Error("Облачная сессия изменилась — синхронизируем позже");
    }
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${identity.token}`);
    return fetch(CLOUD_URL + String(input), {
      ...init,
      headers,
      credentials: "omit",
    });
  }, false);
}
