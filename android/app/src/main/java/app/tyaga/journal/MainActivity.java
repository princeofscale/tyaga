package app.tyaga.journal;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App-local plugins must be registered before the bridge starts.
        registerPlugin(ApkInstallerPlugin.class);
        registerPlugin(BackupFilePlugin.class);
        registerPlugin(RestTimerPlugin.class);
        registerPlugin(AndroidWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        if (bridge == null || bridge.getWebView() == null) return;

        // The system keyboard gets Back first. React then owns its menus,
        // guarded dialogs and in-app navigation. At the root defer to Android.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                bridge.getWebView().evaluateJavascript(
                    "!window.dispatchEvent(new Event('tyaga:back', {cancelable:true}))",
                    consumed -> {
                        if ("true".equals(consumed) || isFinishing() || isDestroyed()) return;
                        setEnabled(false);
                        try {
                            getOnBackPressedDispatcher().onBackPressed();
                        } finally {
                            setEnabled(true);
                        }
                    }
                );
            }
        });
    }
}
