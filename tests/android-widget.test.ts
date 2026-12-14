import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SaxesParser } from "saxes";
import { listenForWidgetLaunch, widgetSnapshot, type WidgetBridge, type WidgetInput } from "../src/device/androidWidget";
import { newDraft } from "../src/lib/draft";
import { makeWorkout } from "../src/lib/model";

const input: WidgetInput = {
  accountId: "local-a", ready: true, today: "2026-03-29", timeZone: "Europe/Berlin",
  todayPlan: { name: "  Длинный\n   план  " }, draft: null,
};

test("Android widget publishes a dated plan and replaces it on load, finish or owner switch", () => {
  const { accountId, today, timeZone, ready } = input;
  assert.deepEqual(widgetSnapshot(input), { accountId, today, timeZone, ready, planName: "Длинный план" });
  assert.deepEqual(widgetSnapshot({ ...input, accountId: "local-b", ready: false }), { accountId: "local-b", ready: false });
  assert.deepEqual(widgetSnapshot({ ...input, todayPlan: null }), { accountId, ready });
  assert.deepEqual(widgetSnapshot({ ...input, accountId: "", ready: false }), { accountId: "", ready: false });
  assert.equal(Array.from((widgetSnapshot({ ...input, todayPlan: { name: "🟢".repeat(100) } }) as { planName: string }).planName).length, 72);
});

test("Android widget sends the real deadline, not private draft details, paused or historical countdowns", () => {
  const draft = newDraft(makeWorkout(["bench"]), false, 5000);
  draft.workout.name = "Личные заметки";
  draft.workout.exercises[0].sets[0].weight = 87.5;
  draft.restUntil = 172_705;
  const expected = { accountId: input.accountId, ready: true, workoutId: draft.workout.id, startedAt: draft.startedAt };
  assert.deepEqual(widgetSnapshot({ ...input, draft }), { ...expected, until: 172_705 });
  assert.deepEqual(widgetSnapshot({ ...input, draft: { ...draft, pausedRest: 38 } }), { ...expected, paused: true });
  assert.deepEqual(widgetSnapshot({ ...input, draft: { ...draft, restUntil: null } }), expected);
  for (const flag of ["retro", "editing", "idleReview"])
    assert.deepEqual(widgetSnapshot({ ...input, draft: { ...draft, [flag]: true } }), { ...expected, editing: true });
});

const flush = () => new Promise<void>((done) => setImmediate(done));
function fixture() {
  const log: string[] = [];
  let notify = () => {};
  let launch = { id: "cold", route: "workout" };
  let removed = 0;
  const bridge: WidgetBridge = {
    async sync() {},
    async addListener(_event, wake) { notify = wake; return { async remove() { removed++; } }; },
    async readLaunch() { return launch; },
    async acknowledgeLaunch({ id }) { log.push("ack:" + id); },
  };
  const actions = {
    blocked: false, onBlocked: () => log.push("blocked"),
    onToday: () => log.push("today"), onWorkout: () => log.push("workout"),
    onWeight: () => log.push("weight"), onProgress: () => log.push("progress"),
  };
  return {
    bridge, actions, log, removed: () => removed,
    tap(id: string, route: string) { launch = { id, route }; notify(); },
  };
}

test("cold launch and concurrent native events are handled only once; commands are never interpreted", async () => {
  const f = fixture();
  const stop = listenForWidgetLaunch(f.bridge, () => f.actions);
  await flush();
  f.tap("cold", "workout");
  await flush();
  for (const route of ["weight", "progress", "today", "constructor", "https://bad.invalid", "__proto__"]) {
    f.tap(route, route);
    await flush();
  }
  f.actions.blocked = true;
  f.tap("blockedWorkout", "workout");
  await flush();
  f.actions.blocked = false;
  f.tap("blockedWorkout", "workout");
  await flush();
  stop();
  f.tap("late", "workout");
  await flush();
  assert.deepEqual(f.log.filter(v => !v.startsWith("ack:")), ["workout", "weight", "progress", "today", "blocked"]);
  assert.equal(f.removed(), 1);
});

test("unmounted owner never acknowledges an in-flight read; a later tap is not lost during an ack", async () => {
  const f = fixture();
  const stop = listenForWidgetLaunch(f.bridge, () => f.actions);
  await Promise.resolve();
  stop();
  await flush();
  assert.deepEqual(f.log, []);
  const originalAck = f.bridge.acknowledgeLaunch;
  f.bridge.acknowledgeLaunch = async event => {
    if (event.id === "cold") f.tap("after", "progress");
    await originalAck(event);
  };
  const dispose = listenForWidgetLaunch(f.bridge, () => f.actions);
  await flush();
  assert.deepEqual(f.log, ["workout", "ack:cold", "progress", "ack:after"]);
  dispose();
});

test("Android XML: private launcher entry points, allowlisted shortcuts, home-only host and no periodic updates", async () => {
  const tags = new Map<string, Record<string, string>[]>();
  for (const file of ["AndroidManifest.xml", "res/xml/tyaga_widget.xml", "res/xml/tyaga_shortcuts.xml", "res/layout/tyaga_widget.xml",
    "res/values/tyaga_widget.xml", "res/drawable/tyaga_widget_surface.xml", ...["workout", "weight", "progress"].map(name => `res/drawable/ic_shortcut_${name}.xml`)]) {
    const parser = new SaxesParser();
    parser.on("opentag", tag => tags.set(tag.name, [...tags.get(tag.name) ?? [], tag.attributes]));
    parser.write(await readFile(`android/app/src/main/${file}`, "utf8")).close();
  }
  const component = (type: string, name: string) => tags.get(type)!.find(attrs => attrs["android:name"] === name)!;
  assert.equal(component("activity", ".WidgetLaunchActivity")["android:exported"], "false");
  assert.equal(component("activity", ".WidgetLaunchActivity")["android:taskAffinity"], "");
  assert.equal(component("receiver", ".AndroidWidgetProvider")["android:exported"], "false");
  assert.equal(component("meta-data", "android.app.shortcuts")["android:resource"], "@xml/tyaga_shortcuts");
  assert.equal(component("meta-data", "android.appwidget.provider")["android:resource"], "@xml/tyaga_widget");
  const provider = tags.get("appwidget-provider")![0];
  assert.equal(provider["android:updatePeriodMillis"], "0");
  assert.equal(provider["android:widgetCategory"], "home_screen|not_keyguard");
  assert.equal(tags.get("Chronometer")!.length, 1);
  assert.equal(tags.get("extra"), undefined);
  assert.deepEqual(tags.get("intent")!.map(a => a["android:action"]), ["WORKOUT", "WEIGHT", "PROGRESS"].map(key => `app.tyaga.journal.LAUNCH_${key}`));
  assert.equal(new Set(tags.get("shortcut")!.map(a => a["android:shortcutId"])).size, 3);
  for (const intent of tags.get("intent")!) assert.equal(intent["android:targetClass"], "app.tyaga.journal.WidgetLaunchActivity");
});
