package app.tyaga.journal;

import static org.junit.Assert.*;
import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35)
public class LockScreenSetsTest {
    private Context context;
    private AlarmManager alarms;
    private NotificationManager notices;
    private long start;

    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        start = System.currentTimeMillis() - 10_000;
        alarms = context.getSystemService(AlarmManager.class);
        notices = context.getSystemService(NotificationManager.class);
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        Shadows.shadowOf(alarms).setCanScheduleExactAlarms(true);
        RestTimerReceiver.prefs(context).edit().clear().putBoolean("enabled", true).commit();
        RestTimerPlugin.foreground = false;
        RestTimerReceiver.channel(context);
    }
    private JSONObject row(String id, int seconds) throws Exception {
        return new JSONObject().put("exerciseId", "bench").put("setId", id).put("label", "Жим · " + id)
            .put("detail", "60 кг × 8").put("signature", "signature-" + id).put("restSeconds", seconds);
    }
    private JSONObject plan(String owner, JSONObject... rows) throws Exception {
        JSONArray steps = new JSONArray();
        for (JSONObject row : rows) steps.put(row);
        return new JSONObject().put("accountId", owner).put("workoutId", "w").put("startedAt", start)
            .put("expiresAt", start + LockScreenSets.IDLE_MS).put("steps", steps);
    }
    private Notification card() { return Shadows.shadowOf(notices).getNotification(LockScreenSets.NOTICE); }
    private Intent intent() { return Shadows.shadowOf(card().actions[0].actionIntent).getSavedIntent(); }
    private String token() { return LockScreenSets.token(intent()); }
    private JSONArray events() throws Exception { return LockScreenSets.events(context, "alice"); }

    @Test public void waitingCardTimesTheSessionButNeverOffersToLogAnEmptySet() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 75)), start);
        String previous = token();
        JSONObject waiting = plan("alice").put("waiting", true).put("clockStart", start + 500);
        LockScreenSets.sync(context, waiting, start + 1000);
        assertEquals("Тренировка идёт", card().extras.getCharSequence(Notification.EXTRA_TITLE));
        assertTrue(card().extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER));
        assertEquals(start + 500, card().when);
        assertTrue(card().actions == null || card().actions.length == 0);
        assertFalse(LockScreenSets.complete(context, previous, start + 2000));
        assertEquals(0, events().length());
        LockScreenSets.sync(context, plan("alice", row("s1", 75)), start + 3000);
        assertEquals("Подход выполнен", card().actions[0].title);
        assertTrue(LockScreenSets.complete(context, token(), start + 4000));
        assertEquals(start + 79000, card().when);
        assertTrue(card().extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN));
    }

    @Test public void actualAndroidActionWorksWithNoActivityOrWebViewAndIsPrivate() throws Exception {
        JSONObject step = row("one", 90);
        assertFalse(LockScreenSets.sync(context, plan("alice", step, row("two", 60)), start));
        Notification card = card();
        assertEquals("Жим · one", card.extras.getCharSequence(Notification.EXTRA_TITLE));
        assertEquals("60 кг × 8", card.extras.getCharSequence(Notification.EXTRA_TEXT));
        assertEquals(Notification.VISIBILITY_PRIVATE, card.visibility);
        assertNotNull(card.publicVersion);
        assertTrue(card.publicVersion.actions == null || card.publicVersion.actions.length == 0);
        assertFalse(card.publicVersion.extras.toString().contains("60 кг"));
        Intent action = intent();
        assertEquals(RestTimerReceiver.class.getName(), action.getComponent().getClassName());
        long before = System.currentTimeMillis();
        new RestTimerReceiver().onReceive(context, action);
        JSONObject event = events().getJSONObject(0);
        assertEquals(step.toString(), event.getJSONObject("step").toString());
        assertTrue(event.getLong("completedAt") >= before);
        assertEquals(start, event.getLong("startedAt"));
        assertEquals(event.getLong("completedAt") + 90000, RestTimerReceiver.timer(context).getLong("until"));
        assertEquals("two", RestTimerReceiver.timer(context).getString("setId"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
        assertEquals("Жим · two", card().extras.getCharSequence(Notification.EXTRA_TITLE));
        // A new receiver in a cold process reads the same persisted state. No JS acknowledgement yet.
        new RestTimerReceiver().onReceive(context, action);
        assertEquals(1, events().length());
    }

    @Test public void recommendationGoesBackToEditorButDoesNotChangeAlarmOrPublicCard() throws Exception {
        JSONObject step = row("one", 165).put("restLabel", "Многосуставное · 2:45").put("restReason", "+15 с — почти до отказа");
        LockScreenSets.sync(context, plan("alice", step), start);
        assertFalse(card().publicVersion.extras.toString().contains("отказа"));
        assertTrue(LockScreenSets.complete(context, token(), start + 1000));
        assertEquals(step.toString(), events().getJSONObject(0).getJSONObject("step").toString());
        assertEquals(start + 166000, RestTimerReceiver.timer(context).getLong("until"));
    }

    @Test public void undoRetractsOnlyLatestUnclaimedReceiptAndNeverReusesTokens() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 90), row("s2", 45)), start);
        String first = token();
        assertTrue(LockScreenSets.complete(context, first, start + 1000));
        String second = token();
        assertTrue(LockScreenSets.complete(context, second, start + 4000));
        assertFalse(LockScreenSets.undo(context, first, start + 4100));
        Intent revert = Shadows.shadowOf(card().actions[1].actionIntent).getSavedIntent();
        assertEquals(LockScreenSets.UNDO, revert.getAction());
        new RestTimerReceiver().onReceive(context, revert);
        assertEquals(1, events().length());
        assertEquals(first, events().getJSONObject(0).getString("id"));
        assertEquals(start + 91000, RestTimerReceiver.timer(context).getLong("until"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
        assertEquals("Жим · s2", card().extras.getCharSequence(Notification.EXTRA_TITLE));
        assertNotEquals(second, token());
        assertFalse(LockScreenSets.complete(context, second, start + 15000));
        assertFalse(LockScreenSets.undo(context, second, start + 15000));
        assertTrue(LockScreenSets.complete(context, token(), System.currentTimeMillis() + 3000));
        assertEquals(2, events().length());
    }

    @Test public void undoBeforeDeliveryCancelsAlarmButBridgeClaimPermanentlyPreventsUndo() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 90)), start);
        String old = token();
        assertTrue(LockScreenSets.complete(context, old, start + 1000));
        assertEquals(0, LockScreenSets.claimEvents(context, "bob").length());
        assertTrue(LockScreenSets.undo(context, old, start + 3000));
        assertEquals(0, events().length());
        assertFalse(RestTimerReceiver.prefs(context).contains("timer"));
        assertTrue(Shadows.shadowOf(alarms).getScheduledAlarms().isEmpty());
        String latest = token();
        assertTrue(LockScreenSets.complete(context, latest, start + 6000));
        assertEquals(1, LockScreenSets.claimEvents(context, "alice").length());
        assertFalse(LockScreenSets.undo(context, latest, start + 7000));
        // WebView can die before acknowledging: it must see the exact same event on retry.
        assertEquals(latest, LockScreenSets.claimEvents(context, "alice").getJSONObject(0).getString("id"));
        assertEquals(1, card().actions.length);
        assertEquals("+30 с", card().actions[0].title);
    }

    @Test public void tappingCardOpensOnlyItsCurrentStepEvenWhenThereIsNoRest() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 90)), start);
        Intent open = Shadows.shadowOf(card().contentIntent).getSavedIntent();
        assertTrue(LockScreenSets.captureOpen(context, new Intent(open), start + 50));
        JSONObject request = new JSONObject(RestTimerReceiver.prefs(context).getString(LockScreenSets.OPEN_RECEIPT, "{}"));
        assertEquals("s1", request.getJSONObject("step").getString("setId"));
        assertEquals(start, request.getLong("startedAt"));
        assertFalse(RestTimerReceiver.prefs(context).contains("action"));
        assertFalse(RestTimerReceiver.prefs(context).contains("timer"));
        LockScreenSets.acknowledgeOpen(context, "another-action");
        assertTrue(RestTimerReceiver.prefs(context).contains(LockScreenSets.OPEN_RECEIPT));
        LockScreenSets.acknowledgeOpen(context, request.getString("id"));
        assertFalse(RestTimerReceiver.prefs(context).contains(LockScreenSets.OPEN_RECEIPT));
        LockScreenSets.sync(context, plan("alice", row("s2", 90)), start + 100);
        assertFalse(LockScreenSets.captureOpen(context, open, start + 200));
        assertEquals(0, events().length());
    }

    @Test public void repeatedTapsNeverMarkTheSameRowOrNextRowTwiceAndAckIsScoped() throws Exception {
        JSONObject p = plan("alice", row("s1", 15), row("s2", 45));
        LockScreenSets.sync(context, p, start);
        String first = token();
        assertTrue(LockScreenSets.complete(context, first, start + 1000));
        assertFalse(LockScreenSets.complete(context, first, start + 1100));
        String second = token();
        assertNotEquals(first, second);
        assertFalse(LockScreenSets.complete(context, second, start + 1200));
        assertTrue(LockScreenSets.sync(context, p, start + 3000));
        assertEquals(second, token()); // old foreground snapshot did not rewind the native plan
        assertTrue(LockScreenSets.protectsRest(context, "alice", "w"));
        assertTrue(LockScreenSets.protectsRest(context, "alice", ""));
        assertTrue(LockScreenSets.complete(context, second, start + 5000));
        assertEquals(start + 50_000, RestTimerReceiver.timer(context).getLong("until"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
        assertEquals(2, card().actions.length);
        assertEquals("+30 с", card().actions[0].title);
        assertEquals("Отменить отметку", card().actions[1].title);
        assertEquals(2, events().length());
        assertEquals(0, LockScreenSets.events(context, "bob").length());
        LockScreenSets.acknowledge(context, "bob", new JSONArray().put(first).put(second));
        assertEquals(2, events().length());
        LockScreenSets.acknowledge(context, "alice", new JSONArray().put(first));
        assertEquals(second, events().getJSONObject(0).getString("id"));
        LockScreenSets.acknowledge(context, "alice", new JSONArray().put(second));
        assertFalse(LockScreenSets.protectsRest(context, "alice", "w"));
        assertEquals(0, events().length());
    }

    @Test public void changedSnapshotExpiredPlanAndDisabledOrLoggedOutSessionCannotAcceptOldActions() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("old", 60)), start);
        String old = token();
        LockScreenSets.sync(context, plan("alice", row("changed", 60), row("last", 30)), start+100);
        assertFalse(LockScreenSets.complete(context, old, start+2000));
        String current = token();
        assertFalse(LockScreenSets.complete(context, current, start+LockScreenSets.IDLE_MS));
        assertNull(card());
        assertEquals(0, events().length());
        // New session/owner publishes a new token. Scoping a clear by the old id must leave it untouched.
        LockScreenSets.sync(context, plan("alice", row("new", 60)), start+1000);
        assertTrue(LockScreenSets.complete(context, token(), start+2000));
        LockScreenSets.clear(context, "alice", "w", start, false);
        assertEquals(1, events().length());
        assertNull(card());
        assertFalse(RestTimerReceiver.prefs(context).contains("timer"));
        LockScreenSets.sync(context, plan("bob", row("b", 45)), start+3000);
        String bob = token();
        LockScreenSets.clear(context, "alice", null, null, true);
        assertEquals(0, events().length());
        assertEquals(bob, token());
        LockScreenSets.disable(context);
        assertNull(card());
        assertFalse(LockScreenSets.complete(context, bob, start+4000));
    }

    @Test public void changingAccountAndRevokedNotificationPermissionDoNotAcceptStalePendingIntents() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("a", 30)), start);
        String alice = token();
        LockScreenSets.sync(context, plan("bob", row("b", 30)), start);
        assertFalse(LockScreenSets.complete(context, alice, start+5000));
        String bob = token();
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
        assertFalse(LockScreenSets.complete(context, bob, start+6000));
        assertEquals(0, LockScreenSets.events(context,"bob").length());
    }

    @Test public void revokingJustTheCardKeepsPendingReceiptAndRunningRestAndDoesNotConvertADoubleTap() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 75)), start);
        assertTrue(LockScreenSets.complete(context, token(), start + 1000));
        JSONObject timer = RestTimerReceiver.timer(context);
        assertFalse(LockScreenSets.mayExtend(context, timer, start + 1100));
        assertTrue(LockScreenSets.mayExtend(context, timer, start + 4000));
        LockScreenSets.clear(context, "alice", "w", start, false, true);
        assertNull(card());
        assertFalse(LockScreenSets.mayExtend(context, timer, start + 5000));
        assertEquals(1, events().length());
        assertEquals(start + 76000, RestTimerReceiver.timer(context).getLong("until"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
    }

    @Test public void revokingJustTheButtonPreservesTheLastRestUntilExplicitFinish() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("s1", 75)), start);
        String id = token();
        assertTrue(LockScreenSets.complete(context, id, start+1500));
        assertTrue(LockScreenSets.sync(context, plan("alice"), start+2000)); // receipt is not yet applied
        LockScreenSets.acknowledge(context, "alice", new JSONArray().put(id));
        assertFalse(LockScreenSets.sync(context, plan("alice"), start+2000));
        assertNull(card());
        assertEquals(start+76500, RestTimerReceiver.timer(context).getLong("until"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
        LockScreenSets.clear(context, "alice", "w", start, false);
        assertEquals(0, Shadows.shadowOf(alarms).getScheduledAlarms().size());
    }

    @Test public void replacementWithoutPreparedRowsRevokesOldWorkoutButKeepsItsReceipt() throws Exception {
        LockScreenSets.sync(context, plan("alice", row("a", 90), row("b", 45)), start);
        assertTrue(LockScreenSets.complete(context, token(), start+2000));
        String old = token();
        LockScreenSets.sync(context, plan("bob"), start+4000);
        assertEquals(old, token());
        LockScreenSets.sync(context, plan("alice").put("workoutId", "new"), start+5000);
        assertNull(card());
        assertFalse(LockScreenSets.complete(context, old, start+8000));
        assertFalse(RestTimerReceiver.prefs(context).contains("timer"));
        assertEquals(1, events().length());
    }

    @Test public void expiryRollsForwardAfterEveryRealTapAndOldTokenDoesNotReviveAfterResuming() throws Exception {
        long first = start + LockScreenSets.IDLE_MS - 1;
        LockScreenSets.sync(context, plan("alice", row("s1", 90), row("s2", 45), row("s3", 30)), start);
        assertTrue(LockScreenSets.complete(context, token(), first));
        assertTrue(LockScreenSets.complete(context, token(), first+LockScreenSets.IDLE_MS-1));
        String old = token();
        long expired = first+2*LockScreenSets.IDLE_MS;
        assertFalse(LockScreenSets.complete(context, old, expired));
        JSONArray receipts = events();
        LockScreenSets.acknowledge(context, "alice", new JSONArray().put(receipts.getJSONObject(0).getString("id")).put(receipts.getJSONObject(1).getString("id")));
        LockScreenSets.sync(context, plan("alice", row("s3", 30)).put("expiresAt", expired+LockScreenSets.IDLE_MS), expired);
        assertNotEquals(old, token());
        assertFalse(LockScreenSets.complete(context, old, expired+1));
    }

    @Test public void restFallbackSurvivesWithoutExactPermissionAndStaleOrMismatchedAlarmIsInert() throws Exception {
        Shadows.shadowOf(alarms).setCanScheduleExactAlarms(false);
        LockScreenSets.sync(context, plan("alice", row("a", 1)), start);
        long tappedAt = start+1;
        assertTrue(LockScreenSets.complete(context, token(), tappedAt));
        JSONObject timer = RestTimerReceiver.timer(context);
        assertFalse(timer.getBoolean("exact"));
        assertEquals(tappedAt+1000, timer.getLong("until"));
        RestTimerReceiver receiver = new RestTimerReceiver();
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", timer.getLong("until")));
        assertNull(Shadows.shadowOf(notices).getNotification(RestTimerReceiver.NOTICE));
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", timer.getLong("until"))
            .putExtra("lockAlarmId", timer.getString("lockAlarmId")));
        assertNotNull(Shadows.shadowOf(notices).getNotification(RestTimerReceiver.NOTICE));
    }
}
