import test from "node:test";
import assert from "node:assert/strict";
import { UserPreferences, type UserPreferencesPayload } from "../src/domain/UserPreferences";
import type { ApiClient } from "../src/services/ApiClient";
import { PreferencesSync } from "../src/services/PreferencesSync";

const prefs = (note: string) => UserPreferences.normalize({ exerciseNotes: { squat: note } });

function setup(accountId: string) {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
  const old = { accountId, preferences: prefs("old"), updatedAt: 1 };
  let resolve!: (value: typeof old) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<typeof old>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  const get = { promise, resolve, reject };
  const puts: UserPreferencesPayload[] = [];
  const client: Pick<ApiClient, "request"> = {
    async request<T>(_path: string, method = "GET", body?: unknown): Promise<T> {
      if (method === "GET") return await get.promise as T;
      const preferences = (body as { preferences: UserPreferencesPayload }).preferences;
      puts.push(preferences);
      return { accountId, preferences, updatedAt: 2 } as T;
    },
  };
  return {
    sync: new PreferencesSync(accountId, client, storage), get, old, puts,
    write: (note: string) => UserPreferences.writeLocal(accountId, prefs(note), storage),
    read: () => UserPreferences.readLocal(accountId, storage).exerciseNotes.squat,
  };
}

test("a pull backs up latest preferences if local storage changed during GET", async () => {
  const { sync, get, old, puts, write, read } = setup("late-local-edit");
  write("before");
  const pull = sync.pull();
  write("during");
  get.resolve(old);
  assert.equal((await pull).pushedLocal, true);
  assert.equal(read(), "during");
  assert.deepEqual(puts.map((p) => p.exerciseNotes.squat), ["during"]);
});

test("a delayed GET does not overwrite or duplicate an edit already pushed", async () => {
  const { sync, get, old, puts, write, read } = setup("late-get-after-put");
  write("before");
  const pull = sync.pull();
  write("during");
  await sync.push(prefs("during"));
  get.resolve(old);
  await pull;
  assert.equal(read(), "during");
  assert.deepEqual(puts.map((p) => p.exerciseNotes.squat), ["during"]);
  assert.equal(sync.hasPending(), false);
});

test("a local edit during a failed GET stays pending", async () => {
  const { sync, get, puts, write, read } = setup("late-edit-offline");
  write("before");
  const pull = sync.pull();
  write("during");
  get.reject(new Error("offline"));
  await pull;
  assert.equal(read(), "during");
  assert.equal(sync.hasPending(), true);
  assert.deepEqual(puts, []);
});
