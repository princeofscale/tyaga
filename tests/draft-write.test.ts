import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newDraft, type Draft } from "../src/lib/draft";
import { makeWorkout } from "../src/lib/model";
import { useDraftTabs } from "../src/lib/useDraftTabs";
import { WorkoutRestTimer } from "../src/domain/WorkoutRestTimer";

const draftKey = "tyaga-draft-account:tester";
const workout = () => newDraft(makeWorkout(["bench"], [], "UTC"));
function mark(draft: Draft, now: number) {
  const next = structuredClone(draft);
  const [first, second] = next.workout.exercises[0].sets;
  first.done = true;
  return WorkoutRestTimer.start(next, 120, now, { exerciseId: "bench", setId: second.id }, first.id);
}

// Capture a single render on purpose: a second notification or click may arrive before React
// renders again. No effects, timers or browser emulation are needed for the synchronous commit.
function owner(t: TestContext, draft: Draft | null) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const actions: string[] = [];
  const state = { raw: draft && JSON.stringify(draft), published: draft, failRead: false, failWrite: false };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem(key: string) {
      assert.equal(key, draftKey);
      if (state.failRead) throw new DOMException("Denied", "SecurityError");
      return state.raw;
    },
    setItem(key: string, value: string) {
      assert.equal(key, draftKey);
      actions.push("write");
      if (state.failWrite) throw new DOMException("Full", "QuotaExceededError");
      state.raw = value;
    },
  } });
  let tabs!: ReturnType<typeof useDraftTabs>;
  function Probe() {
    tabs = useDraftTabs({ draft, draftKey, accountId: "tester", notify() {}, onClosed() {},
      setDraft(next) { actions.push("publish"); state.published = next; },
    });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return { tabs, state, actions };
}

test("Обычный ✓: отказ записи не меняет форму или дедлайн, повтор записывает всё до публикации и не переигрывается", t => {
  const draft = workout();
  Object.assign(draft.workout.exercises[0].sets[0], { weight: 72.5, reps: 8, rir: 2 });
  const { tabs, state, actions } = owner(t, draft);
  state.failWrite = true;
  assert.equal(tabs.commitDraft(draft, mark(draft, 1000)), "failed");
  assert.deepEqual(actions, ["write"]);
  assert.equal(state.published, draft);
  assert.equal(state.raw, JSON.stringify(draft));
  state.failWrite = false;
  assert.equal(tabs.commitDraft(draft, mark(draft, 3000)), "saved");
  assert.deepEqual(actions, ["write", "write", "publish"]);
  assert.equal(state.raw, JSON.stringify(state.published));
  assert.equal(state.published?.owner, tabs.tab);
  assert.equal(state.published?.restUntil, 123000);
  assert.deepEqual(state.published?.workout.exercises[0].sets[0], { ...draft.workout.exercises[0].sets[0], done: true });
  assert.equal(tabs.commitDraft(draft, mark(draft, 5000)), "stale");
  assert.equal(state.published?.restUntil, 123000);
  assert.equal(actions.length, 3);
});

test("Обычный ✓: отказ чтения, другая тренировка и новая сессия владения не допускают запись", t => {
  const draft = workout();
  const { tabs, state, actions } = owner(t, draft);
  state.failRead = true;
  assert.equal(tabs.commitDraft(draft, mark(draft, 1000)), "failed");
  state.failRead = false;
  assert.equal(tabs.commitDraft(draft, mark({ ...draft, startedAt: draft.startedAt + 1 }, 1000)), "stale");
  const other = JSON.stringify({ ...draft, owner: "other", claim: 91 });
  state.raw = other;
  assert.equal(tabs.commitDraft(draft, mark(draft, 1000)), "stale");
  assert.equal(state.published?.owner, "other");
  assert.equal(tabs.commitDraft(state.published!, mark(state.published!, 1000)), "stale");
  assert.equal(state.raw, other);
  assert.deepEqual(actions, ["publish"]);
});

test("Внешняя отметка между рендером и кликом не позволяет перезапустить отдых", t => {
  const draft = workout();
  const { tabs, state, actions } = owner(t, draft);
  assert.equal(tabs.commitExternal(current => mark(current, 1000)), true);
  assert.equal(tabs.commitDraft(draft, mark(draft, 9000)), "stale");
  assert.equal(state.published?.restUntil, 121000);
  assert.deepEqual(actions, ["write", "publish"]);
});

test("Импорт создаёт черновик только при пустом доступном ключе, с локальным владельцем и без перезаписи", t => {
  const { tabs, state, actions } = owner(t, null);
  const fromFile = { ...workout(), owner: "old-window", claim: 12 };
  state.failRead = true;
  assert.equal(tabs.installRestored(fromFile), false);
  state.failRead = false;
  for (const raw of ["{broken", JSON.stringify(workout())]) {
    state.raw = raw;
    assert.equal(tabs.installRestored(fromFile), false);
    assert.equal(state.raw, raw);
  }
  assert.deepEqual(actions, []);
  state.raw = null;
  state.failWrite = true;
  assert.equal(tabs.installRestored(fromFile), false);
  assert.equal(state.published, null);
  state.failWrite = false;
  assert.equal(tabs.installRestored(fromFile), true);
  assert.equal(tabs.installRestored(workout()), false);
  const saved = JSON.parse(state.raw!) as Draft;
  assert.equal(saved.owner, tabs.tab);
  assert.notEqual(saved.claim, fromFile.claim);
  assert.deepEqual(saved.workout, JSON.parse(JSON.stringify(fromFile.workout)));
  assert.deepEqual(actions, ["write", "write", "publish"]);
});
