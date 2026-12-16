package app.lovable.privacygallery;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;

/** Single bounded RAM buffer; EOF requires explicit exact-length commit. */
final class RestoreChunkInput extends InputStream {
    static final int CHUNK_BYTES = 192 * 1024;
    private final long expected, idleNanos;
    private long accepted;
    private byte[] pending;
    private int position;
    private boolean ended, aborted;
    RestoreChunkInput(long expected) { this(expected, 30_000L); }
    RestoreChunkInput(long expected, long idleMs) {
        if (expected <= 0 || idleMs <= 0) throw new IllegalArgumentException("Invalid restore length");
        this.expected = expected;
        this.idleNanos = TimeUnit.MILLISECONDS.toNanos(idleMs);
    }
    private void active() throws IOException {
        if (aborted) throw new IOException("Restore cancelled");
    }
    private void awaitChange(long deadline) throws IOException {
        long remaining = deadline - System.nanoTime();
        if (remaining <= 0) { abort(); throw new IOException("Restore stream timed out"); }
        try { TimeUnit.NANOSECONDS.timedWait(this, remaining); }
        catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            abort();
            throw new IOException("Restore stream interrupted");
        }
    }
    synchronized long append(long offset, byte[] bytes) throws IOException {
        active();
        if (ended || offset != accepted || bytes == null || bytes.length == 0 ||
                bytes.length > CHUNK_BYTES || bytes.length > expected - accepted)
            throw new IOException("Invalid restore chunk");
        long deadline = System.nanoTime() + idleNanos;
        while (pending != null) { awaitChange(deadline); active(); }
        if (ended || offset != accepted) throw new IOException("Restore session changed");
        pending = bytes;
        position = 0;
        accepted += bytes.length;
        notifyAll();
        return accepted;
    }
    synchronized void finish() throws IOException {
        active();
        if (ended || accepted != expected) throw new IOException("Incomplete restore stream");
        ended = true;
        notifyAll();
    }
    synchronized void abort() {
        aborted = true;
        if (pending != null) Arrays.fill(pending, (byte) 0);
        pending = null;
        notifyAll();
    }
    @Override public synchronized int read(byte[] dst, int off, int len) throws IOException {
        if (dst == null) throw new NullPointerException();
        if (off < 0 || len < 0 || len > dst.length - off) throw new IndexOutOfBoundsException();
        if (len == 0) return 0;
        active();
        long deadline = System.nanoTime() + idleNanos;
        while (pending == null && !ended) { awaitChange(deadline); active(); }
        if (pending == null) return -1;
        int count = Math.min(len, pending.length - position);
        System.arraycopy(pending, position, dst, off, count);
        Arrays.fill(pending, position, position + count, (byte) 0);
        position += count;
        if (position == pending.length) { pending = null; position = 0; notifyAll(); }
        return count;
    }
    @Override public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 0 ? -1 : one[0] & 255;
    }
    @Override public void close() { abort(); }
}
