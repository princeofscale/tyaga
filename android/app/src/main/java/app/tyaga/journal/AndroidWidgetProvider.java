package app.tyaga.journal;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONException;
import org.json.JSONObject;

public final class AndroidWidgetProvider extends AppWidgetProvider {
    private static final String EXPIRE = "app.tyaga.journal.WIDGET_EXPIRE";
    private static final int CLOCK = 8401;

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("tyaga-home-widget", Context.MODE_PRIVATE);
    }

    static JSONObject read(Context context) {
        try { return new JSONObject(prefs(context).getString("snapshot", "{}")); }
        catch (JSONException ignored) { return new JSONObject(); }
    }

    private static void write(Context context, JSONObject snapshot) {
        String value = snapshot.length() == 0 ? null : snapshot.toString();
        prefs(context).edit().putString("snapshot", value).apply();
    }

    static synchronized void publish(Context context, JSONObject input) throws JSONException {
        JSONObject state = read(context);
        if (!input.optBoolean("ready") && input.optString("accountId").equals(state.optString("accountId"))) {
            // During a cold load of the same account keep the last known deadline.
            return;
        }
        long now = System.currentTimeMillis();
        JSONObject next = input.optBoolean("ready") ? WidgetSnapshot.from(input, now) : new JSONObject();
        // WebView restoration may precede the lock-card replay. While the native
        // receipt is pending the incoming draft can still contain the old deadline.
        if (next.has("workoutId")) {
            JSONObject timer = RestTimerReceiver.timer(context);
            boolean pending = timer.has("lockAlarmId")
                ? LockScreenSets.protectsRest(context, next.optString("accountId"), next.optString("workoutId"))
                : timer.has("previousUntil") && RestTimerReceiver.prefs(context).contains("action");
            if (pending) WidgetSnapshot.applyRest(next, timer, now);
        }
        if (next.toString().equals(state.toString())) return;
        write(context, next); // Replace, do not merge: finishing and account changes revoke the previous scope.
        refresh(context);
    }

    /** Receiver entry point. Updating the home screen must never interrupt a durable native tap. */
    static synchronized void refreshRest(Context context) {
        try {
            JSONObject state = read(context);
            if (!state.has("workoutId")) return;
            if (WidgetSnapshot.applyRest(state, RestTimerReceiver.timer(context), System.currentTimeMillis())) {
                write(context, state);
            }
            refresh(context);
        } catch (RuntimeException | JSONException ignored) {
            // Some launchers disconnect their host before delivering the widget removal broadcast.
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (EXPIRE.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action) ||
            Intent.ACTION_TIMEZONE_CHANGED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            refresh(context);
        } else super.onReceive(context, intent);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context);
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        refresh(context);
    }

    @Override public void onDisabled(Context context) { schedule(context, 0, false); }

    private static synchronized void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, AndroidWidgetProvider.class));
        if (ids.length == 0) return;
        long now = System.currentTimeMillis();
        JSONObject state = read(context);
        if (state.has("dayEnd") && state.optLong("dayEnd") <= now) {
            state = new JSONObject();
            write(context, state);
        }
        boolean hasHome = false;
        for (int id : ids) {
            // Fail closed on unknown hosts. A keyguard must never receive a plan name or timer.
            int category = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY, 0);
            boolean home = category == AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN;
            hasHome |= home;
            manager.updateAppWidget(id, render(context, state, home, now));
        }
        long deadline = state.optLong("until");
        boolean running = WidgetSnapshot.running(deadline, now);
        schedule(context, hasHome ? (running ? deadline : state.optLong("dayEnd")) : 0, running);
    }

    static RemoteViews render(Context context, JSONObject snapshot, boolean home, long now) {
        JSONObject state = home ? snapshot : new JSONObject();
        boolean active = state.has("workoutId");
        boolean plan = !active && state.optLong("dayEnd") > now;
        long until = state.optLong("until");
        boolean ticking = active && !state.optBoolean("paused") && !state.optBoolean("editing") && WidgetSnapshot.running(until, now);
        RemoteViews card = new RemoteViews(context.getPackageName(), R.layout.tyaga_widget);
        int action = plan ? R.string.tyaga_widget_plan : !active ? R.string.tyaga_widget_open :
            state.optBoolean("editing") ? R.string.tyaga_widget_edit : R.string.tyaga_widget_resume;
        card.setTextViewText(R.id.tyaga_widget_status, context.getString(ticking ? R.string.tyaga_widget_rest : R.string.tyaga_widget_today));
        card.setTextViewText(R.id.tyaga_widget_action, context.getString(action));
        card.setTextViewText(R.id.tyaga_widget_title, plan ? state.optString("planName") :
            context.getString(state.optBoolean("paused") ? R.string.tyaga_widget_paused : R.string.tyaga_widget_in_progress));
        card.setViewVisibility(R.id.tyaga_widget_title, ticking ? View.GONE : View.VISIBLE);
        card.setViewVisibility(R.id.tyaga_widget_timer, ticking ? View.VISIBLE : View.GONE);
        // Chronometer is driven by the launcher. Recompute the monotonic base after reboot/clock changes.
        card.setChronometerCountDown(R.id.tyaga_widget_timer, true);
        card.setChronometer(R.id.tyaga_widget_timer, SystemClock.elapsedRealtime() + (ticking ? until - now : 0L), null, ticking);
        Intent open = new Intent(context, WidgetLaunchActivity.class).setAction(WidgetLaunchActivity.TODAY);
        card.setOnClickPendingIntent(R.id.tyaga_widget_card,
            PendingIntent.getActivity(context, 8400, open, PendingIntent.FLAG_IMMUTABLE));
        return card;
    }

    // One non-waking expiry for all instances. No polling, periodic worker or permission prompt.
    private static void schedule(Context context, long at, boolean rest) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        Intent intent = new Intent(context, AndroidWidgetProvider.class).setAction(EXPIRE);
        boolean cancel = at <= System.currentTimeMillis();
        PendingIntent expiry = PendingIntent.getBroadcast(context, CLOCK, intent,
            PendingIntent.FLAG_IMMUTABLE | (cancel ? PendingIntent.FLAG_NO_CREATE : 0));
        if (cancel) {
            if (expiry != null) alarms.cancel(expiry);
            return;
        }
        if (rest && (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms())) {
            try {
                alarms.setExact(AlarmManager.RTC, at, expiry);
                return;
            } catch (SecurityException ignored) { /* Exact timer permission changed. */ }
        }
        alarms.set(AlarmManager.RTC, at, expiry);
    }
}
