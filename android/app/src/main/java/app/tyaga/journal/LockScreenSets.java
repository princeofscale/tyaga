package app.tyaga.journal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Private, bounded native execution plan and durable inbox for an opted-in workout. No WebView is needed to tap.
 * Its class monitor also serializes legacy bridge sync/disable and receiver callbacks, which run on different threads. */
final class LockScreenSets {
    static final String COMPLETE = "app.tyaga.journal.COMPLETE_PLANNED_SET";
    static final int NOTICE = 7304;
    static final String CHANNEL = "tyaga-active-workout-v1";
    private static final String PLAN = "lockSetPlanV1", EVENTS = "lockSetEventsV1", SCHEME = "tyaga-lock-set";
    private static final int MAX_STEPS = 64, MAX_EVENTS = 900;
    static final long IDLE_MS = 30L * 60_000, TAP_GUARD_MS = 2000;

    private LockScreenSets() {}
    private static SharedPreferences prefs(Context c) { return RestTimerReceiver.prefs(c); }
    private static JSONObject plan(Context c) throws JSONException {
        return new JSONObject(prefs(c).getString(PLAN, "{}"));
    }
    private static JSONArray inbox(Context c) throws JSONException {
        return new JSONArray(prefs(c).getString(EVENTS, "[]"));
    }
    private static void commit(SharedPreferences.Editor editor) throws Exception {
        if (!editor.commit()) throw new Exception("Не удалось записать действие на устройстве");
    }
    private static String text(JSONObject obj, String key, int limit) throws JSONException {
        Object raw = obj.opt(key);
        if (!(raw instanceof String) || ((String)raw).trim().isEmpty() || ((String)raw).length() > limit)
            throw new JSONException("Некорректное поле: " + key);
        return (String)raw;
    }
    private static long integer(JSONObject obj, String key, long min, long max) throws JSONException {
        Object raw = obj.opt(key);
        if (!(raw instanceof Number)) throw new JSONException("Некорректное число: " + key);
        long n = ((Number)raw).longValue();
        if (((Number)raw).doubleValue() != (double)n || n < min || n > max) throw new JSONException("Число вне диапазона: " + key);
        return n;
    }
    private static boolean sameSession(JSONObject a, JSONObject b) {
        return a.has("startedAt") && a.optLong("startedAt") == b.optLong("startedAt", -1)
            && a.optString("accountId").equals(b.optString("accountId")) && a.optString("workoutId").equals(b.optString("workoutId"));
    }
    private static JSONObject scope(JSONObject obj) throws JSONException {
        return new JSONObject().put("accountId", text(obj, "accountId", 160)).put("workoutId", text(obj, "workoutId", 80))
            .put("startedAt", integer(obj, "startedAt", 0, 8_640_000_000_000_000L));
    }
    private static JSONArray validatedSteps(JSONArray input) throws JSONException {
        if (input.length() > MAX_STEPS) throw new JSONException("План превышает 64 подхода");
        Set<String> seen = new HashSet<>();
        JSONArray result = new JSONArray();
        for (int i=0; i<input.length(); i++) {
            JSONObject row = input.getJSONObject(i);
            String setId = text(row, "setId", 80);
            if (!seen.add(setId)) throw new JSONException("Подходы дублируются");
            result.put(new JSONObject().put("exerciseId", text(row, "exerciseId", 80)).put("setId", setId)
                .put("label", text(row, "label", 200)).put("detail", text(row, "detail", 240))
                .put("signature", text(row, "signature", 2048)).put("restSeconds", integer(row, "restSeconds", 1, 600)));
        }
        return result;
    }
    private static boolean hasPending(JSONArray events, JSONObject source) throws JSONException {
        for (int i=0; i<events.length(); i++) if (sameSession(events.getJSONObject(i), source)) return true;
        return false;
    }
    static synchronized boolean protectsRest(Context c, String accountId, String workoutId) throws JSONException {
        JSONObject timer = RestTimerReceiver.timer(c);
        return timer.has("lockAlarmId") && accountId.equals(timer.optString("accountId")) &&
            (workoutId.isEmpty() || workoutId.equals(timer.optString("workoutId"))) && hasPending(inbox(c), timer);
    }

    // 'blocked' asks JS to drain, persist and acknowledge before publishing another snapshot.
    static synchronized boolean sync(Context c, JSONObject input, long now) throws Exception {
        JSONObject fresh = scope(input), old = plan(c);
        long expires = Math.min(integer(input, "expiresAt", 1, Long.MAX_VALUE), now + IDLE_MS);
        JSONArray steps = validatedSteps(input.getJSONArray("steps"));
        channel(c);
        if (!available(c)) {
            if (old.has("token")) commit(prefs(c).edit().remove(PLAN));
            hide(c);
            return false;
        }
        if (hasPending(inbox(c), fresh)) return true;
        if (sameSession(old, fresh) && old.optLong("lastTap", 0) > now) {
            commit(prefs(c).edit().remove(PLAN));
            hide(c);
            return false;
        }
        boolean unchanged = sameSession(old, fresh) && old.optLong("expiresAt") > now && old.optJSONArray("steps") != null &&
            steps.toString().equals(old.getJSONArray("steps").toString());
        if (expires <= now || steps.length() == 0) {
            if (fresh.getString("accountId").equals(old.optString("accountId"))) {
                commit(prefs(c).edit().remove(PLAN));
                hide(c);
            }
            retireOtherRest(c, fresh, false);
            return false;
        }
        JSONObject next = fresh.put("steps", steps).put("expiresAt", expires)
            .put("token", unchanged ? old.getString("token") : UUID.randomUUID().toString())
            .put("lastTap", sameSession(old, fresh) ? old.optLong("lastTap", 0) : 0);
        if (!unchanged || old.optLong("expiresAt") != expires)
            commit(prefs(c).edit().putString(PLAN, next.toString()));
        retireOtherRest(c, fresh, true);
        show(c, next, now);
        return false;
    }

    private static void retireOtherRest(Context c, JSONObject active, boolean replacingCard) {
        JSONObject timer = RestTimerReceiver.timer(c);
        if (timer.has("lockAlarmId") && !sameSession(timer, active) &&
            (replacingCard || active.optString("accountId").equals(timer.optString("accountId")))) RestTimerReceiver.clear(c);
    }

    static synchronized JSONArray events(Context c, String accountId) throws JSONException {
        JSONArray all = inbox(c), own = new JSONArray();
        for (int i=0; i<all.length(); i++) if (accountId.equals(all.getJSONObject(i).optString("accountId"))) own.put(all.getJSONObject(i));
        return own;
    }
    static synchronized void acknowledge(Context c, String accountId, JSONArray ids) throws Exception {
        if (ids.length() > MAX_EVENTS) throw new JSONException("Слишком много подтверждений");
        Set<String> ack = new HashSet<>();
        for (int i=0; i<ids.length(); i++) ack.add(ids.getString(i));
        JSONArray all = inbox(c), kept = new JSONArray();
        for (int i=0; i<all.length(); i++) {
            JSONObject event = all.getJSONObject(i);
            if (!accountId.equals(event.optString("accountId")) || !ack.contains(event.optString("id"))) kept.put(event);
        }
        if (all.length() != kept.length()) commit(prefs(c).edit().putString(EVENTS, kept.toString()));
    }
    private static boolean matches(JSONObject obj, String owner, String workout, Long startedAt) {
        return owner.equals(obj.optString("accountId")) && (workout == null || workout.equals(obj.optString("workoutId"))) &&
            (startedAt == null || startedAt == obj.optLong("startedAt", -1));
    }
    static synchronized void clear(Context c, String owner, String workout, Long startedAt, boolean discardEvents) throws Exception {
        JSONObject old = plan(c);
        boolean active = matches(old, owner, workout, startedAt);
        SharedPreferences.Editor edit = prefs(c).edit();
        if (active) edit.remove(PLAN);
        if (discardEvents) {
            JSONArray all = inbox(c), keep = new JSONArray();
            for (int i=0; i<all.length(); i++) if (!matches(all.getJSONObject(i), owner, workout, startedAt)) keep.put(all.getJSONObject(i));
            edit.putString(EVENTS, keep.toString());
        }
        if (active || discardEvents) commit(edit);
        if (active) hide(c);
        JSONObject timer = RestTimerReceiver.timer(c);
        if (timer.has("lockAlarmId") && matches(timer, owner, workout, startedAt)) RestTimerReceiver.clear(c);
    }
    static synchronized void disable(Context c) throws Exception {
        commit(prefs(c).edit().remove(PLAN));
        hide(c); // Previous taps are still available for the owning account to reconcile.
    }

    static synchronized boolean complete(Context c, String token, long now) throws Exception {
        JSONObject p = plan(c);
        if (!available(c) || token == null || token.isEmpty() || !token.equals(p.optString("token"))) return false;
        if (now >= p.optLong("expiresAt")) { commit(prefs(c).edit().remove(PLAN)); hide(c); return false; }
        long previous = p.optLong("lastTap", 0);
        if (now < p.getLong("startedAt") || (previous != 0 && now - previous < TAP_GUARD_MS)) return false;
        JSONArray steps = p.getJSONArray("steps"), events = inbox(c);
        if (steps.length() == 0 || events.length() >= MAX_EVENTS) return false;
        JSONObject row = steps.getJSONObject(0), event = scope(p).put("id", token).put("completedAt", now).put("step", row);
        for (int i=0; i<events.length(); i++) if (token.equals(events.getJSONObject(i).optString("id"))) return false;
        steps.remove(0);
        p.put("token", UUID.randomUUID().toString()).put("expiresAt", now + IDLE_MS).put("lastTap", now);
        JSONObject nextRow = steps.optJSONObject(0), previousTimer = RestTimerReceiver.timer(c);
        long rest = row.getLong("restSeconds");
        JSONObject timer = scope(p).put("until", now + rest*1000).put("lockAlarmId", token)
            .put("exerciseId", nextRow == null ? "" : nextRow.getString("exerciseId"))
            .put("setId", nextRow == null ? "" : nextRow.getString("setId"));
        // Reserve a uniquely keyed OS alarm first. Its receiver also requires the matching durable timer.
        // A crash before commit leaves only an inert alarm; after commit the receipt and countdown agree.
        RestTimerReceiver.arm(c, timer);
        try {
            commit(prefs(c).edit().putString(PLAN, p.toString()).putString(EVENTS, events.put(event).toString())
                .putString("timer", timer.toString()).remove("action").remove("firedUntil"));
        } catch (Exception e) {
            RestTimerReceiver.cancelAlarm(c, timer);
            throw e;
        }
        RestTimerReceiver.cancelAlarm(c, previousTimer);
        NotificationManagerCompat.from(c).cancel(RestTimerReceiver.NOTICE);
        try { show(c, p, now); } finally { RestTimerPlugin.signalLockSet(); }
        return true;
    }

    static void channel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Запись подходов", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Запись заранее заполненного подхода во время тренировки");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    private static boolean available(Context c) {
        if (!RestTimerReceiver.isEnabled(c) || !RestTimerReceiver.permitted(c)) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = c.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
    private static void hide(Context c) { NotificationManagerCompat.from(c).cancel(NOTICE); }
    static PendingIntent button(Context c, String token) {
        Intent action = new Intent(c, RestTimerReceiver.class).setAction(COMPLETE).setData(Uri.fromParts(SCHEME, token, null));
        return PendingIntent.getBroadcast(c, NOTICE, action, PendingIntent.FLAG_IMMUTABLE);
    }
    static String token(Intent intent) {
        Uri uri = intent.getData();
        return uri == null || !SCHEME.equals(uri.getScheme()) ? null : uri.getSchemeSpecificPart();
    }
    static synchronized void refresh(Context c) throws JSONException {
        JSONObject p = plan(c);
        if (!p.has("token")) return;
        show(c, p, System.currentTimeMillis());
    }
    private static void show(Context c, JSONObject p, long now) throws JSONException {
        long remaining = p.getLong("expiresAt") - now;
        if (remaining <= 0 || !available(c)) { hide(c); return; }
        JSONArray steps = p.getJSONArray("steps");
        JSONObject row = steps.optJSONObject(0);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent app = PendingIntent.getActivity(c, NOTICE, open, PendingIntent.FLAG_IMMUTABLE);
        Notification publicVersion = new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_rest_timer)
            .setContentTitle("Тяга").setContentText("Тренировка · открой приложение").setContentIntent(app).setShowWhen(false)
            .setOngoing(true).setOnlyAlertOnce(true).build();
        NotificationCompat.Builder card = new NotificationCompat.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_rest_timer)
            .setContentIntent(app).setLocalOnly(true).setOnlyAlertOnce(true).setOngoing(true).setShowWhen(false).setTimeoutAfter(remaining)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(publicVersion);
        if (row != null) {
            String detail = row.getString("detail");
            card.setContentTitle(row.getString("label")).setContentText(detail)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(detail))
                .addAction(0, "Подход выполнен", button(c, p.getString("token")));
        } else card.setContentTitle("Подход записан").setContentText("Продолжить или завершить тренировку — в приложении");
        JSONObject timer = RestTimerReceiver.timer(c);
        if (p.optString("accountId").equals(timer.optString("accountId")) && p.optString("workoutId").equals(timer.optString("workoutId")) && timer.optLong("until") > now) {
            card.setSubText("Отдых").setWhen(timer.getLong("until")).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
        }
        NotificationManagerCompat.from(c).notify(NOTICE, card.build());
    }
}
