import test from "node:test";
import assert from "node:assert/strict";
import { RestTimerAction } from "../src/domain/RestTimerAction";
import { newDraft } from "../src/lib/draft";
import { makeWorkout } from "../src/lib/model";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AndroidRestChannels } from "../src/components/AndroidRestChannels";
import type { RestAction, RestTimerState } from "../src/services/RestTimerService";

test("Android: lock and rest channels have independent status, controls and permissions", () => {
  const render = (overrides: Partial<RestTimerState>) => renderToStaticMarkup(createElement(AndroidRestChannels, {
    state: { supported: true, enabled: true, exact: true, permission: true, action: null, channel: "android", notificationsAllowed: true,
      lockSetsSupported: true, restChannelEnabled: true, lockChannelEnabled: true, restSound: false, restVibration: true, ...overrides },
    lockSets: false, busy: false, onToggle() {}, onError() {},
  }));
  const lockOff = render({ lockChannelEnabled: false });
  assert.match(lockOff, /Канал записи выключен в Android/);
  assert.match(lockOff, /Уведомления отдыха разрешены/);
  assert.match(lockOff, /Звук: выкл\. · Вибрация: вкл\./);
  assert.match(lockOff, /type="checkbox" disabled/);
  const restOff = render({ restChannelEnabled: false, permission: false });
  assert.match(restOff, /Канал отдыха выключен в Android/);
  assert.match(restOff, /Канал записи подходов/);
  assert.doesNotMatch(restOff, /type="checkbox" disabled/);
  assert.match(render({ notificationsAllowed: false }), /type="checkbox" disabled/);
});

const d = { ...newDraft(makeWorkout(["bench"]), false, 1_000), restUntil: 100_000, restSourceSetId: "first" };
const open: RestAction = {
  type: "open", id: "open2", accountId: "a", workoutId: d.workout.id, startedAt: d.startedAt,
  previousDeadlines: [100_000, 135_000, 165_000], previousUntil: 165_000, until: 195_000,
  sourceSetId: "first", exerciseId: "bench", setId: d.workout.exercises[0].sets[1].id,
};

test("Android: commit all +30 taps on open, including a delayed first tap and already written prefix", () => {
  for (const restUntil of open.previousDeadlines!) {
    const prior = { ...d, restUntil };
    assert.ok(RestTimerAction.matches(prior, "a", open));
    const result = RestTimerAction.apply(prior, "a", open)!;
    assert.equal(result.restUntil, 195_000);
    assert.equal(result.restSourceSetId, "first");
    assert.equal(result.restFocus?.setId, open.setId);
    assert.equal(RestTimerAction.apply(result, "a", open), result);
    assert.equal(RestTimerAction.apply(prior, "a", { ...open, type: "extend" })?.restUntil, 195_000);
  }
});

test("Android: a different rest source, session, pause or manual deadline cannot be overwritten by an extension chain", () => {
  for (const change of [{ restUntil: 115_000 }, { restUntil: null }, { restUntil: 225_000 },
    { pausedRest: 30 }, { restSourceSetId: "second" }, { restSourceSetId: undefined }, { startedAt: 999 }, { editing: true }]) {
    const prior = { ...d, ...change };
    assert.equal(RestTimerAction.matches(prior, "a", open), false);
    assert.equal(RestTimerAction.apply(prior, "a", open), prior);
  }
  for (const change of [{ previousDeadlines: [100_000, 100_001, 165_000] }, { previousDeadlines: [165_000, 100_000] },
    { previousUntil: 100_000 }, { previousDeadlines: [] }, { until: NaN }, { until: 190_000 },
    { previousUntil: undefined, previousDeadlines: undefined, type: "extend" as const }]) {
    assert.equal(RestTimerAction.apply(d, "a", { ...open, ...change }), d);
  }
});
