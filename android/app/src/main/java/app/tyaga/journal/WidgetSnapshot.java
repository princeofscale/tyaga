package app.tyaga.journal;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONException;
import org.json.JSONObject;

/** A small allowlisted cache, never an authoritative draft. Dates are in the journal's zone. */
final class WidgetSnapshot {
    private WidgetSnapshot() {}

    static long dayEnd(String date, String timeZone, long now) {
        TimeZone zone = TimeZone.getTimeZone(timeZone);
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        iso.setTimeZone(zone);
        Calendar tomorrow = Calendar.getInstance(zone, Locale.US);
        tomorrow.setTimeInMillis(now);
        if (!iso.format(tomorrow.getTime()).equals(date)) return 0;
        tomorrow.add(Calendar.DAY_OF_MONTH, 1);
        tomorrow.set(Calendar.HOUR_OF_DAY, 0);
        tomorrow.set(Calendar.MINUTE, 0);
        tomorrow.set(Calendar.SECOND, 0);
        tomorrow.set(Calendar.MILLISECOND, 0);
        return tomorrow.getTimeInMillis();
    }

    private static boolean validId(String id) { return !id.trim().isEmpty() && id.length() <= 160; }

    static JSONObject from(JSONObject input, long now) throws JSONException {
        String account = input.optString("accountId", "");
        JSONObject out = new JSONObject();
        if (!validId(account)) return out;
        String id = input.optString("workoutId", "");
        long start = input.optLong("startedAt");
        if (validId(id) && start > 0) {
            out.put("accountId", account).put("workoutId", id).put("startedAt", start);
            if (input.optBoolean("editing")) return out.put("editing", true);
            if (input.optBoolean("paused")) return out.put("paused", true);
            long until = input.optLong("until");
            // An Android notification can extend a recently expired timer after a cold start.
            // Keep its identity for matching, but never start an expired Chronometer.
            if (running(until, now) || (until > 0 && until <= now && now - until <= 180_000L)) out.put("until", until);
            return out;
        }
        String title = input.optString("planName", "").trim();
        if (title.isEmpty() || title.length() > 160) return out;
        long end = dayEnd(input.optString("today"), input.optString("timeZone"), now);
        if (end > now) out.put("accountId", account).put("planName", title).put("dayEnd", end);
        return out;
    }

    static boolean running(long until, long now) {
        return until > now && until <= now + 7_200_000L;
    }

    /** Called only by the native receiver after a lock-screen tap, extension or expiry. */
    static boolean applyRest(JSONObject state, JSONObject timer, long now) throws JSONException {
        if (!state.has("workoutId") || state.optBoolean("editing")) return false;
        boolean fromCard = state.optBoolean("nativeRest");
        if (fromCard && timer.length() == 0) {
            // Undo of the first native set, with no preceding alarm to restore.
            state.remove("until");
            state.remove("nativeRest");
            if (state.optBoolean("wasPaused")) state.put("paused", true);
            state.remove("wasPaused");
            return true;
        }
        if (!state.optString("accountId").equals(timer.optString("accountId")) ||
            !state.optString("workoutId").equals(timer.optString("workoutId")) ||
            state.optLong("startedAt") != timer.optLong("startedAt")) return false;
        long before = state.optLong("until"), until = timer.optLong("until");
        boolean lockTap = !timer.optString("lockAlarmId").isEmpty();
        // A regular alarm only changes the card on a real extension, or on undo
        // that restored a pre-tap timer. Never resurrect a skipped/paused timer.
        if (!lockTap && !fromCard && (state.optBoolean("paused") || before == 0 ||
            !RestTimerReceiver.containsDeadline(timer, before))) return false;
        if (until == before && fromCard == lockTap) return false;
        if (!running(until, now)) {
            if (!fromCard) return false;
            state.remove("until");
        } else state.put("until", until);
        if (lockTap) {
            state.put("nativeRest", true);
            if (state.optBoolean("paused")) state.put("wasPaused", true);
            state.remove("paused");
        } else {
            state.remove("nativeRest");
            state.remove("wasPaused");
        }
        return true;
    }
}
