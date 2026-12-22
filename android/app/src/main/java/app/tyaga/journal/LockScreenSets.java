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
    static final String UNDO = "app.tyaga.journal.UNDO_PLANNED_SET";
    static final String OPEN = "tyaga.lock.open";
    static final String OPEN_RECEIPT = "lockSetOpenV1";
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
            JSONObject step = new JSONObject().put("exerciseId", text(row, "exerciseId", 80)).put("setId", setId)
                .put("label", text(row, "label", 200)).put("detail", text(row, "detail", 240))
                .put("signature", text(row, "signature", 2048)).put("restSeconds", integer(row, "restSeconds", 1, 600));
            // Optional display copy for the editor; never reject a checkmark because of a missing hint.
            if (row.opt("restLabel") instanceof String && row.getString("restLabel").length() <= 80 &&
                    row.opt("restReason") instanceof String && row.getString("restReason").length() <= 240) {
                step.put("restLabel", row.getString("restLabel")).put("restReason", row.getString("restReason"));
            }
            result.put(step);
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
        boolean waiting = input.optBoolean("waiting") && steps.length() == 0;
        if (expires <= now || (steps.length() == 0 && !waiting)) {
            if (fresh.getString("accountId").equals(old.optString("accountId"))) {
                commit(prefs(c).edit().remove(PLAN));
                hide(c);
            }
            retireOtherRest(c, fresh, false);
            return false;
        }
        long clockStart = Math.max(fresh.getLong("startedAt"), Math.min(now, input.optLong("clockStart", fresh.getLong("startedAt"))));
        JSONObject next = fresh.put("steps", steps).put("expiresAt", expires)
            .put("waiting", waiting).put("clockStart", clockStart)
            .put("token", unchanged ? old.getString("token") : UUID.randomUUID().toString())
            .put("lastTap", sameSession(old, fresh) ? old.optLong("lastTap", 0) : 0);
        if (!unchanged || old.optLong("expiresAt") != expires || old.optLong("clockStart") != clockStart || old.optBoolean("waiting") != waiting)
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
    /** Before the first bridge read, undo and delivery compete for the same lock. After the read,
     * the WebView may already have written the set even if its acknowledgement was interrupted. */
    static synchronized JSONArray claimEvents(Context c, String accountId) throws Exception {
        JSONArray own = events(c, accountId);
        JSONObject p = plan(c);
        if (p.has("undoId") && accountId.equals(p.optString("accountId")) && own.length() > 0) {
            disarmUndo(p);
            commit(prefs(c).edit().putString(PLAN, p.toString()));
            refresh(c);
        }
        return own;
    }
    private static void disarmUndo(JSONObject p) {
        p.remove("undoId");
        p.remove("beforeTimer");
        p.remove("beforeAction");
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
        clear(c, owner, workout, startedAt, discardEvents, false);
    }
    static synchronized void clear(Context c, String owner, String workout, Long startedAt, boolean discardEvents, boolean keepRest) throws Exception {
        JSONObject old = plan(c);
        boolean active = matches(old, owner, workout, startedAt);
        SharedPreferences.Editor edit = prefs(c).edit();
        if (active) edit.remove(PLAN);
        if (discardEvents) {
            JSONArray all = inbox(c), keep = new JSONArray();
            for (int i=0; i<all.length(); i++) if (!matches(all.getJSONObject(i), owner, workout, startedAt)) keep.put(all.getJSONObject(i));
            edit.putString(EVENTS, keep.toString());
        }
        JSONObject open = new JSONObject(prefs(c).getString(OPEN_RECEIPT, "{}"));
        boolean clearOpen = matches(open, owner, workout, startedAt);
        if (clearOpen) edit.remove(OPEN_RECEIPT);
        if (active || discardEvents || clearOpen) commit(edit);
        if (active) hide(c);
        JSONObject timer = RestTimerReceiver.timer(c);
        if (!keepRest && timer.has("lockAlarmId") && matches(timer, owner, workout, startedAt)) RestTimerReceiver.clear(c);
    }
    static synchronized void disable(Context c) throws Exception {
        commit(prefs(c).edit().remove(PLAN).remove(OPEN_RECEIPT));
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
        disarmUndo(p);
        p.put("undoId", token);
        if (sameSession(previousTimer, p)) {
            p.put("beforeTimer", previousTimer);
            JSONObject beforeAction = new JSONObject(prefs(c).getString("action", "{}"));
            if (sameSession(beforeAction, p) && beforeAction.optLong("until") == previousTimer.optLong("until"))
                p.put("beforeAction", beforeAction);
        }
        long rest = row.getLong("restSeconds");
        JSONObject timer = scope(p).put("until", now + rest*1000).put("lockAlarmId", token)
            .put("sourceSetId", row.getString("setId"))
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

    /** Only an unclaimed receipt can be retracted. No inverse event may undo a user's later edit. */
    static synchronized boolean undo(Context c, String id, long now) throws Exception {
        JSONObject p = plan(c), timer = RestTimerReceiver.timer(c);
        if (!available(c) || id == null || id.isEmpty() || !id.equals(p.optString("undoId")) ||
            !id.equals(timer.optString("lockAlarmId")) || !sameSession(timer, p) ||
            now < p.getLong("lastTap") || now >= p.getLong("expiresAt")) return false;
        JSONArray all = inbox(c);
        int last = all.length() - 1;
        while (last >= 0 && !sameSession(all.getJSONObject(last), p)) last--;
        if (last < 0) return false;
        JSONObject event = all.getJSONObject(last);
        if (!id.equals(event.optString("id")) || event.getLong("completedAt") != p.getLong("lastTap")) return false;
        JSONObject row = event.getJSONObject("step");
        if (!timer.getString("sourceSetId").equals(row.getString("setId"))) return false;
        JSONArray remaining = p.getJSONArray("steps"), restored = new JSONArray().put(row);
        for (int i = 0; i < remaining.length(); i++) restored.put(remaining.getJSONObject(i));
        p.put("steps", validatedSteps(restored)).put("token", UUID.randomUUID().toString()).put("lastTap", now);
        JSONObject previous = p.optJSONObject("beforeTimer"), previousAction = p.optJSONObject("beforeAction");
        disarmUndo(p);
        all.remove(last);
        SharedPreferences.Editor edit = prefs(c).edit().putString(PLAN, p.toString()).putString(EVENTS, all.toString())
            .remove("timer").remove("action").remove("firedUntil").remove(OPEN_RECEIPT);
        boolean arm = previous != null && previous.optLong("until") > now;
        if (previous != null) {
            // Never reactivate an old PendingIntent, even when restoring the very same deadline.
            previous.put("timerId", UUID.randomUUID().toString()).remove("extendedNotice");
            if (arm) RestTimerReceiver.arm(c, previous);
            edit.putString("timer", previous.toString());
            if (previousAction != null) edit.putString("action", previousAction.put("timerId", previous.getString("timerId")).toString());
        }
        try { commit(edit); }
        catch (Exception e) {
            if (arm) RestTimerReceiver.cancelAlarm(c, previous);
            throw e;
        }
        RestTimerReceiver.cancelAlarm(c, timer);
        NotificationManagerCompat.from(c).cancel(RestTimerReceiver.NOTICE);
        show(c, p, now);
        return true;
    }

    /** Scoped navigation is independent from timer receipts, including before the first set. */
    static synchronized boolean captureOpen(Context c, Intent intent, long now) throws Exception {
        if (intent == null || !intent.hasExtra(OPEN)) return false;
        String token = intent.getStringExtra(OPEN);
        intent.removeExtra(OPEN);
        JSONObject p = plan(c);
        if (!available(c) || token == null || token.isEmpty() || !token.equals(p.optString("token")) ||
            now < p.getLong("startedAt") || now >= p.getLong("expiresAt")) return false;
        JSONObject event = scope(p).put("id", UUID.randomUUID().toString()).put("expiresAt", p.getLong("expiresAt"));
        JSONObject step = p.getJSONArray("steps").optJSONObject(0);
        if (step != null) event.put("step", step);
        commit(prefs(c).edit().putString(OPEN_RECEIPT, event.toString()));
        return true;
    }
    static synchronized void acknowledgeOpen(Context c, String id) throws Exception {
        if (id == null || id.isEmpty()) return;
        JSONObject event = new JSONObject(prefs(c).getString(OPEN_RECEIPT, "{}"));
        if (id.equals(event.optString("id"))) commit(prefs(c).edit().remove(OPEN_RECEIPT));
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
        return RestTimerReceiver.isEnabled(c) && RestTimerReceiver.notificationsAllowed(c) && RestTimerReceiver.channelEnabled(c, CHANNEL);
    }
    static synchronized boolean mayExtend(Context c, JSONObject timer, long now) throws JSONException {
        JSONObject p = plan(c);
        return available(c) && p.optLong("expiresAt") > now && sameSession(p, timer) &&
            !timer.optBoolean("extendedNotice") && timer.optLong("until") > now &&
            prefs(c).getLong("firedUntil", -1) != timer.optLong("until") &&
            (p.getJSONArray("steps").length() > 0 || now - p.optLong("lastTap") >= TAP_GUARD_MS);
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
        String token = p.getString("token");
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .setData(Uri.fromParts("tyaga-lock-open", token, null)).putExtra(OPEN, token);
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
        } else if (p.optBoolean("waiting")) {
            card.setContentTitle("Тренировка идёт").setContentText("Открой Тягу и заполни следующий подход");
        } else card.setContentTitle("Подход записан").setContentText("Продолжить или завершить тренировку — в приложении");
        JSONObject timer = RestTimerReceiver.timer(c);
        if (sameSession(p, timer) && timer.optLong("until") > now) {
            card.setSubText("Отдых").setWhen(timer.getLong("until")).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
            // After the alarm fires +30 belongs to the rest notice, never to both notifications.
            if (!timer.optBoolean("extendedNotice")) card.addAction(0, "+30 с", RestTimerReceiver.more(c, timer, true));
        } else {
            card.setSubText(row == null ? "Тренировка" : "Следующий подход")
                .setWhen(p.optLong("clockStart", p.getLong("startedAt"))).setShowWhen(true).setUsesChronometer(true);
        }
        if (p.has("undoId")) {
            String undoId = p.getString("undoId");
            Intent undo = new Intent(c, RestTimerReceiver.class).setAction(UNDO).setData(Uri.fromParts(SCHEME, undoId, null));
            card.addAction(0, "Отменить отметку", PendingIntent.getBroadcast(c, NOTICE, undo, PendingIntent.FLAG_IMMUTABLE));
        }
        RestTimerReceiver.post(c, NOTICE, card);
    }
}
