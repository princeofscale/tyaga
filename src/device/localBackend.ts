// Android build: the Worker API runs inside the app on SQLite (sql.js), so the
// journal works offline with no server. The database file lives in IndexedDB.
import initSqlJs, { type Database, type SqlValue } from "sql.js";
import { deviceFile } from "./databaseFile";
import { isolateSharedValues, planDeviceStart, type RecoveryPlan } from "./deviceStartup";
import { hasRecoveryCopies } from "./recoveryStore";
import { LocalD1 } from "./LocalD1";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { handleApi, type Env } from "../../server/index";

const migrations = import.meta.glob("../../drizzle/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const scalar = (db: Database, sql: string, params: SqlValue[] = []) =>
  db.exec(sql, params)[0]?.values[0]?.[0] ?? null;

export async function installLocalBackend(): Promise<RecoveryPlan | undefined> {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const committed = await deviceFile.read();
  const plan = await planDeviceStart(committed, bytes => new SQL.Database(bytes), localStorage, hasRecoveryCopies);
  const open = async () => {
    if (plan.kind === "separate-shared") {
      await isolateSharedValues(localStorage, values => deviceFile.isolate(committed, values).then(() => undefined));
    }
    await startBackend(SQL, committed, "db" in plan ? plan.db : undefined, plan.kind === "isolate");
  };
  if (plan.kind === "isolate" || plan.kind === "separate-shared") {
    return { keepDatabase: plan.kind === "separate-shared", continue: open };
  }
  await open();
}

async function startBackend(SQL: Awaited<ReturnType<typeof initSqlJs>>, committed: Uint8Array | undefined, existing: Database | undefined, isolate: boolean) {
  let db = existing ?? new SQL.Database();
  let migrated = !existing;
  const pragmas = () => db.exec("PRAGMA foreign_keys = ON");
  pragmas();
  db.exec("CREATE TABLE IF NOT EXISTS device_migrations (name TEXT PRIMARY KEY)");
  db.exec("CREATE TABLE IF NOT EXISTS device_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  for (const [path, sql] of Object.entries(migrations).sort(([a], [b]) => a.localeCompare(b))) {
    const name = path.split("/").pop()!;
    if (scalar(db, "SELECT 1 FROM device_migrations WHERE name = ?", [name])) continue;
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.run("INSERT INTO device_migrations (name) VALUES (?)", [name]);
      db.exec("COMMIT");
      migrated = true;
    } catch (error) {
      try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
      console.error(`Local device migration failed: ${name}`, error);
      throw new Error(`Не удалось обновить локальную базу (${name})`, { cause: error });
    }
  }
  const getState = (key: string) => scalar(db, "SELECT value FROM device_state WHERE key = ?", [key]) as string | null;
  const setState = (key: string, value: string) =>
    db.run("INSERT INTO device_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, value]);
  const deleteState = (key: string) =>
    db.run("DELETE FROM device_state WHERE key = ?", [key]);

  // Mutation requests are serialized below. Keep the last confirmed image so
  // a failed export/write cannot appear in the next GET or cause a false 409.
  const commit = async () => {
    const bytes = db.export();
    pragmas(); // sql.js reopens the DB on export and resets foreign_keys.
    await deviceFile.write(bytes);
    committed = bytes;
  };
  if (!existing) {
    const bytes = db.export();
    pragmas();
    if (isolate) {
      await isolateSharedValues(localStorage, async values => { await deviceFile.isolate(committed, values, bytes); });
    } else await deviceFile.create(bytes);
    committed = bytes;
  } else if (migrated) await commit();
  void navigator.storage?.persist?.().catch(() => false);

  let queue: Promise<unknown> = Promise.resolve();
  // One request at a time: sql.js is synchronous and the export must see a settled file.
  const serve = (request: Request) => {
    const next = queue.then(async () => {
      const headers = new Headers(request.headers); // a standalone Headers may carry Cookie
      headers.set("oai-authenticated-user-id", "device");
      headers.set("Origin", location.origin);
      const token = getState("session");
      if (token) headers.set("Cookie", `__Host-tyaga_session=${token}; tyaga_session=${token}`);
      const body = ["GET", "HEAD"].includes(request.method) ? "" : await request.text();
      const local = { url: request.url, method: request.method, headers, text: async () => body } as unknown as Request;
      const before = scalar(db, "SELECT total_changes()");
      const env = {
        DB: new LocalD1(db),
        onSessionToken: (token: string) => setState("session", token),
      } as unknown as Env;
      const response = await handleApi(local, env, body || undefined);
      if (scalar(db, "SELECT total_changes()") !== before) {
        try {
          await commit();
        } catch {
          db.close();
          db = new SQL.Database(committed);
          pragmas();
          return Response.json({
            code: "device_write_failed",
            error: "Не удалось сохранить данные на телефоне. Проверь свободное место и повтори сохранение.",
          }, { status: 507 });
        }
        window.dispatchEvent(new Event("tyaga:local-change")); // cloud sync listens
      }
      return response;
    });
    queue = next.catch(() => undefined);
    return next;
  };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    return url.origin === location.origin && url.pathname.startsWith("/api/")
      ? serve(request)
      : nativeFetch(input, init);
  };

  // One profile per phone, created silently: the data never leaves the device.
  const call = async (path: string, body?: unknown) => {
    const response = await window.fetch(path, body === undefined ? undefined : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Не удалось открыть локальный профиль");
    return response.json();
  };
  const session = (await call("/api/auth/session")) as { registered: boolean; profile: unknown };
  if (session.profile) {
    // Очищаем устаревший plaintext-пароль от прошлых версий: сессия держится по токену.
    if (getState("credentials")) {
      deleteState("credentials");
      await commit();
    }
    return;
  }
  const legacyCredentials = JSON.parse(getState("credentials") ?? "null") as { email: string; password: string } | null;
  if (!session.registered) {
    const generated = {
      email: "me@tyaga.app",
      password: [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join(""),
    };
    await call("/api/auth/register", {
      ...generated,
      displayName: "Атлет",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
  } else if (legacyCredentials) {
    await call("/api/auth/login", legacyCredentials);
    deleteState("credentials");
    await commit();
  } else {
    // Локальная офлайн-сессия истекла после долгого перерыва: выпускаем новую для единственного профиля устройства.
    const accountId = scalar(db, "SELECT id FROM accounts WHERE platform_id = 'device'") as string | null;
    if (accountId) {
      const hex = (bytes: ArrayBuffer | Uint8Array) =>
        [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const sha256 = async (v: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenHash = await sha256(token);
      const sid = (await sha256(`sid:${tokenHash}`)).slice(0, 16);
      const now = Date.now();
      const ua = (typeof navigator !== "undefined" ? navigator.userAgent : "").slice(0, 200);
      db.run("DELETE FROM sessions WHERE expires_at <= ?", [now]);
      db.run(
        "INSERT INTO sessions (token_hash,id,account_id,user_agent,last_seen_at,expires_at,created_at) VALUES (?,?,?,?,?,?,?)",
        [tokenHash, sid, accountId, ua, now, now + 30 * 86_400_000, now],
      );
      setState("session", token);
      await commit();
    }
  }
}
