package app.tyaga.journal;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** A single ordered UTF-8 transfer. The destination must be re-opened after close. */
final class BackupDocument implements Closeable {
    interface ReadBack { InputStream open() throws IOException; }
    private final int length;
    private final MessageDigest digest;
    private OutputStream output;
    private int position;
    private long bytes;

    BackupDocument(OutputStream output, int length) throws IOException {
        if (output == null) throw new IOException("No output stream");
        this.output = output;
        this.length = length;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            close();
            throw new IOException(e);
        }
    }

    void append(int offset, String text) throws IOException {
        if (output == null || offset != position || text == null || text.isEmpty()
            || text.length() > 65536 || text.length() > length - position
            || !StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
            throw new IOException("Invalid backup chunk");
        }
        byte[] chunk = text.getBytes(StandardCharsets.UTF_8);
        output.write(chunk);
        digest.update(chunk);
        position += text.length();
        bytes += chunk.length;
    }

    void verify(ReadBack document) throws IOException {
        if (output == null || position != length || bytes == 0) throw new IOException("Incomplete backup");
        close(); // A provider can fail at close, or publish the written bytes only now.
        byte[] expected = digest.digest();
        long remaining = bytes;
        try (InputStream input = document.open()) {
            if (input == null) throw new IOException("No input stream");
            byte[] buffer = new byte[32768];
            while (remaining > 0) {
                int n = input.read(buffer, 0, (int) Math.min(remaining, buffer.length));
                if (n <= 0) throw new IOException("Short read");
                digest.update(buffer, 0, n);
                remaining -= n;
            }
            // Bound reads even with a defective provider returning an infinite stream.
            if (input.read() != -1 || !MessageDigest.isEqual(expected, digest.digest())) {
                throw new IOException("Backup mismatch");
            }
        }
    }

    @Override public void close() throws IOException {
        OutputStream stream = output;
        output = null;
        if (stream != null) stream.close();
    }
}
