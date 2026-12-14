import test from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { isolateSharedValues, planDeviceStart } from "../src/device/deviceStartup";

function local(initial: Record<string, string>) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get length() { return values.size; },
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => { values.delete(key); },
    key: (i: number) => [...values.keys()][i] ?? null,
  };
}
const empty = async () => false;

test("Android boot: only a truly empty installation can start unattended; unreadable is not absent", async () => {
  const store = local({ tyaga_sound_muted: "1" });
  const open = () => { throw new Error("corrupt"); };
  assert.equal((await planDeviceStart(undefined, open, store, empty)).kind, "new");
  assert.equal((await planDeviceStart(undefined, open, store, async () => true)).kind, "isolate");
  await assert.rejects(planDeviceStart(undefined, open, store, async () => { throw new Error("blocked"); }), /blocked/);
  for (const data of [new Uint8Array(), new Uint8Array([0, 1])])
    assert.equal((await planDeviceStart(data, open, store, empty)).kind, "isolate");
  for (const key of ["tyaga-draft-v1", "tyaga-draft-account:prior", "tyaga-cloud", "tyaga-bodyweight-sync:prior:cloud:offline"]) {
    const old = local({ [key]: "old" });
    assert.equal((await planDeviceStart(undefined, open, old, empty)).kind, "isolate");
    assert.equal(old.getItem(key), "old");
  }
});

test("Android boot: never attach shared data from another profile; a new binding can coexist with isolated private keys", async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.exec("CREATE TABLE accounts(id TEXT, platform_id TEXT); INSERT INTO accounts VALUES ('local','device')");
  const data = db.export();
  db.close();
  const store = local({ "tyaga-draft-account:prior": "private", "tyaga-cloud": JSON.stringify({ accountId: "prior" }), "tyaga-draft-v1": "draft" });
  const plan = async () => {
    const result = await planDeviceStart(data, bytes => new SQL.Database(bytes), store, empty);
    result.db?.close();
    return result.kind;
  };
  assert.equal(await plan(), "separate-shared");
  await assert.rejects(isolateSharedValues(store, async () => { throw new Error("quota"); }), /quota/);
  assert.equal(store.getItem("tyaga-draft-v1"), "draft");
  assert.equal(store.values.size, 3);
  await isolateSharedValues(store, async records => {
    assert.equal(new Map(records).get("tyaga-draft-v1"), "draft");
    assert.equal(store.values.size, 3, "archive commits before removing unscoped keys");
  });
  assert.equal(store.getItem("tyaga-draft-account:prior"), "private");
  assert.equal(await plan(), "existing");
  store.values.set("tyaga-offline:session", JSON.stringify({ id: "local" }));
  store.values.set("tyaga-cloud-owner-v1", JSON.stringify({ accountId: "local", cloudAccountId: "remote" }));
  assert.equal(await plan(), "existing");
  store.values.set("tyaga-offline:session", JSON.stringify({ id: "prior" }));
  assert.equal(await plan(), "separate-shared");
});

test("Android boot: a concurrent writer cannot lose a shared draft during isolation", async () => {
  const store = local({ "tyaga-draft-v1": "first" });
  await assert.rejects(isolateSharedValues(store, async () => { store.values.set("tyaga-draft-v1", "next"); }), /изменилось/);
  assert.equal(store.getItem("tyaga-draft-v1"), "next");
});
