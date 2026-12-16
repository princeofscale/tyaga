import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import initSqlJs from "sql.js";
import cloud from "../server/cloud";
import { handleApi, type Env } from "../server/index";
import { validLiveState } from "../server/LiveRoomService";
import { SyncService } from "../server/SyncService";
import { InputError, validSettings, validWorkout } from "../server/validation";
import { LocalD1 } from "../src/device/LocalD1";
import { DEFAULT_SETTINGS, makeWorkout } from "../src/lib/model";

test("settings and workout choices must be strings, not arrays containing a choice", () => {
  assert.equal(validSettings(DEFAULT_SETTINGS).equipment, "gym");
  assert.throws(() => validSettings({ ...DEFAULT_SETTINGS, equipment: ["gym"] }), InputError);

  const workout = makeWorkout(["bench"], [], "UTC");
  const entry = workout.exercises[0];
  const set = { ...entry.sets[0], done: true };
  const input = (kind: unknown) => ({ ...workout, exercises: [{ ...entry, sets: [{ ...set, kind }] }] });
  assert.equal(validWorkout(input("dropset")).exercises[0].sets[0].kind, "dropset");
  assert.throws(() => validWorkout(input(["dropset"])), InputError);
});

test("live rest timestamps reject rollover but preserve valid fractional seconds", () => {
  const now = Date.parse("2028-03-01T00:00:00Z");
  const state = {
    phase: "resting", exercise: null, setsDone: 1, setsTotal: 2, tonnageKg: 80, lastSet: null,
  };
  const rest = (restEndsAt: string) => validLiveState({ ...state, restEndsAt }, now).restEndsAt;
  assert.equal(rest("2028-02-29T23:59:59.1Z"), "2028-02-29T23:59:59.100Z");
  assert.throws(() => rest("2028-02-30T00:00:00Z"), InputError);
  assert.throws(() => rest("2028-02-29T24:00:00Z"), InputError);
});

test("sync aligns legacy workout dates with the row and rejects impossible versions", async () => {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  try {
    for (const file of (await readdir("drizzle")).filter((name) => name.endsWith(".sql")).sort())
      raw.exec(await readFile(`drizzle/${file}`, "utf8"));
    const db = new LocalD1(raw) as unknown as D1Database;
    const sync = new SyncService(db, "test-owner");
    const id = "test-workout";
    const date = "2028-02-29";
    const stamp = "2028-03-01T10:00:00Z";
    const payload = {
      name: "Жим", exercises: [{ exerciseId: "bench", sets: [{ id: "set", weight: 20, reps: 10 }] }],
    };
    const apply = (body: object, versionAt = stamp) => sync.apply({ docs: [{
      kind: "workout", id, deleted: false, versionAt,
      row: { id, date, revision: 1, updated_at: stamp, payload: JSON.stringify(body) },
    }] });
    await assert.rejects(apply({ ...payload, id, date: "2028-02-30" }), InputError);
    await assert.rejects(apply(payload, "2028-02-30T12:00:00Z"), InputError);
    assert.deepEqual(await apply({ ...payload, date: "2028-03-01" }), { applied: 1, skipped: 0 });
    const [doc] = (await sync.changes(0)).docs;
    assert.equal(doc.versionAt, "2028-03-01T10:00:00.000Z");
    assert.deepEqual(JSON.parse(String(doc.row?.payload)), { ...payload, id, date });
  } finally {
    raw.close();
  }
});

test("API distinguishes JSON requests from storage failures and keeps CORS on gateway errors", async (t) => {
  const origin = "https://tyaga.example";
  const request = (contentType: string, from = origin) => new Request(origin + "/api/auth/login", {
    method: "POST",
    headers: { "oai-authenticated-user-id": "test", Origin: from, "Content-Type": contentType },
    body: "{",
  });
  const env = {
    DB: { prepare() { throw new SyntaxError("NO SUCH TABLE: test-only"); } },
  } as unknown as Env;
  t.mock.method(console, "error", () => {});
  assert.equal((await handleApi(request("application/json; charset=utf-8"), env)).status, 400);
  assert.equal((await handleApi(request("Application/JSON"), env)).status, 400);
  assert.equal((await handleApi(request("application/json-seq"), env)).status, 415);
  const session = await handleApi(new Request(origin + "/api/auth/session", {
    headers: { "oai-authenticated-user-id": "test" },
  }), env);
  assert.equal(session.status, 503);
  const unavailable = await cloud.fetch(request("application/json", "https://localhost"), env);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(unavailable.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(await unavailable.text(), /test-only/);
});
