package app.tyaga.journal;

import android.content.Intent;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.UUID;

@CapacitorPlugin(name = "AndroidWidget")
public final class AndroidWidgetPlugin extends Plugin {
    static final String OPEN = "app.tyaga.journal.WIDGET_OPEN";
    // Only WidgetLaunchActivity can enqueue. An external intent to exported MainActivity
    // is never a route. Keep one unconsumed launch across bridge startup/recreation,
    // not in preferences: process restart must not replay old commands.
    private static String pendingId, lastRoute;
    private static long receivedAt;

    static synchronized boolean offer(String route) {
        long now = SystemClock.elapsedRealtime();
        if (route.equals(lastRoute) && now - receivedAt < 700) return false;
        pendingId = UUID.randomUUID().toString();
        lastRoute = route;
        receivedAt = now;
        return true;
    }

    static synchronized JSObject pending() {
        JSObject result = new JSObject();
        if (SystemClock.elapsedRealtime() - receivedAt > 120_000L) pendingId = null;
        if (pendingId != null) {
            result.put("id", pendingId);
            result.put("route", lastRoute);
        }
        return result;
    }

    static synchronized void acknowledge(String id) {
        if (pendingId != null && pendingId.equals(id)) pendingId = null;
    }

    // Capacitor forwards both the launch intent and subsequent onNewIntent calls.
    // The listener is only a wake-up; cold JS reads the pending route after loading.
    @Override protected void handleOnNewIntent(Intent intent) {
        if (intent != null && OPEN.equals(intent.getAction()) && pending().has("id")) {
            notifyListeners("launch", new JSObject());
        }
    }

    @PluginMethod public void readLaunch(PluginCall call) {
        call.resolve(pending());
    }

    @PluginMethod public void acknowledgeLaunch(PluginCall call) {
        acknowledge(call.getString("id"));
        call.resolve();
    }

    @PluginMethod public void sync(PluginCall call) {
        try {
            AndroidWidgetProvider.publish(getContext(), call.getData());
            call.resolve();
        } catch (Exception e) {
            call.reject("Не удалось обновить виджет", e);
        }
    }
}
