package app.tyaga.journal;

import android.Manifest;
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
            if (live.get() == plugin) plugin.notifyListeners("action", new JSObject());
        });
    }
    @Override protected void handleOnResume() {foreground=true;notifyListeners("action",new JSObject());}
    @Override protected void handleOnPause() {foreground=false;}
    private void captureOpen(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("tyaga.rest.open", false)) return;
        JSONObject timer = RestTimerReceiver.timer(getContext());
        if (timer.optString("accountId").equals(intent.getStringExtra("tyaga.rest.account"))
            && timer.optString("workoutId").equals(intent.getStringExtra("tyaga.rest.workout"))
            && timer.optLong("until") == intent.getLongExtra("tyaga.rest.until", timer.optLong("until"))) {
            try { RestTimerReceiver.action(getContext(), timer, "open"); }
            catch (Exception ignored) { }
        }
        intent.removeExtra("tyaga.rest.open");
    }
    @Override protected void handleOnNewIntent(Intent intent) {
        captureOpen(intent);
        notifyListeners("action", new JSObject());
    }
    private JSObject state() {
        RestTimerReceiver.channel(getContext());
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("lockSetsSupported", true);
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
        RestTimerReceiver.prefs(getContext()).edit().putBoolean("enabled", RestTimerReceiver.permitted(getContext())).apply();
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
            result.put("events", LockScreenSets.events(getContext(), owner(call)));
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
            LockScreenSets.clear(getContext(), owner(call), call.getString("workoutId"), call.getLong("startedAt"), call.getBoolean("discardEvents", false));
            call.resolve();
        } catch (Exception e) { call.reject("Не удалось убрать запись с экрана блокировки", e); }
    }
    @PluginMethod public void openSettings(PluginCall call) {
        String kind = call.getString("kind", "notifications");
        Intent intent = Build.VERSION.SDK_INT >= 31 && "exact".equals(kind)
            ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getContext().getPackageName()))
            : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        getActivity().startActivity(intent);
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
        if (until == null || workoutId.isEmpty()) {
            if (accountId.equals(current.optString("accountId")) && (workoutId.isEmpty() || workoutId.equals(current.optString("workoutId")))) RestTimerReceiver.clear(getContext());
            call.resolve();return;
        }
        if (until <= System.currentTimeMillis()) {call.resolve();return;}
        if (until > System.currentTimeMillis()+7200000) {call.reject("Отдых не может быть дольше двух часов");return;}
        if (!RestTimerReceiver.isEnabled(getContext()) || !RestTimerReceiver.permitted(getContext())) {call.resolve();return;}
        try {
            String exerciseId=call.getString("exerciseId", ""),setId=call.getString("setId", ""),exerciseName=call.getString("exerciseName", "");
            if (until == current.optLong("until") && accountId.equals(current.optString("accountId")) && workoutId.equals(current.optString("workoutId")) && exerciseId.equals(current.optString("exerciseId")) && setId.equals(current.optString("setId")) && exerciseName.equals(current.optString("exerciseName")) && current.optBoolean("exact") == RestTimerReceiver.exact(getContext())) {call.resolve();return;}
            JSONObject timer = new JSONObject().put("accountId", accountId).put("workoutId", workoutId).put("until", until).put("exerciseId", exerciseId).put("setId", setId).put("exerciseName", exerciseName);
            RestTimerReceiver.schedule(getContext(), timer);
            androidx.core.app.NotificationManagerCompat.from(getContext()).cancel(RestTimerReceiver.NOTICE);
            call.resolve();
        } catch (Exception e) {call.reject("Не удалось запланировать уведомление отдыха", e);}
    }
    @PluginMethod public void test(PluginCall call) {
        if (!RestTimerReceiver.permitted(getContext())) {
            call.reject("Нет разрешения на уведомления");
            return;
        }
        RestTimerReceiver.showTest(getContext());
        JSObject result = new JSObject();
        result.put("delivered", true);
        result.put("channel", "android");
        call.resolve(result);
    }
    @PluginMethod public void acknowledge(PluginCall call) {
        try {
            JSONObject action = new JSONObject(RestTimerReceiver.prefs(getContext()).getString("action", "{}"));
            if (action.optString("id").equals(call.getString("id", ""))) RestTimerReceiver.prefs(getContext()).edit().remove("action").apply();
        } catch (Exception ignored) { }
        call.resolve();
    }
}
