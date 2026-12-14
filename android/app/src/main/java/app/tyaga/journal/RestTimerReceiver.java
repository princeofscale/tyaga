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
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** A single durable timer survives suspension and ordinary process death. */
public class RestTimerReceiver extends BroadcastReceiver {
    static final String FIRE = "app.tyaga.journal.REST_FIRE";
    static final String EXTEND = "app.tyaga.journal.REST_EXTEND";
    static final String CHANNEL = "tyaga-rest-v1";
    static final int NOTICE = 7301;
    static final int TEST_NOTICE = 7305;
    private static final long NOTICE_LIFETIME_MS = 180000;

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("tyaga-rest-timer", Context.MODE_PRIVATE);
    }
    static boolean isEnabled(Context context) {
        return prefs(context).getBoolean("enabled", Build.VERSION.SDK_INT < 33);
    }
    static boolean notificationsAllowed(Context context) {
        return (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && NotificationManagerCompat.from(context).areNotificationsEnabled();
    }
    static boolean channelEnabled(Context context, String channelId) {
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(channelId);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
    static boolean permitted(Context context) {
        return notificationsAllowed(context) && channelEnabled(context, CHANNEL);
    }
    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }
    static void channel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Отдых между подходами", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Окончание отдыха и продление на 30 секунд");
            channel.enableVibration(true);
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }
    static JSONObject timer(Context context) {
        try { return new JSONObject(prefs(context).getString("timer", "{}")); }
        catch (Exception ignored) { return new JSONObject(); }
    }
    static String generation(JSONObject timer) {
        return timer.optString("timerId", timer.optString("lockAlarmId"));
    }
    static PendingIntent alarm(Context context, long until) {
        Intent intent = new Intent(context, RestTimerReceiver.class).setAction(FIRE)
            .setData(Uri.fromParts("tyaga-rest", Long.toString(until), null)).putExtra("until", until);
        return PendingIntent.getBroadcast(context, 7300, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static PendingIntent operation(Context context, JSONObject timer) {
        String id = generation(timer);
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
        persist(context, timer, false);
    }
    private static void persist(Context context, JSONObject timer, boolean extending) throws Exception {
        JSONObject previous = timer(context);
        arm(context, timer);
        // A crash cannot leave a new deadline without its corresponding WebView receipt.
        SharedPreferences.Editor edit = prefs(context).edit().putString("timer", timer.toString()).remove("firedUntil");
        if (extending) edit.putString("action", receipt(timer, "extend").toString());
        else edit.remove("action");
        if (!edit.commit()) {
            cancelAlarm(context, timer);
            throw new Exception("Не удалось сохранить таймер");
        }
        if (previous.optLong("until") != timer.getLong("until") || !generation(previous).equals(generation(timer)))
            cancelAlarm(context, previous);
    }
    static void clear(Context context) {
        cancelAlarm(context, timer(context));
        NotificationManagerCompat.from(context).cancel(NOTICE);
        prefs(context).edit().remove("timer").remove("action").remove("firedUntil").apply();
    }
    private static JSONObject receipt(JSONObject timer, String type) throws Exception {
        return new JSONObject(timer.toString()).put("type", type).put("id", UUID.randomUUID().toString());
    }
    static void action(Context context, JSONObject timer, String type) throws Exception {
        if (!prefs(context).edit().putString("action", receipt(timer, type).toString()).commit())
            throw new Exception("Не удалось сохранить действие таймера");
    }
    static void acknowledge(Context context, String id) throws Exception {
        synchronized (LockScreenSets.class) {
            if (id == null || id.isEmpty()) return;
            SharedPreferences p = prefs(context);
            JSONObject event = new JSONObject(p.getString("action", "{}"));
            if (!id.equals(event.optString("id"))) return; // A later tap may have replaced this receipt.
            JSONObject timer = timer(context);
            SharedPreferences.Editor edit = p.edit().remove("action");
            if (timer.optLong("until") == event.optLong("until") && generation(timer).equals(generation(event))) {
                timer.remove("previousDeadlines");
                timer.remove("previousUntil");
                if ("open".equals(event.optString("type"))) timer.remove("extendedNotice");
                edit.putString("timer", timer.toString());
            }
            if (!edit.commit()) throw new Exception("Не удалось подтвердить таймер");
        }
    }
    static boolean containsDeadline(JSONObject timer, long until) {
        JSONArray chain = timer.optJSONArray("previousDeadlines");
        if (chain == null) return timer.optLong("previousUntil", -1) == until;
        for (int i = 0; i < chain.length(); i++) if (chain.optLong(i) == until) return true;
        return false;
    }
    // Permission may be revoked after checking a channel but before posting.
    // Never lose a durable set receipt just because its card cannot be drawn.
    static boolean post(Context context, int id, NotificationCompat.Builder notification) {
        if (!notificationsAllowed(context)) return false;
        try {
            NotificationManagerCompat.from(context).notify(id, notification.build());
            return true;
        } catch (SecurityException permissionChanged) {
            return false;
        }
    }
    static boolean showTest(Context context) {
        channel(context);
        if (!permitted(context)) return false;
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(context, 7303, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_rest_timer)
            .setContentTitle("Тяга · тест уведомлений")
            .setContentText("Проверка канала «Отдых между подходами»")
            .setContentIntent(content).setAutoCancel(true).setTimeoutAfter(30000)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        return post(context, TEST_NOTICE, notification);
    }
    static PendingIntent more(Context context, JSONObject timer, boolean fromCard) {
        String id = generation(timer);
        long until = timer.optLong("until");
        Intent extend = new Intent(context, RestTimerReceiver.class).setAction(EXTEND)
            .setData(Uri.fromParts("tyaga-rest", (fromCard ? "card-" : "extend-") + id + "-" + until, null))
            .putExtra("until", until).putExtra("lockAlarmId", id).putExtra("card", fromCard);
        return PendingIntent.getBroadcast(context, 7302, extend, PendingIntent.FLAG_IMMUTABLE);
    }
    static void show(Context context, JSONObject timer, boolean extended) {
        channel(context);
        if (!permitted(context)) return;
        String id = generation(timer);
        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("tyaga.rest.open", true)
            .putExtra("tyaga.rest.account", timer.optString("accountId"))
            .putExtra("tyaga.rest.workout", timer.optString("workoutId"))
            .putExtra("tyaga.rest.until", timer.optLong("until"))
            .putExtra("tyaga.rest.generation", id)
            .setData(Uri.fromParts("tyaga-rest", "open-" + id + "-" + timer.optLong("until"), null));
        PendingIntent content = PendingIntent.getActivity(context, 7301, open, PendingIntent.FLAG_IMMUTABLE);
        String exName = timer.optString("exerciseName", "").trim();
        String bodyText = exName.isEmpty() ? "Вернуться к тренировке" : exName + " · следующий подход";
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_rest_timer)
            .setContentTitle(extended ? "Отдых продлён на 30 секунд" : "Отдых завершён")
            .setContentText(bodyText).setLocalOnly(true)
            .setContentIntent(content).setAutoCancel(true).setOnlyAlertOnce(extended)
            .setDefaults(extended ? 0 : NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setTimeoutAfter(NOTICE_LIFETIME_MS)
            .addAction(0, "+30 с", more(context, timer, false));
        if (extended) notification.setWhen(timer.optLong("until")).setUsesChronometer(true).setChronometerCountDown(true);
        post(context, NOTICE, notification);
    }
    private static void extend(Context c, JSONObject timer, long now, boolean fromCard) throws Exception {
        long until = timer.getLong("until"), next = Math.max(now, until) + 30000;
        if (next > now + 7200000) return;
        JSONArray prior = timer.optJSONArray("previousDeadlines");
        if (prior == null) {
            prior = new JSONArray();
            if (timer.has("previousUntil")) prior.put(timer.getLong("previousUntil"));
        }
        if (prior.length() >= 240) return;
        timer.put("previousDeadlines", prior.put(until)).put("previousUntil", until).put("until", next)
            .put("extendedNotice", !fromCard);
        persist(c, timer, true);
        if (!fromCard) show(c, timer, true);
        LockScreenSets.refresh(c);
        RestTimerPlugin.signalLockSet();
    }
    @Override public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        try {
            synchronized (LockScreenSets.class) {
                long now = System.currentTimeMillis();
                if (LockScreenSets.COMPLETE.equals(intent.getAction())) {
                    LockScreenSets.complete(context, LockScreenSets.token(intent), now);
                    return;
                }
                if (LockScreenSets.UNDO.equals(intent.getAction())) {
                    LockScreenSets.undo(context, LockScreenSets.token(intent), now);
                    return;
                }
                if (!isEnabled(context) || !notificationsAllowed(context)) return;
                channel(context);
                JSONObject timer = timer(context);
                long until = timer.optLong("until", 0);
                String id = intent.getStringExtra("lockAlarmId");
                if (until == 0 || intent.getLongExtra("until", -1) != until || now > until + NOTICE_LIFETIME_MS ||
                    !generation(timer).equals(id == null ? "" : id)) return;
                if (EXTEND.equals(intent.getAction())) {
                    boolean fromCard = intent.getBooleanExtra("card", false);
                    if (fromCard ? !LockScreenSets.mayExtend(context, timer, now) : !permitted(context)) return;
                    extend(context, timer, now, fromCard);
                } else if (FIRE.equals(intent.getAction()) && until <= now + 1000 && prefs(context).getLong("firedUntil", 0) != until) {
                    prefs(context).edit().putLong("firedUntil", until).apply();
                    if (!RestTimerPlugin.foreground || !prefs(context).getBoolean("inWorkout", false)) show(context, timer, false);
                    LockScreenSets.refresh(context);
                }
            }
        } catch (Exception failure) {
            // No network or WebView fallback from a lock-screen tap. Never log private payloads.
            android.util.Log.w("TyagaRest", "Не удалось обработать уведомление тренировки: " + failure.getClass().getSimpleName());
        } finally {
            AndroidWidgetProvider.refreshRest(context);
        }
    }
}
