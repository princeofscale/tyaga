import { ApiClient, apiClient } from "./ApiClient";
import { CLOUD_URL, cloudState, reportCloudSection, type CloudState } from "../device/cloudSync";

type Client = Pick<ApiClient, "request">;
type Access = {
  url: string;
  state: () => CloudState | null;
  fetch: typeof fetch;
  report?: (path: string, failed: boolean) => void;
};

/** Resolve credentials for each request, not when a long-lived React hook is mounted.
 * Translate IDs only for the account-scoped preferences and nutrition APIs. */
export function deviceAccountClient(localId: string, access: Access): Client {
  return {
    async request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal, extraHeaders?: Record<string, string>) {
      const identity = access.state();
      if (!identity || identity.accountId !== localId || !access.url || !identity.cloudAccountId)
        throw new Error("Нет облачного подключения для этого журнала");
      const current = () => {
        const state = access.state();
        return state?.token === identity.token && state.accountId === localId && state.cloudAccountId === identity.cloudAccountId;
      };
      const client = new ApiClient((input, init) => {
        if (!current()) throw new Error("Облачная сессия изменилась");
        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${identity.token}`);
        return access.fetch(access.url + String(input), { ...init, headers, credentials: "omit" });
      }, false);
      if (body !== undefined && (!body || typeof body !== "object" || !("accountId" in body) || body.accountId !== localId))
        throw new Error("Данные принадлежат другому журналу");
      try {
        const payload = body === undefined ? undefined : { ...body, accountId: identity.cloudAccountId };
        const response = await client.request<T & { accountId: string }>(path, method, payload, signal, extraHeaders);
        if (!current() || response.accountId !== identity.cloudAccountId) throw new Error("Облачный аккаунт изменился");
        access.report?.(path, false);
        return { ...response, accountId: localId };
      } catch (error) {
        if (current()) access.report?.(path, true);
        throw error;
      }
    },
  };
}

export function cloudAwareClient(localId: string): Client {
  if (import.meta.env?.MODE !== "device") return apiClient;
  // Without a verified session return a local-only result, not a fake cloud acknowledgement from LocalD1.
  return deviceAccountClient(localId, {
    url: CLOUD_URL,
    state: cloudState,
    fetch: (input, init) => fetch(input, init),
    report: reportCloudSection,
  });
}
