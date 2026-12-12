package app.tyaga.journal;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;

/** A single durable timer survives suspension and ordinary process death. */
public class RestTimerReceiver extends BroadcastReceiver {
    static final String FIRE = "app.tyaga.journal.REST_FIRE";
    static final String EXTEND = "app.tyaga.journal.REST_EXTEND";
    static final String CHANNEL = "tyaga-rest-v1";
    static final int NOTICE = 7301;
    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("tyaga-rest-timer", Context.MODE_PRIVATE);
    }
    static boolean isEnabled(Context context) {
        return prefs(context).getBoolean("enabled", Build.VERSION.SDK_INT < 33);
    }
    static boolean permitted(Context context) {
        NotificationChannel channel=Build.VERSION.SDK_INT>=26?((NotificationManager)context.getSystemService(Context.NOTIFICATION_SERVICE)).getNotificationChannel(CHANNEL):null;
        return (channel==null||channel.getImportance()!=NotificationManager.IMPORTANCE_NONE) && (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && NotificationManagerCompat.from(context).areNotificationsEnabled();
    }
    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || ((AlarmManager) context.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
    }
    static void channel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Отдых между подходами", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Окончание отдыха и продление на 30 секунд");
            channel.enableVibration(true);
            ((NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(channel);
        }
    }
    static JSONObject timer(Context context) {
        try { return new JSONObject(prefs(context).getString("timer", "{}")); }
        catch (Exception ignored) { return new JSONObject(); }
    }
    private static final long NOTICE_LIFETIME_MS = 180000;

    static PendingIntent alarm(Context context, long until) {
        Intent intent = new Intent(context, RestTimerReceiver.class).setAction(FIRE)
            .setData(Uri.fromParts("tyaga-rest", Long.toString(until), null)).putExtra("until", until);
        return PendingIntent.getBroadcast(context, 7300, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static PendingIntent operation(Context context, JSONObject timer) {
        String id = timer.optString("lockAlarmId");
        long until = timer.optLong("until");
        if (id.isEmpty()) return alarm(context, until);
        Intent intent = new Intent(context, RestTimerReceiver.class).setAction(FIRE)
            .setData(Uri.fromParts("tyaga-rest", "set-" + id + "-" + until, null))
            .putExtra("until", until).putExtra("lockAlarmId", id);
        return PendingIntent.getBroadcast(context, 7300, intent, PendingIntent.FLAG_IMMUTABLE);
    }
    static void cancelAlarm(Context context, JSONObject timer) {
        if (timer.optLong("until") != 0) context.getSystemService(AlarmManager.class).cancel(operation(context, timer));
    }
    static void arm(Context context, JSONObject timer) throws Exception {
        long until = timer.getLong("until");
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent op = operation(context, timer);
        if (exact(context)) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, until, op);
                timer.put("exact", true);
                return;
            } catch (SecurityException permissionChanged) { /* Exact-alarm access changed since the check. */ }
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, until, op);
        timer.put("exact", false);
    }
    static void schedule(Context context, JSONObject timer) throws Exception {
        JSONObject previous = timer(context);
        arm(context, timer);
        if (!prefs(context).edit().putString("timer", timer.toString()).remove("action").commit()) {
            cancelAlarm(context, timer);
            throw new Exception("Не удалось сохранить таймер");
        }
        if (previous.optLong("until") != timer.getLong("until") || !previous.optString("lockAlarmId").equals(timer.optString("lockAlarmId")))
            cancelAlarm(context, previous);
    }
    static void clear(Context context) {
        cancelAlarm(context, timer(context));
        NotificationManagerCompat.from(context).cancel(NOTICE);
        prefs(context).edit().remove("timer").remove("action").apply();
    }
    static void action(Context context, JSONObject timer, String type) throws Exception {
        JSONObject action = new JSONObject(timer.toString());
        action.put("type", type).put("id", java.util.UUID.randomUUID().toString());
        if (!prefs(context).edit().putString("action", action.toString()).commit()) throw new Exception("Не удалось сохранить действие таймера");
    }
    static void showTest(Context context) {
        if (!permitted(context)) return;
        channel(context);
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 7303, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_rest_timer)
            .setContentTitle("Тяга · тест уведомлений")
            .setContentText("Сигнал об окончании отдыха работает")
            .setContentIntent(content).setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        NotificationManagerCompat.from(context).notify(NOTICE, notification.build());
    }
    static void show(Context context, JSONObject timer, boolean extended) {
        if (!permitted(context)) return;
        channel(context);
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("tyaga.rest.open", true)
            .putExtra("tyaga.rest.account", timer.optString("accountId"))
            .putExtra("tyaga.rest.workout", timer.optString("workoutId"))
            .putExtra("tyaga.rest.until", timer.optLong("until"))
            .setData(Uri.fromParts("tyaga-rest", "open-" + timer.optLong("until"), null));
        PendingIntent content = PendingIntent.getActivity(context, 7301, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent extend = new Intent(context, RestTimerReceiver.class).setAction(EXTEND)
            .setData(Uri.fromParts("tyaga-rest", "extend-" + timer.optLong("until"), null))
            .putExtra("until", timer.optLong("until")).putExtra("lockAlarmId", timer.optString("lockAlarmId"));
        PendingIntent more = PendingIntent.getBroadcast(context, 7302, extend, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String exName = timer.optString("exerciseName", "").trim();
        String bodyText = exName.isEmpty() ? "Вернуться к следующему подходу" : exName + " · следующий подход";
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_rest_timer)
            .setContentTitle(extended ? "Отдых продлён на 30 секунд" : "Отдых завершён")
            .setContentText(bodyText)
            .setContentIntent(content).setAutoCancel(true).setOnlyAlertOnce(extended)
            .setDefaults(extended ? 0 : NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setTimeoutAfter(NOTICE_LIFETIME_MS)
            .addAction(0, "+30 с", more);
        if (extended) notification.setWhen(timer.optLong("until")).setUsesChronometer(true).setChronometerCountDown(true);
        NotificationManagerCompat.from(context).notify(NOTICE, notification.build());
    }
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        synchronized (LockScreenSets.class) {
            try {
                long now = System.currentTimeMillis();
                if (LockScreenSets.COMPLETE.equals(intent.getAction())) {
                    LockScreenSets.complete(context, LockScreenSets.token(intent), now);
                    return;
                }
                if (!isEnabled(context) || !permitted(context)) return;
                JSONObject timer = timer(context);
                long until = timer.optLong("until", 0);
                String generation = intent.getStringExtra("lockAlarmId");
                if (until == 0 || intent.getLongExtra("until", -1) != until || now > until + NOTICE_LIFETIME_MS ||
                    !timer.optString("lockAlarmId").equals(generation == null ? "" : generation)) return;
                if (EXTEND.equals(intent.getAction())) {
                    timer.put("previousUntil", until).put("until", Math.max(now, until) + 30000);
                    schedule(context, timer);
                    action(context, timer, "extend");
                    show(context, timer, true);
                    LockScreenSets.refresh(context);
                } else if (FIRE.equals(intent.getAction()) && until <= now + 1000 && prefs(context).getLong("firedUntil", 0) != until) {
                    prefs(context).edit().putLong("firedUntil", until).apply();
                    if (!RestTimerPlugin.foreground || !prefs(context).getBoolean("inWorkout", false)) show(context, timer, false);
                    LockScreenSets.refresh(context);
                }
            } catch (Exception failure) {
                // No network or WebView fallback from a lock-screen tap. Never log private payloads.
                android.util.Log.w("TyagaRest", "Не удалось обработать уведомление тренировки: " + failure.getClass().getSimpleName());
            }
        }
    }
}
