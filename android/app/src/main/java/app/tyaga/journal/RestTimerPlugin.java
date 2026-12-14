package app.tyaga.journal;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

@CapacitorPlugin(name="RestTimer", permissions={@Permission(alias="notifications", strings={Manifest.permission.POST_NOTIFICATIONS})})
public class RestTimerPlugin extends Plugin {
    static volatile boolean foreground = false;
    private static volatile java.lang.ref.WeakReference<RestTimerPlugin> live = new java.lang.ref.WeakReference<>(null);
    @Override public void load() { live = new java.lang.ref.WeakReference<>(this); }
    @Override protected void handleOnDestroy() { if (live.get() == this) live.clear(); }
    static void signalLockSet() {
        final RestTimerPlugin plugin = live.get();
        if (plugin != null && plugin.getActivity() != null) plugin.getActivity().runOnUiThread(() -> {
            if (foreground && live.get() == plugin) plugin.notifyListeners("action", new JSObject());
        });
    }
    @Override protected void handleOnResume() {foreground=true;notifyListeners("action",new JSObject());}
    @Override protected void handleOnPause() {foreground=false;}
    private void captureOpen(Intent intent) {
        if (intent == null) return;
        synchronized (LockScreenSets.class) {
            try {
                if (intent.hasExtra(LockScreenSets.OPEN)) {
                    LockScreenSets.captureOpen(getContext(), intent, System.currentTimeMillis());
                    return;
                }
                if (!intent.getBooleanExtra("tyaga.rest.open", false)) return;
                intent.removeExtra("tyaga.rest.open");
                JSONObject timer = RestTimerReceiver.timer(getContext());
                String generation = intent.getStringExtra("tyaga.rest.generation");
                if (timer.has("until") && timer.optString("accountId").equals(intent.getStringExtra("tyaga.rest.account"))
                    && timer.optString("workoutId").equals(intent.getStringExtra("tyaga.rest.workout"))
                    && timer.optLong("until") == intent.getLongExtra("tyaga.rest.until", -1)
                    && RestTimerReceiver.generation(timer).equals(generation == null ? "" : generation)) {
                    RestTimerReceiver.action(getContext(), timer, "open");
                }
            } catch (Exception error) { android.util.Log.w("TyagaRest", "Не удалось открыть карточку тренировки"); }
        }
    }
    @Override protected void handleOnNewIntent(Intent intent) {
        captureOpen(intent);
        notifyListeners("action", new JSObject());
    }
    private JSObject state() {
        RestTimerReceiver.channel(getContext());
        LockScreenSets.channel(getContext());
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("lockSetsSupported", true);
        result.put("notificationsAllowed", RestTimerReceiver.notificationsAllowed(getContext()));
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = getContext().getSystemService(NotificationManager.class).getNotificationChannel(RestTimerReceiver.CHANNEL);
            result.put("restChannelEnabled", RestTimerReceiver.channelEnabled(getContext(), RestTimerReceiver.CHANNEL));
            result.put("lockChannelEnabled", RestTimerReceiver.channelEnabled(getContext(), LockScreenSets.CHANNEL));
            if (channel != null) {
                result.put("restSound", channel.getSound() != null);
                result.put("restVibration", channel.shouldVibrate());
            }
        }
        try { result.put("cardOpen", new JSONObject(RestTimerReceiver.prefs(getContext()).getString(LockScreenSets.OPEN_RECEIPT, "null"))); }
        catch (Exception ignored) { result.put("cardOpen", JSONObject.NULL); }
        result.put("enabled", RestTimerReceiver.isEnabled(getContext()));
        result.put("permission", RestTimerReceiver.permitted(getContext()));
        result.put("exact", RestTimerReceiver.exact(getContext()));
        result.put("channel", "android");
        try { result.put("action", new JSONObject(RestTimerReceiver.prefs(getContext()).getString("action", "null"))); }
        catch (Exception ignored) { result.put("action", JSONObject.NULL); }
        return result;
    }
    @PluginMethod public void getState(PluginCall call) {
        captureOpen(getActivity().getIntent());
        call.resolve(state());
    }
    @PluginMethod public void enable(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermission");
        } else enableAfterPermission(call);
    }
    @PermissionCallback private void notificationPermission(PluginCall call) { enableAfterPermission(call); }
    private void enableAfterPermission(PluginCall call) {
        RestTimerReceiver.channel(getContext());
        RestTimerReceiver.prefs(getContext()).edit().putBoolean("enabled", RestTimerReceiver.notificationsAllowed(getContext())).apply();
        call.resolve(state());
    }
    @PluginMethod public void disable(PluginCall call) {
        synchronized (LockScreenSets.class) {
            try {
                if (!RestTimerReceiver.prefs(getContext()).edit().putBoolean("enabled", false).commit()) throw new Exception();
                LockScreenSets.disable(getContext());
                RestTimerReceiver.clear(getContext());
                call.resolve(state());
            } catch (Exception e) { call.reject("Не удалось отключить уведомления тренировки", e); }
        }
    }
    private static String owner(PluginCall call) {
        String id = call.getString("accountId", "");
        if (id.isEmpty() || id.length() > 160) throw new IllegalArgumentException("Проверь владельца тренировки");
        return id;
    }
    @PluginMethod public void syncLockSets(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("blocked", LockScreenSets.sync(getContext(), call.getData(), System.currentTimeMillis()));
            call.resolve(result);
        } catch (Exception e) { call.reject("Не удалось обновить подход на экране блокировки", e); }
    }
    @PluginMethod public void getLockSetEvents(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("events", LockScreenSets.claimEvents(getContext(), owner(call)));
            call.resolve(result);
        } catch (Exception e) { call.reject("Не удалось прочитать отмеченные подходы", e); }
    }
    @PluginMethod public void acknowledgeLockSets(PluginCall call) {
        try {
            LockScreenSets.acknowledge(getContext(), owner(call), call.getData().getJSONArray("ids"));
            call.resolve();
        } catch (Exception e) { call.reject("Не удалось подтвердить сохранение подходов", e); }
    }
    @PluginMethod public void clearLockSets(PluginCall call) {
        try {
            LockScreenSets.clear(getContext(), owner(call), call.getString("workoutId"), call.getLong("startedAt"), call.getBoolean("discardEvents", false), call.getBoolean("keepRest", false));
            call.resolve();
        } catch (Exception e) { call.reject("Не удалось убрать запись с экрана блокировки", e); }
    }
    static Intent settingsIntent(Context c, String kind) {
        Uri app = Uri.parse("package:" + c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31 && "exact".equals(kind)) return new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app);
        if (Build.VERSION.SDK_INT < 26) return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        if ("restChannel".equals(kind) || "lockChannel".equals(kind)) {
            String channel = "lockChannel".equals(kind) ? LockScreenSets.CHANNEL : RestTimerReceiver.CHANNEL;
            return new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName())
                .putExtra(Settings.EXTRA_CHANNEL_ID, channel);
        }
        return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName());
    }
    @PluginMethod public void openSettings(PluginCall call) {
        try {
            getActivity().startActivity(settingsIntent(getContext(), call.getString("kind", "notifications")));
        } catch (RuntimeException unavailable) {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName())));
            } catch (RuntimeException failed) { call.reject("Открой настройки приложения «Тяга» на телефоне", failed); return; }
        }
        call.resolve();
    }
    @PluginMethod public void sync(PluginCall call) {
        synchronized (LockScreenSets.class) {
            try {
                if (LockScreenSets.protectsRest(getContext(), owner(call), call.getString("workoutId", ""))) {
                    call.resolve();
                    return;
                }
                syncRest(call);
            } catch (Exception e) { call.reject("Не удалось обновить таймер тренировки", e); }
        }
    }
    private void syncRest(PluginCall call) {
        String accountId = call.getString("accountId", ""), workoutId = call.getString("workoutId", "");
        Long until = call.getLong("until");
        if (accountId.isEmpty() || accountId.length()>100 || workoutId.length()>100) {call.reject("Проверь владельца таймера");return;}
        RestTimerReceiver.prefs(getContext()).edit().putBoolean("inWorkout",call.getBoolean("inWorkout",false)).apply();
        JSONObject current = RestTimerReceiver.timer(getContext());
        Long startedAt = call.getLong("startedAt");
        String source = call.getString("sourceSetId", "");
        boolean same = accountId.equals(current.optString("accountId")) && workoutId.equals(current.optString("workoutId"))
            && (startedAt == null || startedAt == current.optLong("startedAt", -1)) && source.equals(current.optString("sourceSetId"));
        if (same && until != null && RestTimerReceiver.containsDeadline(current, until) && RestTimerReceiver.prefs(getContext()).contains("action")) {
            // A tap beat an in-flight sync. Ask JS to consume the newer receipt, never shorten it.
            signalLockSet();
            call.resolve();return;
        }
        if (until == null || workoutId.isEmpty()) {
            if (accountId.equals(current.optString("accountId")) && (workoutId.isEmpty() || workoutId.equals(current.optString("workoutId")))) RestTimerReceiver.clear(getContext());
            call.resolve();return;
        }
        if (until <= System.currentTimeMillis()) {call.resolve();return;}
        if (until > System.currentTimeMillis()+7200000) {call.reject("Отдых не может быть дольше двух часов");return;}
        if (!RestTimerReceiver.isEnabled(getContext()) || !RestTimerReceiver.notificationsAllowed(getContext())) {call.resolve();return;}
        try {
            String exerciseId=call.getString("exerciseId", ""),setId=call.getString("setId", ""),exerciseName=call.getString("exerciseName", "");
            if (same && until == current.optLong("until") && exerciseId.equals(current.optString("exerciseId")) && setId.equals(current.optString("setId")) && exerciseName.equals(current.optString("exerciseName")) && current.optBoolean("exact") == RestTimerReceiver.exact(getContext())) {call.resolve();return;}
            JSONObject timer = new JSONObject().put("accountId", accountId).put("workoutId", workoutId).put("until", until).put("exerciseId", exerciseId).put("setId", setId).put("exerciseName", exerciseName)
                .put("startedAt", startedAt).put("sourceSetId", source).put("timerId", java.util.UUID.randomUUID().toString());
            RestTimerReceiver.schedule(getContext(), timer);
            androidx.core.app.NotificationManagerCompat.from(getContext()).cancel(RestTimerReceiver.NOTICE);
            LockScreenSets.refresh(getContext());
            call.resolve();
        } catch (Exception e) {call.reject("Не удалось запланировать уведомление отдыха", e);}
    }
    @PluginMethod public void test(PluginCall call) {
        if (!RestTimerReceiver.showTest(getContext())) {
            call.reject("Проверь разрешение на уведомления и канал отдыха в Android");
            return;
        }
        JSObject result = new JSObject();
        result.put("delivered", true);
        result.put("channel", "android");
        call.resolve(result);
    }
    @PluginMethod public void acknowledge(PluginCall call) {
        try {
            String id = call.getString("id", "");
            RestTimerReceiver.acknowledge(getContext(), id);
            LockScreenSets.acknowledgeOpen(getContext(), id);
            call.resolve();
        } catch (Exception e) { call.reject("Не удалось подтвердить действие уведомления", e); }
    }
}
