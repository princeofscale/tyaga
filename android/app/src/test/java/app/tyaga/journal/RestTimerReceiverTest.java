package app.tyaga.journal;

import static org.junit.Assert.*;
import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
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
public class RestTimerReceiverTest {
    private Context context;
    private AlarmManager alarms;
    private NotificationManager notifications;
    @Before public void prepare() {
        context=RuntimeEnvironment.getApplication();
        alarms=(AlarmManager)context.getSystemService(Context.ALARM_SERVICE);
        notifications=(NotificationManager)context.getSystemService(Context.NOTIFICATION_SERVICE);
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        Shadows.shadowOf(alarms).setCanScheduleExactAlarms(true);
        RestTimerReceiver.prefs(context).edit().clear().putBoolean("enabled",true).commit();
        RestTimerPlugin.foreground=false;
    }
    private JSONObject timer(long until) throws Exception {
        return new JSONObject().put("accountId","owner").put("workoutId","workout").put("until",until).put("exerciseId","bench").put("setId","next-set");
    }
    @Test public void testNotificationReflectsPermissionAtTheTimeOfPosting() {
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).denyPermissions(Manifest.permission.POST_NOTIFICATIONS);
        assertFalse(RestTimerReceiver.showTest(context));
        assertNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.TEST_NOTICE));
        Shadows.shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.POST_NOTIFICATIONS);
        assertTrue(RestTimerReceiver.showTest(context));
        assertNotNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.TEST_NOTICE));
    }
    @Test public void deadlineIsDurableAndCancellationRemovesAlarmAndAction() throws Exception {
        JSONObject timer=timer(System.currentTimeMillis()+60000);
        RestTimerReceiver.schedule(context,timer);
        assertEquals(timer.getLong("until"),RestTimerReceiver.timer(context).getLong("until"));
        assertEquals(1,Shadows.shadowOf(alarms).getScheduledAlarms().size());
        RestTimerReceiver.action(context,timer,"open");
        RestTimerReceiver.clear(context);
        assertTrue(Shadows.shadowOf(alarms).getScheduledAlarms().isEmpty());
        assertFalse(RestTimerReceiver.prefs(context).contains("timer"));
        assertFalse(RestTimerReceiver.prefs(context).contains("action"));
    }
    @Test public void backgroundCompletionNotifiesAndExtendKeepsTheNextSetWhileOldAlarmIsIgnored() throws Exception {
        long until=System.currentTimeMillis()-1000;
        RestTimerReceiver.schedule(context,timer(until));
        RestTimerReceiver receiver=new RestTimerReceiver();
        receiver.onReceive(context,new Intent(RestTimerReceiver.FIRE).putExtra("until",until));
        Notification done=Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE);
        assertNotNull(done);
        assertEquals("Отдых завершён",done.extras.getCharSequence(Notification.EXTRA_TITLE));
        assertEquals("+30 с",done.actions[0].title);
        assertEquals(MainActivity.class.getName(),Shadows.shadowOf(done.contentIntent).getSavedIntent().getComponent().getClassName());
        receiver.onReceive(context,new Intent(RestTimerReceiver.EXTEND).putExtra("until",until));
        JSONObject extended=RestTimerReceiver.timer(context);
        assertTrue(extended.getLong("until")>=System.currentTimeMillis()+29000);
        assertEquals("next-set",extended.getString("setId"));
        JSONObject action=new JSONObject(RestTimerReceiver.prefs(context).getString("action","{}"));
        assertEquals("extend",action.getString("type"));
        assertEquals(until,action.getLong("previousUntil"));
        assertEquals(1,Shadows.shadowOf(alarms).getScheduledAlarms().size());
        receiver.onReceive(context,new Intent(RestTimerReceiver.FIRE).putExtra("until",until));
        assertEquals("Отдых продлён на 30 секунд",Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE).extras.getCharSequence(Notification.EXTRA_TITLE));
    }
    @Test public void twoOfflineExtensionsAndOpenKeepExactHistoryUntilCorrectAcknowledgement() throws Exception {
        long initial = System.currentTimeMillis() - 1500;
        RestTimerReceiver.schedule(context, timer(initial).put("timerId", "a").put("sourceSetId", "source"));
        RestTimerReceiver receiver = new RestTimerReceiver();
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", initial).putExtra("lockAlarmId", "a"));
        Intent first = Shadows.shadowOf(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE).actions[0].actionIntent).getSavedIntent();
        receiver.onReceive(context, first);
        JSONObject once = new JSONObject(RestTimerReceiver.prefs(context).getString("action", "{}"));
        long next = once.getLong("until");
        receiver.onReceive(context, first);
        assertEquals(next, RestTimerReceiver.timer(context).getLong("until"));
        Intent second = Shadows.shadowOf(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE).actions[0].actionIntent).getSavedIntent();
        receiver.onReceive(context, second);
        JSONObject twice = RestTimerReceiver.timer(context);
        assertEquals(next + 30000, twice.getLong("until"));
        assertEquals(2, twice.getJSONArray("previousDeadlines").length());
        assertEquals(initial, twice.getJSONArray("previousDeadlines").getLong(0));
        assertEquals(next, twice.getJSONArray("previousDeadlines").getLong(1));
        RestTimerReceiver.action(context, twice, "open");
        RestTimerReceiver.acknowledge(context, once.getString("id"));
        JSONObject opened = new JSONObject(RestTimerReceiver.prefs(context).getString("action", "{}"));
        assertEquals("open", opened.getString("type"));
        assertEquals("source", opened.getString("sourceSetId"));
        assertTrue(RestTimerReceiver.containsDeadline(opened, initial));
        RestTimerReceiver.acknowledge(context, opened.getString("id"));
        assertFalse(RestTimerReceiver.prefs(context).contains("action"));
        assertFalse(RestTimerReceiver.timer(context).has("previousDeadlines"));
        assertEquals(1, Shadows.shadowOf(alarms).getScheduledAlarms().size());
    }

    @Test public void sameDeadlineDifferentTimerRejectsStaleActionAndSettingsOpenIndependentChannels() throws Exception {
        long until = System.currentTimeMillis() + 30000;
        JSONObject stale = timer(until).put("timerId", "old");
        Intent action = Shadows.shadowOf(RestTimerReceiver.more(context, stale, false)).getSavedIntent();
        RestTimerReceiver.schedule(context, timer(until).put("timerId", "new"));
        new RestTimerReceiver().onReceive(context, action);
        assertEquals(until, RestTimerReceiver.timer(context).getLong("until"));
        assertFalse(RestTimerReceiver.prefs(context).contains("action"));
        assertEquals(RestTimerReceiver.CHANNEL, RestTimerPlugin.settingsIntent(context, "restChannel").getStringExtra(android.provider.Settings.EXTRA_CHANNEL_ID));
        assertEquals(LockScreenSets.CHANNEL, RestTimerPlugin.settingsIntent(context, "lockChannel").getStringExtra(android.provider.Settings.EXTRA_CHANNEL_ID));
    }

    @Test public void backgroundDoesNotReannounceAnOldOrAlreadyDeliveredAlarm() throws Exception {
        RestTimerReceiver receiver = new RestTimerReceiver();
        long stale = System.currentTimeMillis() - 181000;
        RestTimerReceiver.schedule(context, timer(stale));
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", stale));
        assertNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE));

        long until = System.currentTimeMillis() - 1000;
        RestTimerReceiver.schedule(context, timer(until));
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", until));
        assertNotNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE));
        notifications.cancel(RestTimerReceiver.NOTICE);
        receiver.onReceive(context, new Intent(RestTimerReceiver.FIRE).putExtra("until", until));
        assertNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE));
    }

    @Test public void disabledOrForegroundTimerDoesNotDuplicateTheInAppAlert() throws Exception {
        long until=System.currentTimeMillis()-1000;
        RestTimerReceiver.schedule(context,timer(until));
        RestTimerReceiver.prefs(context).edit().putBoolean("enabled",false).commit();
        new RestTimerReceiver().onReceive(context,new Intent(RestTimerReceiver.FIRE).putExtra("until",until));
        assertNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE));
        RestTimerReceiver.prefs(context).edit().putBoolean("enabled",true).putBoolean("inWorkout",true).commit();
        RestTimerPlugin.foreground=true;
        new RestTimerReceiver().onReceive(context,new Intent(RestTimerReceiver.FIRE).putExtra("until",until));
        assertNull(Shadows.shadowOf(notifications).getNotification(RestTimerReceiver.NOTICE));
    }
}
