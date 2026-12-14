package app.tyaga.journal;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Private target for manifest shortcuts and the immutable home widget PendingIntent.
 * Static shortcuts clear their first activity's task. This activity has no affinity:
 * the existing singleTask MainActivity (including its WebView and draft) survives. */
public final class WidgetLaunchActivity extends Activity {
    static final String TODAY = "app.tyaga.journal.LAUNCH_TODAY";

    static String destination(Intent intent) {
        if (intent == null || intent.getAction() == null || intent.getData() != null ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        switch (intent.getAction()) {
            case TODAY: return "today";
            case "app.tyaga.journal.LAUNCH_WORKOUT": return "workout";
            case "app.tyaga.journal.LAUNCH_WEIGHT": return "weight";
            case "app.tyaga.journal.LAUNCH_PROGRESS": return "progress";
            default: return null;
        }
    }

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            String route = destination(getIntent());
            if (savedInstanceState != null || route == null || !AndroidWidgetPlugin.offer(route)) return;
            // No deep links, extras, user IDs, SQL, JS or task-clearing flags are forwarded.
            startActivity(new Intent(this, MainActivity.class).setAction(AndroidWidgetPlugin.OPEN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        } finally {
            finish();
        }
    }
}
