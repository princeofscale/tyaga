package app.tyaga.journal;

import static org.junit.Assert.*;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import android.view.View;
import android.widget.Chronometer;
import android.widget.FrameLayout;
import android.widget.TextView;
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
@Config(sdk = 35)
public final class AndroidWidgetTest {
    private Context context;
    private long now;
    @Before public void setup() {
        context = RuntimeEnvironment.getApplication();
        now = System.currentTimeMillis();
        context.getSharedPreferences("tyaga-home-widget", Context.MODE_PRIVATE).edit().clear().commit();
        RestTimerReceiver.prefs(context).edit().clear().commit();
    }
    private JSONObject draft() throws Exception {
        return new JSONObject().put("ready", true).put("accountId", "a").put("workoutId", "w")
            .put("startedAt", now - 60_000).put("until", now + 90_000);
    }
    private View card(JSONObject state, boolean home) {
        return AndroidWidgetProvider.render(context, state, home, now).apply(context, new FrameLayout(context));
    }

    @Test public void actualWallDeadlineBecomesElapsedRealtimeAndNonHomeGetsNoData() throws Exception {
        JSONObject state = WidgetSnapshot.from(draft(), now);
        long before = SystemClock.elapsedRealtime();
        Chronometer timer = card(state, true).findViewById(R.id.tyaga_widget_timer);
        assertEquals(View.VISIBLE, timer.getVisibility());
        assertTrue(timer.isCountDown());
        assertTrue(timer.getBase() >= before + 90_000 && timer.getBase() <= SystemClock.elapsedRealtime() + 90_000);
        View other = card(state, false);
        assertEquals(View.GONE, other.findViewById(R.id.tyaga_widget_timer).getVisibility());
        assertEquals(context.getString(R.string.tyaga_widget_open), ((TextView) other.findViewById(R.id.tyaga_widget_action)).getText().toString());
        // Never set the actual plan title, even on a hidden view in a non-home host.
        JSONObject plan = new JSONObject().put("planName", "Private plan").put("dayEnd", now + 40_000);
        assertEquals("Private plan", ((TextView) card(plan, true).findViewById(R.id.tyaga_widget_title)).getText().toString());
        assertNotEquals("Private plan", ((TextView) card(plan, false).findViewById(R.id.tyaga_widget_title)).getText().toString());
        assertNotEquals("Private plan", ((TextView) card(plan.put("dayEnd", now), true).findViewById(R.id.tyaga_widget_title)).getText().toString());
        for (JSONObject stopped : new JSONObject[]{draft().put("paused", true), draft().put("editing", true), draft().put("until", now)}) {
            assertEquals(View.GONE, card(WidgetSnapshot.from(stopped, now), true).findViewById(R.id.tyaga_widget_timer).getVisibility());
        }
    }

    @Test public void sessionSurvivesColdLoadAndFinishOrNewOwnerRemovesIt() throws Exception {
        AndroidWidgetProvider.publish(context, draft().put("notes", "secret"));
        AndroidWidgetProvider.publish(context, new JSONObject().put("accountId", "a").put("ready", false));
        JSONObject saved = AndroidWidgetProvider.read(context);
        assertEquals("w", saved.getString("workoutId"));
        assertFalse(saved.has("notes"));
        AndroidWidgetProvider.publish(context, new JSONObject().put("accountId", "b").put("ready", false));
        assertEquals(0, AndroidWidgetProvider.read(context).length());
        AndroidWidgetProvider.publish(context, draft());
        AndroidWidgetProvider.publish(context, new JSONObject().put("accountId", "a").put("ready", true));
        assertEquals(0, AndroidWidgetProvider.read(context).length());
    }

    @Test public void nativeExtensionTapsAndUndoStayInOneSession() throws Exception {
        JSONObject state = WidgetSnapshot.from(draft(), now);
        JSONObject extended = draft().put("until", now + 150_000)
            .put("previousDeadlines", new JSONArray().put(now + 90_000).put(now + 120_000));
        assertTrue(WidgetSnapshot.applyRest(state, extended, now));
        assertEquals(now + 150_000, state.getLong("until"));
        JSONObject lock = draft().put("lockAlarmId", "receipt").put("until", now + 30_000);
        assertFalse(WidgetSnapshot.applyRest(state, new JSONObject(lock.toString()).put("workoutId", "z"), now));
        assertFalse(WidgetSnapshot.applyRest(state, new JSONObject(lock.toString()).put("accountId", "b"), now));
        assertFalse(WidgetSnapshot.applyRest(state, new JSONObject(lock.toString()).put("startedAt", now), now));
        assertTrue(WidgetSnapshot.applyRest(state, lock, now));
        assertEquals(now + 30_000, state.getLong("until"));
        assertTrue(WidgetSnapshot.applyRest(state, draft(), now));
        assertEquals(now + 90_000, state.getLong("until"));
        assertTrue(WidgetSnapshot.applyRest(state, lock, now));
        assertTrue(WidgetSnapshot.applyRest(state, new JSONObject(), now));
        assertFalse(state.has("until"));
        assertFalse(WidgetSnapshot.applyRest(state, extended, now));
    }

    @Test public void midnightUsesJournalZoneEvenOnAShortDay() {
        long start = java.time.Instant.parse("2026-03-28T23:00:00Z").toEpochMilli();
        assertEquals(start + 23 * 3_600_000L, WidgetSnapshot.dayEnd("2026-03-29", "Europe/Berlin", start));
        assertEquals(0, WidgetSnapshot.dayEnd("2026-03-28", "Europe/Berlin", start));
    }

    @Test public void privateTrampolineRejectsDataAndHistoryAndDoesNotForwardSuppliedExtras() {
        Intent action = new Intent("app.tyaga.journal.LAUNCH_WEIGHT").putExtra("route", "javascript:alert(1)");
        assertEquals("weight", WidgetLaunchActivity.destination(action));
        assertNull(WidgetLaunchActivity.destination(new Intent("app.tyaga.journal.REST_EXTEND")));
        assertNull(WidgetLaunchActivity.destination(new Intent(action).setData(Uri.parse("https://example.invalid/"))));
        assertNull(WidgetLaunchActivity.destination(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)));
        card(new JSONObject(), true);
        PendingIntent tap = PendingIntent.getActivity(context, 8400, new Intent(context, WidgetLaunchActivity.class)
            .setAction(WidgetLaunchActivity.TODAY), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE);
        assertNotNull(tap);
        Intent opened = Shadows.shadowOf(tap).getSavedIntent();
        assertEquals(WidgetLaunchActivity.class.getName(), opened.getComponent().getClassName());
        assertEquals("today", WidgetLaunchActivity.destination(opened));
        assertNull(opened.getData());
        assertNull(opened.getExtras());
    }

    @Test public void deferredColdStartActionCannotClearANewerLaunch() throws Exception {
        assertTrue(AndroidWidgetPlugin.offer("progress"));
        String first = AndroidWidgetPlugin.pending().getString("id");
        assertFalse(AndroidWidgetPlugin.offer("progress"));
        assertTrue(AndroidWidgetPlugin.offer("weight"));
        AndroidWidgetPlugin.acknowledge(first);
        assertEquals("weight", AndroidWidgetPlugin.pending().getString("route"));
        AndroidWidgetPlugin.acknowledge(AndroidWidgetPlugin.pending().getString("id"));
        assertFalse(AndroidWidgetPlugin.pending().has("id"));
    }
}
