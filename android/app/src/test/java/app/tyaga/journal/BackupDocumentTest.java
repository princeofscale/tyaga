package app.tyaga.journal;

import static org.junit.Assert.*;
import android.app.Activity;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35)
public class BackupDocumentTest {
    @Test public void intentOnlyCreatesLocalJsonWithoutStorageOrPersistableGrants() {
        Intent intent = BackupFilePlugin.createIntent("Тяга 2026-12-14.json");
        assertEquals(Intent.ACTION_CREATE_DOCUMENT, intent.getAction());
        assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE));
        assertTrue(intent.getBooleanExtra(Intent.EXTRA_LOCAL_ONLY, false));
        assertEquals("application/json", intent.getType());
        assertEquals("Тяга 2026-12-14.json", intent.getStringExtra(Intent.EXTRA_TITLE));
        assertEquals(0, intent.getFlags());
        assertNull(intent.getData());
        for (String invalid : new String[]{null, "../a.json", "a\\b.json", "a.apk", "a\n.json", "a\u202E.json"}) {
            assertThrows(IllegalArgumentException.class, () -> BackupFilePlugin.createIntent(invalid));
        }
    }

    @Test public void cancelledAndMalformedPickerResultsNeverStartWriting() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        Intent unsafePath = new Intent().setData(Uri.parse("file:///somewhere/private"));
        assertNull(BackupFilePlugin.selectedDocument(context, new ActivityResult(Activity.RESULT_CANCELED, unsafePath)));
        for (Intent data : new Intent[]{null, new Intent(), unsafePath,
                new Intent().setData(Uri.parse("content://unknown/document/secret"))}) {
            assertThrows(IOException.class, () -> BackupFilePlugin.selectedDocument(context,
                new ActivityResult(Activity.RESULT_OK, data)));
        }
    }

    @Test public void requiresReadAndWriteGrantBeforeTruncatingDocument() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        ResolveInfo result = new ResolveInfo();
        result.providerInfo = new ProviderInfo();
        result.providerInfo.authority = "local.test.documents";
        result.providerInfo.packageName = "local.test";
        result.providerInfo.name = "TestDocumentsProvider";
        Shadows.shadowOf(app.getPackageManager()).addResolveInfoForIntent(
            new Intent(DocumentsContract.PROVIDER_INTERFACE), result);
        Uri doc = DocumentsContract.buildDocumentUri(result.providerInfo.authority, "copy.json");
        int[] granted = {Intent.FLAG_GRANT_WRITE_URI_PERMISSION};
        Context context = new ContextWrapper(app) {
            @Override public int checkUriPermission(Uri uri, int pid, int uid, int flags) {
                assertEquals(doc, uri);
                assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION, flags);
                return (flags & granted[0]) == flags ? PackageManager.PERMISSION_GRANTED : PackageManager.PERMISSION_DENIED;
            }
        };
        ActivityResult choice = new ActivityResult(Activity.RESULT_OK, new Intent().setData(doc));
        assertThrows(IOException.class, () -> BackupFilePlugin.selectedDocument(context, choice));
        granted[0] |= Intent.FLAG_GRANT_READ_URI_PERMISSION;
        assertEquals(doc, BackupFilePlugin.selectedDocument(context, choice));
    }

    @Test public void rereadsAfterCloseAndChecksUtf8AcrossChunks() throws Exception {
        boolean[] closed = {false};
        ByteArrayOutputStream output = new ByteArrayOutputStream() {
            @Override public void close() { closed[0] = true; }
        };
        String first = "{\"тест\":\"" + "ы".repeat(35000), last = "🏋️\"}";
        try (BackupDocument doc = new BackupDocument(output, first.length() + last.length())) {
            doc.append(0, first);
            doc.append(first.length(), last);
            doc.verify(() -> {
                assertTrue(closed[0]);
                assertArrayEquals((first + last).getBytes(StandardCharsets.UTF_8), output.toByteArray());
                return new ByteArrayInputStream(output.toByteArray());
            });
            assertThrows(IOException.class, () -> doc.append(0, "x"));
        }
    }

    @Test public void detectsShortExtraAndSameLengthWrongContentAndNull() throws Exception {
        for (String received : new String[]{"{", "{}x", "[]", null}) {
            try (BackupDocument doc = new BackupDocument(new ByteArrayOutputStream(), 2)) {
                doc.append(0, "{}");
                assertThrows(IOException.class, () -> doc.verify(() -> received == null ? null :
                    new ByteArrayInputStream(received.getBytes(StandardCharsets.UTF_8))));
            }
        }
    }

    @Test public void rejectsOffsetReplayUnpairedSurrogateAndEarlyFinish() throws Exception {
        try (BackupDocument doc = new BackupDocument(new ByteArrayOutputStream(), 2)) {
            doc.append(0, "{");
            assertThrows(IOException.class, () -> doc.append(0, "{"));
            assertThrows(IOException.class, () -> doc.append(1, "\uD83C"));
            assertThrows(IOException.class, () -> doc.append(1, "xx"));
            assertThrows(IOException.class, () -> doc.verify(() -> { throw new AssertionError(); }));
        }
    }

    @Test public void closeFailureCannotBeMistakenForVerifiedCopy() throws Exception {
        assertThrows(IOException.class, () -> new BackupDocument(null, 2));
        try (BackupDocument doc = new BackupDocument(new ByteArrayOutputStream() {
            @Override public void close() throws IOException { throw new IOException("out of space"); }
        }, 2)) {
            doc.append(0, "{}");
            assertThrows(IOException.class, () -> doc.verify(() -> { throw new AssertionError(); }));
        }
    }
}
