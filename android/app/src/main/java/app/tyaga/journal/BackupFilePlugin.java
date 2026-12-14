package app.tyaga.journal;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** No paths, URIs or permissions supplied by JS. Only the picker can grant a destination. */
@CapacitorPlugin(name = "BackupFile")
public class BackupFilePlugin extends Plugin {
    private static final String FAILED = "Не удалось записать и проверить копию. Файл может быть неполным. Сохрани ещё раз в другое место.";
    // All session state and provider I/O are confined to this worker, not the UI or bridge thread.
    private final ScheduledThreadPoolExecutor io = new ScheduledThreadPoolExecutor(1);
    private PluginCall picker;
    private String id;
    private Uri destination;
    private BackupDocument document;
    private ScheduledFuture<?> timeout;

    @Override public void load() {
        io.setRemoveOnCancelPolicy(true);
        io.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
    }

    static Intent createIntent(String name) {
        if (name == null || !name.matches("[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} _().-]{0,119}\\.json")) {
            throw new IllegalArgumentException("Invalid backup name");
        }
        return new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
            .putExtra(Intent.EXTRA_TITLE, name);
    }

    private void run(PluginCall call, Runnable action) {
        try {
            io.execute(action);
        } catch (RejectedExecutionException closed) {
            call.reject("Открой журнал заново и повтори сохранение.");
        }
    }

    @PluginMethod public void begin(PluginCall call) {
        run(call, () -> {
            if (picker != null || document != null) {
                call.reject("Сохранение уже выполняется.");
                return;
            }
            Intent intent;
            try {
                if (call.getInt("length", 0) <= 0) throw new IllegalArgumentException();
                intent = createIntent(call.getString("name"));
            } catch (IllegalArgumentException invalid) {
                call.reject("Проверь имя и содержимое файла.");
                return;
            }
            picker = call;
            getActivity().runOnUiThread(() -> {
                try {
                    if (io.isShutdown() || getActivity().isFinishing() || getActivity().isDestroyed()) {
                        throw new IllegalStateException();
                    }
                    startActivityForResult(call, intent, "documentChosen");
                } catch (RuntimeException unavailable) {
                    run(call, () -> {
                        picker = null;
                        call.reject("Не удалось открыть выбор файла.");
                    });
                }
            });
        });
    }

    static Uri selectedDocument(Context context, ActivityResult result) throws IOException {
        if (result.getResultCode() == Activity.RESULT_CANCELED) return null;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        int access = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        // Require an explicit URI grant before even opening (and potentially truncating) the file.
        if (result.getResultCode() != Activity.RESULT_OK || uri == null
            || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())
            || !DocumentsContract.isDocumentUri(context, uri)
            || context.checkUriPermission(uri, Process.myPid(), Process.myUid(), access) != PackageManager.PERMISSION_GRANTED) {
            throw new IOException("No readable and writable document grant");
        }
        return uri;
    }

    @ActivityCallback
    void documentChosen(PluginCall call, ActivityResult result) {
        if (call == null || !"BackupFile".equals(call.getPluginId())) return;
        run(call, () -> {
            // Never reopen a stale destination after activity/process recreation.
            if (picker != call) {
                call.reject("Сохранение прервано. Повтори попытку.");
                return;
            }
            picker = null;
            try {
                Uri uri = selectedDocument(getContext(), result);
                if (uri == null) {
                    call.resolve(new JSObject().put("status", "cancelled"));
                    return;
                }
                destination = uri;
                id = UUID.randomUUID().toString();
                document = new BackupDocument(getContext().getContentResolver().openOutputStream(uri, "wt"), call.getInt("length", 0));
                renewTimeout();
                call.resolve(new JSObject().put("status", "ready").put("id", id));
            } catch (IOException | RuntimeException error) {
                clear();
                call.reject(FAILED);
            }
        });
    }

    private boolean owns(PluginCall call) {
        if (document != null && id.equals(call.getString("id"))) return true;
        call.reject("Сохранение прервано. Повтори попытку.");
        return false;
    }

    @PluginMethod public void append(PluginCall call) {
        run(call, () -> {
            if (!owns(call)) return;
            try {
                document.append(call.getInt("offset", -1), call.getString("text"));
                renewTimeout();
                call.resolve();
            } catch (IOException | RuntimeException error) {
                clear();
                call.reject(FAILED);
            }
        });
    }

    @PluginMethod public void save(PluginCall call) {
        run(call, () -> {
            if (!owns(call)) return;
            try {
                document.verify(() -> getContext().getContentResolver().openInputStream(destination));
                call.resolve(new JSObject().put("status", "verified"));
            } catch (IOException | RuntimeException error) {
                call.reject(FAILED);
            } finally {
                clear();
            }
        });
    }

    @PluginMethod public void abort(PluginCall call) {
        run(call, () -> {
            if (id != null && id.equals(call.getString("id"))) clear();
            call.resolve();
        });
    }

    private void renewTimeout() {
        if (timeout != null) timeout.cancel(false);
        // WebView reloads can leave a session with no remaining JS caller.
        timeout = io.schedule(this::clear, 2, TimeUnit.MINUTES);
    }

    private void clear() {
        if (timeout != null) timeout.cancel(false);
        timeout = null;
        if (document != null) {
            try { document.close(); } catch (IOException | RuntimeException ignored) { /* Already failed. */ }
        }
        document = null;
        destination = null;
        id = null;
        // Never delete a provider URI: we cannot prove that the document was new.
    }

    @Override protected void handleOnDestroy() {
        io.execute(this::clear);
        io.shutdown();
    }
}
