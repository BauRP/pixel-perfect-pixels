package app.lovable.privacygallery;

import android.app.Activity;
import android.app.PendingIntent;
import android.app.RecoverableSecurityException;
import android.app.WallpaperManager;
import android.content.ContentResolver;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.ContentUris;
import android.content.Intent;
import android.content.IntentSender;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import android.Manifest;
import android.content.pm.PackageManager;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Nova Gallery — SecureVault native bridge.
 *
 * Responsibilities:
 *  1. Enforce a private, non-indexable vault directory inside the app's
 *     internal storage (filesDir/nova_vault) guarded by a .nomedia marker.
 *  2. Permanently delete the ORIGINAL media from public storage after the
 *     encrypted copy has been written into the vault, so the file vanishes
 *     from the system gallery and from every third-party file manager.
 *
 * Deletion strategy (per Android version):
 *  • API <= 29  → direct File.delete() + MediaStore row removal.
 *  • API >= 30  → MediaStore row removal; if the OS denies ownership the
 *                 uris are batched into MediaStore.createDeleteRequest()
 *                 and confirmed by the user in a single system dialog.
 *                 With MANAGE_EXTERNAL_STORAGE granted the direct path is
 *                 used and no dialog appears at all.
 */
@CapacitorPlugin(name = "SecureVault")
public class SecureVaultPlugin extends Plugin {

    private static final java.util.concurrent.Semaphore METADATA_PERMIT =
            new java.util.concurrent.Semaphore(1);

    private interface MetadataOperation { JSObject run() throws Exception; }

    private void runMetadataOperation(PluginCall call, MetadataOperation operation) {
        if (!METADATA_PERMIT.tryAcquire()) {
            call.reject("Protected Safe key busy");
            return;
        }
        try {
            new Thread(() -> {
                JSObject result = null;
                try { result = operation.run(); }
                catch (Exception ignored) { /* never log metadata or provider exceptions */ }
                finally { METADATA_PERMIT.release(); }
                if (result == null) call.reject("Protected Safe key unavailable");
                else call.resolve(result);
            }, "nova-safe-metadata").start();
        } catch (RuntimeException unavailable) {
            METADATA_PERMIT.release();
            call.reject("Protected Safe key unavailable");
        }
    }

    @PluginMethod
    public void sealVaultMetadata(PluginCall call) {
        final String metadata = call.getString("metadata");
        runMetadataOperation(call, () -> {
            DeviceBoundVaultMetadata.Envelope sealed =
                    new DeviceBoundVaultMetadata(DeviceBoundVaultMetadata.ALIAS).seal(metadata);
            JSObject result = new JSObject();
            result.put("iv", sealed.iv);
            result.put("ciphertext", sealed.ciphertext);
            return result;
        });
    }

    @PluginMethod
    public void unsealVaultMetadata(PluginCall call) {
        final String iv = call.getString("iv");
        final String ciphertext = call.getString("ciphertext");
        runMetadataOperation(call, () -> {
            String metadata = new DeviceBoundVaultMetadata(DeviceBoundVaultMetadata.ALIAS).unseal(iv, ciphertext);
            JSObject result = new JSObject();
            result.put("metadata", metadata);
            return result;
        });
    }

    // Read bounded encrypted private data only, not arbitrary filesystem paths.
    private static final int SAFE_PULL_BYTES = 192 * 1024;
    private static final java.util.concurrent.Semaphore SAFE_PULL_PERMITS =
            new java.util.concurrent.Semaphore(2);

    @PluginMethod
    public void readPrivateCipherChunk(PluginCall call) {
        final String path = call.getString("path");
        final String offsetText = call.getString("offset");
        final String sizeText = call.getString("size");
        if (path == null || !path.matches("nova_vault/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9_-]{1,128}\\.enc") ||
                offsetText == null || sizeText == null ||
                !offsetText.matches("0|[1-9][0-9]{0,15}") || !sizeText.matches("[1-9][0-9]{0,15}")) {
            call.reject("Invalid encrypted Safe request");
            return;
        }
        if (!SAFE_PULL_PERMITS.tryAcquire()) {
            call.reject("Encrypted Safe reader busy");
            return;
        }
        try {
            new Thread(() -> {
                JSObject reply = null;
                try {
                    long offset = Long.parseLong(offsetText);
                    long size = Long.parseLong(sizeText);
                    if (size < 16 || size > 9007199254740991L || offset >= size)
                        throw new IOException("Invalid encrypted length");
                    File root = getContext().getFilesDir().getCanonicalFile();
                    File file = new File(root, path);
                    // Do not follow a symlink or accept a canonical alias.
                    if (!file.getCanonicalFile().equals(file) || !file.isFile())
                        throw new IOException("Invalid encrypted file");
                    int count = (int) Math.min(SAFE_PULL_BYTES, size - offset);
                    byte[] bytes = new byte[count];
                    try (java.io.RandomAccessFile input = new java.io.RandomAccessFile(file, "r")) {
                        if (input.length() != size) throw new IOException("Encrypted length changed");
                        input.seek(offset);
                        input.readFully(bytes);
                        if (input.length() != size) throw new IOException("Encrypted length changed");
                        reply = new JSObject();
                        reply.put("offset", offsetText);
                        reply.put("size", sizeText);
                        reply.put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP));
                    } finally { java.util.Arrays.fill(bytes, (byte) 0); }
                } catch (Exception ignored) {
                    reply = null;
                } finally { SAFE_PULL_PERMITS.release(); }
                if (reply == null) call.reject("Encrypted Safe chunk unavailable");
                else call.resolve(reply);
            }, "nova-safe-cipher-pull").start();
        } catch (RuntimeException unavailable) {
            SAFE_PULL_PERMITS.release();
            call.reject("Encrypted Safe reader unavailable");
        }
    }

    // A large public source is opened once; each request returns at most
    // 192 KiB. A provider which cannot seek remains supported. One admitted
    // request and one cursor per plugin, idle cleanup and grant checks.
    private static final java.util.concurrent.Semaphore PUBLIC_PULL_PERMIT =
            new java.util.concurrent.Semaphore(1);
    private static final java.util.concurrent.ScheduledThreadPoolExecutor PUBLIC_PULL_WORKER =
            new java.util.concurrent.ScheduledThreadPoolExecutor(1);
    static { PUBLIC_PULL_WORKER.setRemoveOnCancelPolicy(true); }
    private final java.util.concurrent.atomic.AtomicBoolean publicPullCleanupQueued =
            new java.util.concurrent.atomic.AtomicBoolean();
    private PublicPullSession publicPullSession;
    private java.util.concurrent.ScheduledFuture<?> publicPullExpiry;

    private static final class PublicPullSession {
        final InputStream input;
        final Uri uri;
        final int grants;
        final long epoch;
        final String token = java.util.UUID.randomUUID().toString();
        long offset;
        PublicPullSession(InputStream input, Uri uri, int grants, long epoch) {
            this.input = input;
            this.uri = uri;
            this.grants = grants;
            this.epoch = epoch;
        }
    }

    private void closePublicPull() {
        if (publicPullExpiry != null) publicPullExpiry.cancel(false);
        publicPullExpiry = null;
        PublicPullSession session = publicPullSession;
        publicPullSession = null;
        if (session != null) {
            try { session.input.close(); } catch (IOException ignored) {}
        }
    }

    private void retirePublicPullAfterLifecycleChange() {
        if (!publicPullCleanupQueued.compareAndSet(false, true)) return;
        PUBLIC_PULL_WORKER.execute(() -> {
            publicPullCleanupQueued.set(false);
            PublicPullSession session = publicPullSession;
            if (session != null && !canReadOriginalMediaGrant(session.grants, session.epoch))
                closePublicPull();
        });
    }

    @PluginMethod
    public void readPublicMediaPage(PluginCall call) {
        String raw = call.getString("uri");
        Uri uri = raw == null ? null : Uri.parse(raw);
        String token = call.getString("token");
        String offsetText = call.getString("offset");
        final int grants = mediaGrantMask();
        final long epoch = mediaAccessEpoch.get();
        if (!PublicMediaDeletionPolicy.isPublicMediaUri(uri) ||
                offsetText == null || !offsetText.matches("0|[1-9][0-9]{0,15}") ||
                (token == null && !"0".equals(offsetText)) ||
                (token != null && (token.length() != 36 || "0".equals(offsetText))) ||
                !canReadOriginalMediaGrant(grants, epoch)) {
            call.reject("Public media read unavailable");
            return;
        }
        if (!PUBLIC_PULL_PERMIT.tryAcquire()) {
            call.reject("Public media reader busy");
            return;
        }
        try {
            PUBLIC_PULL_WORKER.execute(() -> {
                JSObject reply = null;
                try {
                    long offset = Long.parseLong(offsetText);
                    PublicPullSession session = publicPullSession;
                    // A stale token cannot close the newer stream.
                    if (token != null && (session == null || !session.token.equals(token) ||
                            !session.uri.equals(uri) || session.offset != offset)) {
                        throw new StaleMediaPageException();
                    }
                    if (!canReadOriginalMediaGrant(grants, epoch))
                        throw new IOException("Media access changed");
                    if (token == null) {
                        closePublicPull();
                        ContentResolver resolver = getContext().getContentResolver();
                        // MediaStore.Files also contains documents. Admit only
                        // a provider-confirmed image/video, retain the original URI.
                        if (resolveTypedMediaUri(resolver, uri) == null ||
                                !canReadOriginalMediaGrant(grants, epoch))
                            throw new IOException("Media unavailable");
                        InputStream input = resolver.openInputStream(uri);
                        if (input == null) throw new IOException("Media unavailable");
                        session = new PublicPullSession(input, uri, grants, epoch);
                        publicPullSession = session;
                    }
                    if (session.grants != grants || session.epoch != epoch)
                        throw new IOException("Media access changed");
                    byte[] bytes = new byte[SAFE_PULL_BYTES];
                    try {
                        int count = 0;
                        boolean done = false;
                        while (count < bytes.length) {
                            if (!canReadOriginalMediaGrant(grants, epoch))
                                throw new IOException("Media access changed");
                            int read = session.input.read(bytes, count, bytes.length - count);
                            if (read < 0) { done = true; break; }
                            if (read == 0) throw new IOException("Media stream stalled");
                            count += read;
                        }
                        if (!canReadOriginalMediaGrant(grants, epoch))
                            throw new IOException("Media access changed");
                        if (offset > 9007199254740991L - count)
                            throw new IOException("Invalid media size");
                        session.offset = offset + count;
                        reply = new JSObject();
                        reply.put("token", session.token);
                        reply.put("offset", offsetText);
                        reply.put("data", android.util.Base64.encodeToString(bytes, 0, count,
                                android.util.Base64.NO_WRAP));
                        reply.put("done", done);
                        if (done) closePublicPull();
                        else {
                            if (publicPullExpiry != null) publicPullExpiry.cancel(false);
                            final PublicPullSession owned = session;
                            publicPullExpiry = PUBLIC_PULL_WORKER.schedule(() -> {
                                if (publicPullSession == owned) closePublicPull();
                            }, 30, java.util.concurrent.TimeUnit.SECONDS);
                        }
                    } finally { java.util.Arrays.fill(bytes, (byte) 0); }
                } catch (StaleMediaPageException stale) {
                    reply = null;
                } catch (Exception unavailable) {
                    closePublicPull();
                    reply = null;
                } finally { PUBLIC_PULL_PERMIT.release(); }
                if (reply == null) call.reject("Public media chunk unavailable");
                else call.resolve(reply);
            });
        } catch (RuntimeException unavailable) {
            PUBLIC_PULL_PERMIT.release();
            call.reject("Public media reader unavailable");
        }
    }

    // ── Runtime media permission (READ_MEDIA_* / READ_EXTERNAL_STORAGE) ─────
    public static final int MEDIA_PERM_REQUEST_CODE = 4917;
    private volatile PluginCall pendingMediaCall = null;
    private final java.util.concurrent.atomic.AtomicLong mediaAccessEpoch = new java.util.concurrent.atomic.AtomicLong();
    private volatile boolean mediaForeground = true;

    public static final int DELETE_REQUEST_CODE = 7311;
    private static final String VAULT_DIR = "nova_vault";

    private static volatile SecureVaultPlugin instance = null;
    private volatile PluginCall pendingDeleteCall;
    private boolean pendingDeleteVerifying;
    private List<String> pendingDeletePaths;
    private List<Uri> pendingDeleteUris;
    private List<String> pendingAlreadyDeleted;
    private List<PendingIntent> pendingAndroid10Requests;
    private int pendingAndroid10Index;
    private int pendingDeleteGrantMask;

    @Override
    public void load() {
        super.load();
        instance = this;
        ensureVaultDir();
        // Expired decrypted share copies are private and may only be deleted
        // after receivers had enough time to open the FileProvider URI.
        final File cacheRoot = getContext().getCacheDir();
        new Thread(() -> PrivateShareStaging.cleanupExpired(
                cacheRoot, System.currentTimeMillis()), "NovaShareCacheCleanup").start();
    }

    private static String[] mediaPermissions() {
        if (Build.VERSION.SDK_INT >= 34) {
            return new String[] {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"
            };
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return new String[] { Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO };
        }
        return new String[] { Manifest.permission.READ_EXTERNAL_STORAGE };
    }

    private int mediaGrantMask() {
        int mask = 0;
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_IMAGES)
                    == PackageManager.PERMISSION_GRANTED) mask |= MediaAccessPolicy.IMAGES;
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_VIDEO)
                    == PackageManager.PERMISSION_GRANTED) mask |= MediaAccessPolicy.VIDEOS;
        } else if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED) mask |= MediaAccessPolicy.LEGACY;
        if (Build.VERSION.SDK_INT >= 34 && ContextCompat.checkSelfPermission(getContext(),
                "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED)
            mask |= MediaAccessPolicy.SELECTED;
        if (Build.VERSION.SDK_INT >= 30 && Environment.isExternalStorageManager())
            mask |= MediaAccessPolicy.ALL_FILES;
        return mask;
    }

    /** "granted" | "partial" (Android 14 selected photos) | "denied" | "prompt". */
    private String mediaPermissionState() {
        return mediaPermissionState(mediaGrantMask());
    }

    private String mediaPermissionState(int grants) {
        Activity a = getActivity();
        String granted = MediaAccessPolicy.grantedState(grants);
        if (granted != null) return granted;
        boolean asked = getContext().getSharedPreferences("nova_perm", 0).getBoolean("media_asked", false);
        if (!asked) return "prompt";
        if (a != null) {
            for (String p : mediaPermissions()) {
                if (ActivityCompat.shouldShowRequestPermissionRationale(a, p)) return "prompt";
            }
        }
        return "denied";
    }

    @PluginMethod
    public void checkMediaPermission(PluginCall call) {
        final Activity owner = getActivity();
        final int grants = mediaGrantMask();
        final long epoch = mediaAccessEpoch.get();
        if (owner == null || owner.isFinishing() || owner.isDestroyed()) {
            call.reject("Media permission activity unavailable");
            return;
        }
        // Read the permission label and rationale under one main-thread
        // lifecycle generation, just like a queued permission request.
        owner.runOnUiThread(() -> {
            if (instance != this || owner != getActivity() ||
                    owner.isFinishing() || owner.isDestroyed() ||
                    !MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(
                            grants, epoch, mediaGrantMask(), mediaAccessEpoch.get(),
                            pendingMediaCall != null, mediaForeground)) {
                call.reject("Media permission snapshot superseded");
                return;
            }
            JSObject r = new JSObject();
            r.put("state", mediaPermissionState(grants));
            call.resolve(r);
        });
    }

    @PluginMethod
    public void requestMediaPermission(PluginCall call) {
        final long epoch = mediaAccessEpoch.get();
        final int grants = mediaGrantMask();
        Activity activity = getActivity();
        if (instance != this || !mediaForeground || activity == null ||
                activity.isFinishing() || activity.isDestroyed()) {
            call.reject("Media permission activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> requestMediaPermissionOnMain(call, activity, grants, epoch));
    }

    private void requestMediaPermissionOnMain(PluginCall call, Activity owner, int grants, long epoch) {
        if (instance != this || !mediaForeground || owner != getActivity() ||
                owner.isFinishing() || owner.isDestroyed()) {
            call.reject("Media permission activity unavailable");
            return;
        }
        String st = mediaPermissionState();
        Activity a = getActivity();
        boolean reselect = call.getBoolean("reselect", false);
        // An outstanding dialog owns the eventual decision. A separate
        // bridge caller may not obtain a premature successful receipt.
        if (pendingMediaCall != null) {
            call.reject("Media permission decision pending");
            return;
        }
        // Even the no-dialog fast path must belong to the original
        // foreground grant. A newer grant cannot settle a retired request.
        if (!MediaPermissionDialogPolicy.canLaunchUnderOriginalAccess(
                grants, epoch, mediaGrantMask(), mediaAccessEpoch.get(),
                pendingMediaCall != null, mediaForeground)) {
            call.reject("Media permission request superseded");
            return;
        }
        if (!MediaPermissionDialogPolicy.shouldLaunchDialog(
                st, reselect, false, a != null)) {
            JSObject r = new JSObject();
            r.put("state", st);
            call.resolve(r);
            return;
        }
        pendingMediaCall = call;
        mediaAccessEpoch.incrementAndGet();
        Log.i("GalleryScan", "requesting media permission");
        try {
            ActivityCompat.requestPermissions(a, mediaPermissions(), MEDIA_PERM_REQUEST_CODE);
        } catch (RuntimeException ignored) {
            if (pendingMediaCall == call) {
                pendingMediaCall = null;
                mediaAccessEpoch.incrementAndGet();
                call.reject("Media permission request unavailable");
            }
        }
    }

    /** Called only for the Activity owning the live Capacitor bridge. */
    public static void onMediaPermissionResult(Activity owner, String[] permissions, int[] grantResults) {
        SecureVaultPlugin plugin = instance;
        if (plugin == null || plugin.getActivity() != owner) return;
        PluginCall c = plugin.pendingMediaCall;
        plugin.pendingMediaCall = null;
        if (c == null) return;
        plugin.mediaAccessEpoch.incrementAndGet();
        // Android can return empty arrays when a request is interrupted.
        // No completed user decision exists; keep earlier asked state only.
        if (!MediaPermissionDialogPolicy.hasCompletedResult(mediaPermissions(), permissions, grantResults)) {
            c.reject("Media permission request interrupted");
            return;
        }
        // Persist only a genuine completed decision. Activity/process
        // death during a first prompt cannot manufacture a prior denial.
        plugin.getContext().getSharedPreferences("nova_perm", 0)
                .edit().putBoolean("media_asked", true).apply();
        JSObject r = new JSObject();
        String st = plugin.mediaPermissionState();
        Log.i("GalleryScan", "media permission result: " + st);
        r.put("state", st);
        c.resolve(r);
    }

    @Override
    protected void handleOnPause() {
        mediaForeground = false;
        mediaAccessEpoch.incrementAndGet();
        retireMediaPagesAfterLifecycleChange();
        retirePublicPullAfterLifecycleChange();
        cancelStreamingRestore();
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        // Selected media can change outside our dialog without changing grant bits.
        mediaAccessEpoch.incrementAndGet();
        mediaForeground = true;
        retireMediaPagesAfterLifecycleChange();
        retirePublicPullAfterLifecycleChange();
        super.handleOnResume();
    }

    @Override
    protected void handleOnDestroy() {
        mediaForeground = false;
        // An old Activity must not leave a static pending permission call
        // that blocks the next bridge after rotation/manual boot recovery.
        if (instance == this) instance = null;
        PluginCall permission = pendingMediaCall;
        mediaAccessEpoch.incrementAndGet();
        retireMediaPagesAfterLifecycleChange();
        retirePublicPullAfterLifecycleChange();
        cancelStreamingRestore();
        pendingMediaCall = null;
        if (permission != null) permission.reject("Media permission activity destroyed");
        PluginCall deletion = pendingDeleteCall;
        pendingDeleteVerifying = false;
        pendingDeleteCall = null;
        pendingDeletePaths = null;
        pendingDeleteUris = null;
        pendingAlreadyDeleted = null;
        pendingFailedPaths = null;
        pendingAndroid10Requests = null;
        pendingAndroid10Index = 0;
        if (deletion != null) {
            deletion.setKeepAlive(false);
            deletion.reject("Media deletion activity destroyed; result unconfirmed");
        }
        super.handleOnDestroy();
    }

    // Read shared media by MediaStore content URIs: works with scoped storage.
    @PluginMethod
    public void getMediaItems(PluginCall call) {
        final long beforeEpoch = mediaAccessEpoch.get();
        final int beforeGrants = mediaGrantMask();
        final String beforePermission = mediaPermissionState(beforeGrants);
        final boolean admitted = canReadOriginalMediaGrant(beforeGrants, beforeEpoch);
        Runnable worker = () -> {
            JSArray items = new JSArray();
            if (!admitted || !canReadOriginalMediaGrant(beforeGrants, beforeEpoch)) {
                JSObject result = new JSObject();
                result.put("items", items);
                result.put("permissionState", mediaPermissionState());
                result.put("permissionChanged", true);
                call.resolve(result);
                return;
            }
            boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
            Uri collection = MediaStore.Files.getContentUri("external");
            try (Cursor cursor = queryMediaSnapshot(modern, collection)) {
                // A null cursor is a failed provider query, not an empty library.
                if (cursor == null) throw new IOException("MediaStore cursor unavailable");
                int skippedRows = 0;
                int visitedRows = 0;
                boolean scanRetired = false;
                while (cursor.moveToNext()) {
                    // Do not continue materializing a large selected-media
                    // index after its original foreground grant is retired.
                    // The final permission receipt still discards every row.
                    if ((visitedRows++ & 127) == 0 &&
                            !canReadOriginalMediaGrant(beforeGrants, beforeEpoch)) {
                        // Latch the interruption even if the same permission
                        // bits are restored before the final receipt.
                        scanRetired = true;
                        break;
                    }
                    try {
                        JSObject obj = mediaSnapshotRow(cursor, modern, collection);
                        if (obj == null) skippedRows++;
                        else items.put(obj);
                    } catch (RuntimeException invalidRow) {
                        // Never log personal media names, paths, or provider data.
                        skippedRows++;
                    }
                }
                int afterGrants = mediaGrantMask();
                String afterPermission = mediaPermissionState(afterGrants);
                boolean permissionChanged = !MediaAccessPolicy.canPublishCompletedScan(
                        scanRetired, beforePermission.equals(afterPermission),
                        canReadOriginalMediaGrant(beforeGrants, beforeEpoch));
                JSObject result = new JSObject();
                // A query started with a wider grant must never publish that
                // result after the OS reports a narrower grant.
                result.put("items", permissionChanged ? new JSArray() : items);
                result.put("skippedRows", skippedRows);
                result.put("permissionState", afterPermission);
                result.put("permissionChanged", permissionChanged);
                call.resolve(result);
            } catch (Exception error) {
                // Avoid exposing any personal filenames from provider exceptions.
                call.reject("MediaStore scan temporarily unavailable");
            }
        };
        try { new Thread(worker, "nova-media-scan").start(); }
        catch (RuntimeException unavailable) { call.reject("MediaStore scan temporarily unavailable"); }
    }

    private Cursor queryMediaSnapshot(boolean modern, Uri collection) {
        String[] projection = modern
            ? new String[] { MediaStore.Files.FileColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.MIME_TYPE,
                MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED,
                MediaStore.MediaColumns.RELATIVE_PATH }
            : new String[] { MediaStore.Files.FileColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.MIME_TYPE,
                MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED,
                MediaStore.MediaColumns.DATA };
        String filter = MediaStore.Files.FileColumns.MEDIA_TYPE + "=? OR "
            + MediaStore.Files.FileColumns.MEDIA_TYPE + "=?";
        String[] args = { Integer.toString(MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE),
                          Integer.toString(MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO) };
        return getContext().getContentResolver().query(collection, projection, filter, args,
                MediaStore.MediaColumns.DATE_MODIFIED + " DESC, " + MediaStore.Files.FileColumns._ID + " DESC");
    }

    private JSObject mediaSnapshotRow(Cursor cursor, boolean modern, Uri collection) {
        final long mediaId = cursor.getLong(0);
        String name = cursor.getString(1);
        // One malformed OEM media entry must not abort the
        // entire library. Report skipped rows to the WebView:
        // skipping ALL entries is not proof of an empty gallery.
        if (!MediaStoreCursorPolicy.isValidMediaRow(mediaId, name)) {
            return null;
        }
        String mime = cursor.getString(2);
        String directory = cursor.getString(5);
        if (!modern) {
            File f = directory == null ? null : new File(directory);
            directory = f == null || f.getParent() == null ? "" : f.getParent();
            String root = Environment.getExternalStorageDirectory().getAbsolutePath();
            if (directory.startsWith(root + "/"))
                directory = directory.substring(root.length() + 1);
        }
        JSObject obj = new JSObject();
        obj.put("uri", ContentUris.withAppendedId(collection, mediaId).toString());
        obj.put("name", name);
        obj.put("mime", MediaStoreCursorPolicy.mimeOrEmpty(mime));
        obj.put("size", Math.max(0L, cursor.getLong(3)));
        obj.put("mtime", Math.max(0L, cursor.getLong(4)) * 1000L);
        obj.put("relativePath", directory == null ? "" : directory);
        return obj;
    }

    // A single native cursor snapshot is consumed on demand. There is no
    // unbounded queue of bridge messages, no SQL OFFSET requery between
    // pages and no publication of rows after the original grant changes.
    private static final int MEDIA_PAGE_ROWS = 512;
    private static final java.util.concurrent.Semaphore PAGE_PERMIT =
            new java.util.concurrent.Semaphore(1);
    private static final java.util.concurrent.ScheduledThreadPoolExecutor PAGE_WORKER =
            new java.util.concurrent.ScheduledThreadPoolExecutor(1);
    static { PAGE_WORKER.setRemoveOnCancelPolicy(true); }
    // These fields are owned exclusively by PAGE_WORKER.
    private MediaPageSession mediaPageSession;
    private java.util.concurrent.ScheduledFuture<?> mediaPageExpiry;
    private final java.util.concurrent.atomic.AtomicBoolean mediaPageCleanupQueued =
            new java.util.concurrent.atomic.AtomicBoolean();

    private void retireMediaPagesAfterLifecycleChange() {
        if (!mediaPageCleanupQueued.compareAndSet(false, true)) return;
        PAGE_WORKER.execute(() -> {
            mediaPageCleanupQueued.set(false);
            MediaPageSession session = mediaPageSession;
            if (session != null && !canReadOriginalMediaGrant(session.grants, session.epoch))
                closeMediaPageSession();
        });
    }

    private static final class MediaPageSession {
        final Cursor cursor;
        final boolean modern;
        final Uri collection;
        final int grants;
        final long epoch;
        final String permission;
        final String token = java.util.UUID.randomUUID().toString();
        int offset;
        volatile boolean changed;
        final android.database.ContentObserver observer = new android.database.ContentObserver(null) {
            @Override public void onChange(boolean selfChange) { changed = true; }
        };
        MediaPageSession(Cursor cursor, boolean modern, Uri collection, int grants, long epoch, String permission) {
            this.cursor = cursor;
            this.modern = modern;
            this.collection = collection;
            this.grants = grants;
            this.epoch = epoch;
            this.permission = permission;
        }
        void close() {
            try { cursor.unregisterContentObserver(observer); } catch (RuntimeException ignored) {}
            try { cursor.close(); } catch (RuntimeException ignored) {}
        }
    }

    private void closeMediaPageSession() {
        if (mediaPageExpiry != null) mediaPageExpiry.cancel(false);
        mediaPageExpiry = null;
        MediaPageSession session = mediaPageSession;
        mediaPageSession = null;
        if (session != null) session.close();
    }

    private JSObject mediaPagePermissionChanged() {
        closeMediaPageSession();
        JSObject result = new JSObject();
        result.put("items", new JSArray());
        result.put("permissionChanged", true);
        result.put("permissionState", mediaPermissionState());
        return result;
    }

    @PluginMethod
    public void getMediaPage(PluginCall call) {
        final String token = call.getString("token");
        final Integer offset = call.getInt("offset", 0);
        final int grants = mediaGrantMask();
        final long epoch = mediaAccessEpoch.get();
        if (offset == null || offset < 0 || (token == null && offset != 0) ||
                (token != null && (token.length() != 36 || offset == 0))) {
            call.reject("Invalid MediaStore page request");
            return;
        }
        if (!PAGE_PERMIT.tryAcquire()) {
            call.reject("MediaStore page busy");
            return;
        }
        try {
            PAGE_WORKER.execute(() -> {
                JSObject result = null;
                try {
                    result = readMediaPage(token, offset, grants, epoch);
                } catch (StaleMediaPageException ignored) {
                    // A late callback cannot destroy a newer cursor.
                } catch (Exception ignored) {
                    closeMediaPageSession();
                } finally { PAGE_PERMIT.release(); }
                if (result == null) call.reject("MediaStore page unavailable");
                else call.resolve(result);
            });
        } catch (RuntimeException unavailable) {
            PAGE_PERMIT.release();
            call.reject("MediaStore page unavailable");
        }
    }

    private static final class StaleMediaPageException extends IOException {}

    private JSObject readMediaPage(String token, int offset, int grants, long epoch) throws Exception {
        // Reject a continuation of another snapshot before closing anything.
        MediaPageSession existing = mediaPageSession;
        if (token != null && (existing == null || !token.equals(existing.token) ||
                offset != existing.offset)) throw new StaleMediaPageException();
        if (!canReadOriginalMediaGrant(grants, epoch)) return mediaPagePermissionChanged();
        if (token == null) {
            closeMediaPageSession();
            boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
            Uri collection = MediaStore.Files.getContentUri("external");
            Cursor cursor = queryMediaSnapshot(modern, collection);
            if (cursor == null) throw new IOException("MediaStore cursor unavailable");
            MediaPageSession session = new MediaPageSession(cursor, modern, collection, grants, epoch,
                    mediaPermissionState(grants));
            mediaPageSession = session;
            cursor.registerContentObserver(session.observer);
        }
        MediaPageSession session = mediaPageSession;
        if (session == null || (token != null && !token.equals(session.token)) ||
                offset != session.offset) throw new IOException("MediaStore page expired");
        if (session.grants != grants || session.epoch != epoch ||
                !canReadOriginalMediaGrant(session.grants, session.epoch))
            return mediaPagePermissionChanged();
        if (session.changed) throw new IOException("MediaStore snapshot changed");
        JSArray items = new JSArray();
        int visited = 0;
        int skipped = 0;
        boolean done = false;
        while (visited < MEDIA_PAGE_ROWS) {
            if ((visited & 127) == 0 && !canReadOriginalMediaGrant(session.grants, session.epoch))
                return mediaPagePermissionChanged();
            if (!session.cursor.moveToNext()) { done = true; break; }
            visited++;
            try {
                JSObject row = mediaSnapshotRow(session.cursor, session.modern, session.collection);
                if (row == null) skipped++;
                else items.put(row);
            } catch (RuntimeException invalidRow) { skipped++; }
        }
        if (session.changed) throw new IOException("MediaStore snapshot changed");
        String permission = mediaPermissionState();
        if (!session.permission.equals(permission) ||
                !canReadOriginalMediaGrant(session.grants, session.epoch))
            return mediaPagePermissionChanged();
        session.offset = Math.addExact(session.offset, visited);
        JSObject result = new JSObject();
        result.put("items", items);
        result.put("skippedRows", skipped);
        result.put("permissionState", permission);
        result.put("permissionChanged", false);
        result.put("token", session.token);
        result.put("offset", session.offset);
        result.put("done", done);
        if (done) closeMediaPageSession();
        else {
            if (mediaPageExpiry != null) mediaPageExpiry.cancel(false);
            mediaPageExpiry = PAGE_WORKER.schedule(() -> {
                if (mediaPageSession == session) closeMediaPageSession();
            }, 30, java.util.concurrent.TimeUnit.SECONDS);
        }
        return result;
    }

    private boolean canReadOriginalMediaGrant(int grants, long epoch) {
        return instance == this && MediaAccessPolicy.canReadPublicMedia(grants, epoch,
                mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground);
    }

    // Across activity recreation, a stalled legacy provider must not create
    // an unbounded number of thumbnail workers when the WebView retries.
    private static final java.util.concurrent.Semaphore IMAGE_THUMBNAIL_PERMITS =
            new java.util.concurrent.Semaphore(2);

    static long legacyImageThumbnailId(Uri uri) {
        return legacyMediaThumbnailId(uri, false);
    }

    static long legacyMediaThumbnailId(Uri uri, boolean video) {
        if (!MediaSharePolicy.isPublicMediaUri(uri)
                || !"external".equals(uri.getPathSegments().get(0))
                || !(video ? "video" : "images").equals(uri.getPathSegments().get(1))) return -1;
        try { return ContentUris.parseId(uri); }
        catch (NumberFormatException invalid) { return -1; }
    }

    /** A small platform thumbnail avoids allocating original photo bitmaps in
     * the WebView. Only an exact public image URI may be requested. */
    @PluginMethod
    public void getImageThumbnail(PluginCall call) {
        getPublicMediaThumbnail(call, false);
    }

    @PluginMethod
    public void getVideoThumbnail(PluginCall call) {
        getPublicMediaThumbnail(call, true);
    }

    private void getPublicMediaThumbnail(PluginCall call, boolean video) {
        final String raw = call.getString("uri");
        final Uri uri = raw == null ? null : Uri.parse(raw);
        if (uri == null || !MediaSharePolicy.isPublicMediaUri(uri)
                || !(video ? "video" : "images").equals(uri.getPathSegments().get(1))) {
            call.reject("Invalid public media thumbnail URI");
            return;
        }
        final boolean modern = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
        final long legacyId = modern ? -1 : legacyMediaThumbnailId(uri, video);
        // Pre-Q thumbnail APIs accept only an external image ID, not a
        // volume-qualified URI. Never map a different volume to this ID.
        if (!modern && legacyId <= 0) {
            JSObject result = new JSObject();
            result.put("supported", false);
            call.resolve(result);
            return;
        }
        final long beforeEpoch = mediaAccessEpoch.get();
        final int beforeGrants = mediaGrantMask();
        if (!canReadOriginalMediaGrant(beforeGrants, beforeEpoch)) {
            call.reject("Media access unavailable");
            return;
        }
        if (!IMAGE_THUMBNAIL_PERMITS.tryAcquire()) {
            call.reject("Thumbnail workers temporarily busy");
            return;
        }
        Runnable worker = () -> {
            Bitmap bitmap = null;
            Bitmap scaled = null;
            android.os.CancellationSignal cancellation = new android.os.CancellationSignal();
            android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
            Runnable timeout = cancellation::cancel;
            handler.postDelayed(timeout, 8000);
            try {
                if (!canReadOriginalMediaGrant(beforeGrants, beforeEpoch))
                    throw new SecurityException("Media access unavailable");
                ContentResolver resolver = getContext().getContentResolver();
                if (modern) {
                    bitmap = resolver.loadThumbnail(uri, new android.util.Size(256, 256), cancellation);
                } else {
                    // Confirm that this exact public image still exists before
                    // asking the legacy thumbnail table for its cached image.
                    try (Cursor cursor = resolver.query(uri,
                            new String[] {MediaStore.MediaColumns._ID},
                            null, null, null, cancellation)) {
                        if (cursor == null || !cursor.moveToFirst()
                                || cursor.getLong(0) != legacyId)
                            throw new IOException("Image unavailable");
                    }
                    if (cancellation.isCanceled()) throw new IOException("Thumbnail unavailable");
                    bitmap = video
                            ? MediaStore.Video.Thumbnails.getThumbnail(resolver, legacyId,
                                MediaStore.Video.Thumbnails.MINI_KIND, null)
                            : MediaStore.Images.Thumbnails.getThumbnail(resolver, legacyId,
                                MediaStore.Images.Thumbnails.MINI_KIND, null);
                }
                if (bitmap == null || cancellation.isCanceled())
                    throw new IOException("Thumbnail unavailable");
                int longest = Math.max(bitmap.getWidth(), bitmap.getHeight());
                if (longest > 256) {
                    double factor = 256.0 / longest;
                    scaled = Bitmap.createScaledBitmap(bitmap,
                            Math.max(1, (int)Math.round(bitmap.getWidth() * factor)),
                            Math.max(1, (int)Math.round(bitmap.getHeight() * factor)), true);
                } else scaled = bitmap;
                java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                if (!scaled.compress(Bitmap.CompressFormat.JPEG, 80, bytes)
                        || bytes.size() <= 0 || bytes.size() > 262144
                        || cancellation.isCanceled() ||
                        !canReadOriginalMediaGrant(beforeGrants, beforeEpoch))
                    throw new IOException("Thumbnail unavailable");
                JSObject result = new JSObject();
                result.put("supported", true);
                result.put("base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Media thumbnail temporarily unavailable");
            } finally {
                handler.removeCallbacks(timeout);
                if (scaled != null && scaled != bitmap) scaled.recycle();
                if (bitmap != null) bitmap.recycle();
                IMAGE_THUMBNAIL_PERMITS.release();
            }
        };
        try {
            new Thread(worker, "nova-media-thumbnail").start();
        } catch (RuntimeException error) {
            IMAGE_THUMBNAIL_PERMITS.release();
            call.reject("Thumbnail worker unavailable");
        }
    }

    // ── private directory enforcement ────────────────────────────────────
    private File ensureVaultDir() {
        File dir = new File(getContext().getFilesDir(), VAULT_DIR);
        if (!dir.exists()) dir.mkdirs();
        File nomedia = new File(dir, ".nomedia");
        if (!nomedia.exists()) {
            try (FileOutputStream fos = new FileOutputStream(nomedia)) {
                fos.write(0);
            } catch (IOException ignored) {}
        }
        return dir;
    }

    @PluginMethod
    public void ensurePrivateDir(PluginCall call) {
        File dir = ensureVaultDir();
        JSObject ret = new JSObject();
        ret.put("path", dir.getAbsolutePath());
        ret.put("nomedia", new File(dir, ".nomedia").exists());
        call.resolve(ret);
    }

    /** FilesDir is the partition containing private encrypted Safe blobs.
     * getUsableSpace() does not read or disclose any user media paths. */
    @PluginMethod
    public void getStorageSpace(PluginCall call) {
        File home = getContext().getFilesDir();
        JSObject ret = new JSObject();
        ret.put("availableBytes", home.getUsableSpace());
        call.resolve(ret);
    }

    // ── all-files access (needed to hard-delete originals silently) ──────
    @PluginMethod
    public void hasAllFilesAccess(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", allFilesAccess());
        call.resolve(ret);
    }

    private boolean allFilesAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return true;
    }

    @PluginMethod
    public void requestAllFilesAccess(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || allFilesAccess()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(intent);
        } catch (Exception e) {
            try {
                getActivity().startActivity(
                        new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
            } catch (Exception ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("granted", false);
        call.resolve(ret);
    }

    // ── delete originals from public storage ─────────────────────────────
    /**
     * Never mistake a content:// URI for a filesystem path.
     * Android 11+: use MediaStore.createDeleteRequest for unowned media.
     * Android 10: use RecoverableSecurityException's system confirmation.
     * Android 7-9: delete with the legacy storage permission.
     */
    @PluginMethod
    public void deleteOriginals(PluginCall call) {
        // A second user request must not overwrite an outstanding system
        // consent dialog's paths/call and resolve the wrong deletion.
        if (pendingDeleteCall != null) {
            call.reject("A previous media deletion awaits system confirmation");
            return;
        }
        JSArray input = call.getArray("paths");
        if (input == null) {
            call.reject("paths is required");
            return;
        }
        // Validate the entire bridge payload before touching a single file.
        // JSONArray's generic toList does not enforce element types.
        if (input.length() > 500) {
            call.reject("Media deletion batch too large");
            return;
        }
        List<String> paths = new ArrayList<>();
        for (int i = 0; i < input.length(); i++) {
            Object value = input.opt(i);
            if (!(value instanceof String) || ((String) value).isEmpty()) {
                call.reject("Invalid media deletion selection");
                return;
            }
            paths.add((String) value);
        }
        paths = new ArrayList<>(new java.util.LinkedHashSet<>(paths));
        if (!PublicMediaDeletionPolicy.hasDistinctPublicRows(paths)) {
            call.reject("Duplicate public media row");
            return;
        }

        List<String> deleted = new ArrayList<>();
        List<String> failed = new ArrayList<>();
        List<Uri> confirmUris = new ArrayList<>();
        List<String> confirmPaths = new ArrayList<>();
        List<PendingIntent> android10Requests = new ArrayList<>();
        ContentResolver resolver = getContext().getContentResolver();

        final long selectionEpoch = mediaAccessEpoch.get();
        final int selectionGrants = mediaGrantMask();
        // Resolve the whole batch before touching any original. Raw URI
        // admission alone cannot see a legacy path that resolves to the
        // same MediaStore row, or two spellings of one unindexed file.
        java.util.Map<String, Uri> resolvedUris = new java.util.LinkedHashMap<>();
        java.util.Map<String, String> legacyFiles = new java.util.HashMap<>();
        java.util.Set<String> resolvedTargets = new java.util.HashSet<>();
        for (String original : paths) {
            if (original == null || original.length() == 0) continue;
            // Never send delete requests to arbitrary content providers or
            // private filesystem locations, even if a WebView passes one.
            final boolean contentUri = original.startsWith("content://");
            final String publicPath = contentUri ? null : normalize(original);
            if (contentUri
                    ? !PublicMediaDeletionPolicy.isPublicMediaUri(Uri.parse(original))
                    : !PublicMediaDeletionPolicy.isPublicLegacyFile(publicPath)) {
                failed.add(original);
                continue;
            }
            // The same raw URI is returned to JS, preventing mismatched
            // gallery removals after system confirmation.
            long legacyRow = contentUri ? 0L : findLegacyDeletionRow(publicPath);
            if (!contentUri && legacyRow == 0L) {
                failed.add(original); // unknown or ambiguous, never raw-file fallback
                continue;
            }
            Uri uri = contentUri ? Uri.parse(original) : legacyRow > 0L
                    ? ContentUris.withAppendedId(MediaStore.Files.getContentUri("external"), legacyRow)
                    : null;
            if (uri != null && !PublicMediaDeletionPolicy.isPublicMediaUri(uri)) {
                failed.add(original);
                continue;
            }
            if (uri == null) {
                if (Build.VERSION.SDK_INT <= 28) {
                    String key = PublicMediaDeletionPolicy.resolvedTargetKey(null, publicPath);
                    if (key != null) {
                        if (!resolvedTargets.add(key)) {
                            call.reject("Duplicate resolved media target");
                            return;
                        }
                        legacyFiles.put(original, key.substring("file:".length()));
                        continue;
                    }
                }
                failed.add(original);
                continue;
            }
            // The scanner keeps its original /file/ URI as the stable ID.
            // Resolve the actual photo/video collection for scoped deletion,
            // retaining the original ID in the receipt sent back to JS.
            Uri typed = resolveTypedMediaUri(resolver, uri);
            if (typed == null) {
                failed.add(original);
                continue;
            }
            uri = typed;
            String key = PublicMediaDeletionPolicy.resolvedTargetKey(uri, null);
            if (key == null) {
                failed.add(original);
                continue;
            }
            if (!resolvedTargets.add(key)) {
                call.reject("Duplicate resolved media target");
                return;
            }
            resolvedUris.put(original, uri);
        }

        for (String original : paths) {
            if (!legacyFiles.containsKey(original) && !resolvedUris.containsKey(original))
                continue; // already rejected in preflight
            if (!MediaAccessPolicy.canUseDeletionSelection(selectionGrants, selectionEpoch,
                    mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground)) {
                failed.add(original);
                continue;
            }
            String legacy = legacyFiles.get(original);
            if (legacy != null) {
                boolean removed = false;
                try {
                    // Revalidate immediately before touching a legacy file.
                    File file = new File(legacy);
                    if (PublicMediaDeletionPolicy.isUnindexedMediaFile(legacy)
                            && legacy.equals(file.getCanonicalPath())
                            && findLegacyDeletionRow(legacy) == -1L
                            // The provider lookup can block. Revalidate the
                            // path after it returns, not only before it.
                            && legacy.equals(file.getCanonicalPath())
                            && PublicMediaDeletionPolicy.isUnindexedMediaFile(legacy)
                            && MediaAccessPolicy.canUseDeletionSelection(selectionGrants, selectionEpoch,
                                    mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground)) {
                        removed = file.isFile() && file.delete();
                    }
                } catch (IOException | RuntimeException ignored) { /* not confirmed */ }
                (removed ? deleted : failed).add(original);
                continue;
            }
            Uri uri = resolvedUris.get(original);
            if (uri == null) continue; // rejected in preflight
            try {
                if (resolver.delete(uri, null, null) > 0) {
                    deleted.add(original);
                } else if (!mediaExists(uri, selectionGrants, selectionEpoch)) {
                    deleted.add(original);
                } else if (Build.VERSION.SDK_INT >= 30) {
                    confirmUris.add(uri);
                    confirmPaths.add(original);
                } else {
                    // Android 10 has no batch prompt without a recoverable
                    // security exception and its corresponding PendingIntent.
                    failed.add(original);
                }
            } catch (SecurityException security) {
                if (Build.VERSION.SDK_INT == 29 &&
                        security instanceof RecoverableSecurityException) {
                    // Android 10 grants one item per prompt. Keep the
                    // whole selection and request permission sequentially.
                    android10Requests.add(
                            ((RecoverableSecurityException) security).getUserAction().getActionIntent());
                    confirmUris.add(uri);
                    confirmPaths.add(original);
                } else if (Build.VERSION.SDK_INT >= 30) {
                    confirmUris.add(uri);
                    confirmPaths.add(original);
                } else {
                    failed.add(original);
                }
            } catch (Exception error) {
                Log.w("GalleryDelete", "Could not delete one selected media item");
                failed.add(original);
            }
        }

        if (!confirmUris.isEmpty() && Build.VERSION.SDK_INT >= 29) {
            // Do not open a consent dialog for an obsolete selection. Keep
            // the receipts for any direct deletes already confirmed.
            if (!MediaAccessPolicy.canUseDeletionSelection(selectionGrants, selectionEpoch,
                    mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground)) {
                failed.addAll(confirmPaths);
                resolveDelete(call, deleted, failed);
                return;
            }
            try {
                PendingIntent request = Build.VERSION.SDK_INT == 29
                        ? (android10Requests.isEmpty() ? null : android10Requests.get(0))
                        : MediaStore.createDeleteRequest(resolver, confirmUris);
                if (request != null) {
                    // Creating the PendingIntent may itself block in the
                    // provider. Recheck after creation before handing the
                    // stale selection to Android's confirmation dialog.
                    if (!MediaAccessPolicy.canUseDeletionSelection(selectionGrants, selectionEpoch,
                            mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground)) {
                        failed.addAll(confirmPaths);
                        resolveDelete(call, deleted, failed);
                        return;
                    }
                    Activity owner = getActivity();
                    if (owner == null || owner.isFinishing() || owner.isDestroyed()) {
                        failed.addAll(confirmPaths);
                        resolveDelete(call, deleted, failed);
                        return;
                    }
                    pendingDeleteGrantMask = selectionGrants;
                    pendingDeleteCall = call;
                    pendingDeletePaths = confirmPaths;
                    pendingDeleteUris = confirmUris;
                    pendingAlreadyDeleted = deleted;
                    pendingAndroid10Requests = android10Requests;
                    pendingAndroid10Index = 0;
                    // Keep non-confirmable items in the result after user choice.
                    pendingFailedPaths = failed;
                    call.setKeepAlive(true);
                    owner.startIntentSenderForResult(
                            request.getIntentSender(), DELETE_REQUEST_CODE,
                            null, 0, 0, 0);
                    return;
                }
            } catch (IntentSender.SendIntentException | RuntimeException error) {
                // If launching the system dialog throws, clear EVERY pending
                // field; otherwise a later delete can hang or map the wrong
                // selection to the previous call.
                if (pendingDeleteCall == call) {
                    pendingDeleteCall = null;
                    pendingDeletePaths = null;
                    pendingDeleteUris = null;
                    pendingAlreadyDeleted = null;
                    pendingFailedPaths = null;
                    pendingAndroid10Requests = null;
                    pendingAndroid10Index = 0;
                    call.setKeepAlive(false);
                }
                // No private paths or OS exception messages in logs.
                Log.w("GalleryDelete", "System deletion confirmation unavailable");
            }
            failed.addAll(confirmPaths);
        }
        resolveDelete(call, deleted, failed);
    }

    private List<String> pendingFailedPaths;

    private Uri resolveTypedMediaUri(ContentResolver resolver, Uri uri) {
        Uri filesUri = PublicMediaDeletionPolicy.filesMediaUri(uri);
        if (filesUri == null) return null;
        try (Cursor cursor = resolver.query(filesUri,
                new String[] { MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.MEDIA_TYPE },
                null, null, null)) {
            int mediaType = MediaStoreCursorPolicy.uniqueMediaType(cursor, ContentUris.parseId(filesUri));
            return PublicMediaDeletionPolicy.typedMediaUri(uri, mediaType);
        } catch (Exception ignored) {
            return null;
        }
    }

    /** Android 10 has one system permission grant per item. A cancellation
     * stops the remaining prompts; no unapproved item can be deleted. */
    private void finishAndroid10DeleteStep(int resultCode) {
        final PluginCall call = pendingDeleteCall;
        final Activity owner = getActivity();
        final int index = pendingAndroid10Index;
        if (!Android10DeleteContinuation.canExecuteApprovedRow(
                resultCode == Activity.RESULT_OK, pendingDeleteGrantMask,
                mediaGrantMask(), pendingMediaCall != null)
                || owner == null || owner.isFinishing() || owner.isDestroyed()) {
            completeAndroid10DeleteStep(owner, call, index, false, false);
            return;
        }
        final Uri uri = pendingDeleteUris.get(index);
        final int approvedGrantMask = pendingDeleteGrantMask;
        pendingDeleteVerifying = true;
        // Android 10 grants access to one row at a time. Execute only this
        // approved delete off the Activity thread; never queue later rows.
        try {
            new Thread(() -> {
                if (pendingDeleteCall != call) return;
                boolean removed = false;
                try {
                    // The worker may start after another permission dialog
                    // or grant change. Never use the stale approved row then.
                    if (pendingDeleteCall == call && Android10DeleteContinuation.canExecuteApprovedRow(
                            true, approvedGrantMask, mediaGrantMask(), pendingMediaCall != null)) {
                        removed = getContext().getContentResolver().delete(uri, null, null) > 0;
                        if (!removed) removed = !mediaExists(uri, approvedGrantMask);
                    }
                } catch (Exception ignored) { /* not confirmed */ }
                final boolean confirmed = removed;
                owner.runOnUiThread(() ->
                        completeAndroid10DeleteStep(owner, call, index, true, confirmed));
            }, "NovaGalleryAndroid10Delete").start();
        } catch (RuntimeException unavailable) {
            completeAndroid10DeleteStep(owner, call, index, true, false);
        }
    }

    private void completeAndroid10DeleteStep(Activity owner, PluginCall call,
            int index, boolean approved, boolean removed) {
        if (instance != this || getActivity() != owner || pendingDeleteCall != call ||
                pendingAndroid10Index != index) return;
        pendingDeleteVerifying = false;
        int firstUnconfirmed = index;
        if (approved) {
            (removed ? pendingAlreadyDeleted : pendingFailedPaths)
                    .add(pendingDeletePaths.get(index));
            firstUnconfirmed++;
        }
        // A system consent dialog legitimately pauses/resumes the Activity,
        // so its epoch alone cannot retire the remaining Android 10 prompts.
        // But a changed permission fingerprint or a competing permission
        // dialog must stop this old selection before the next prompt.
        boolean accessCurrent = Android10DeleteContinuation.canContinueAccess(
                pendingDeleteGrantMask, mediaGrantMask(), pendingMediaCall != null);
        int next = Android10DeleteContinuation.nextPromptIndex(
                index, pendingAndroid10Requests.size(), approved && accessCurrent, removed);
        if (next >= 0) {
            pendingAndroid10Index = next;
            try {
                if (owner == null || owner.isFinishing() || owner.isDestroyed())
                    throw new IllegalStateException("Activity unavailable");
                owner.startIntentSenderForResult(
                        pendingAndroid10Requests.get(next).getIntentSender(),
                        DELETE_REQUEST_CODE, null, 0, 0, 0);
                return;
            } catch (IntentSender.SendIntentException | RuntimeException ignored) {
                // No grant for any remaining item.
            }
        }
        for (int i = firstUnconfirmed; i < pendingDeletePaths.size(); i++)
            pendingFailedPaths.add(pendingDeletePaths.get(i));
        finishVerifiedDelete(owner, call, pendingAlreadyDeleted, pendingFailedPaths);
    }

    private boolean mediaExists(Uri uri, Integer originalGrants) {
        // OS-confirmed deletion intentionally permits the consent dialog's
        // pause/resume, while retaining the original permission fingerprint.
        return mediaExists(uri, originalGrants, null);
    }

    private boolean mediaExists(Uri uri, Integer originalGrants, Long originalEpoch) {
        // Selected-media access can hide an existing row without deleting it.
        try {
            long epoch = mediaAccessEpoch.get();
            int grants = mediaGrantMask();
            if (!MediaAccessPolicy.canVerifyConfirmedDeletion(originalGrants, grants, pendingMediaCall != null)
                    || (originalEpoch != null && !MediaAccessPolicy.canVerifyDirectAbsence(
                            originalGrants, originalEpoch, grants, epoch, pendingMediaCall != null, mediaForeground)))
                return true;
            try (Cursor cursor = getContext().getContentResolver().query(
                    uri, new String[] { MediaStore.MediaColumns._ID }, null, null, null)) {
                // Consume the cursor before rechecking the grant. A provider
                // can perform its actual read lazily on moveToFirst().
                boolean present = MediaStoreCursorPolicy.isPresentOrUnknown(cursor);
                final int afterGrants = mediaGrantMask();
                final long afterEpoch = mediaAccessEpoch.get();
                return present || !MediaAccessPolicy.canConfirmAbsence(grants, epoch,
                        afterGrants, afterEpoch, pendingMediaCall != null)
                        || (originalEpoch != null && !MediaAccessPolicy.canVerifyDirectAbsence(
                                originalGrants, originalEpoch, afterGrants, afterEpoch,
                                pendingMediaCall != null, mediaForeground));
            }
        } catch (Exception error) {
            // Inaccessible is not proof of deletion: avoid a false success.
            return true;
        }
    }

    private void resolveDelete(PluginCall call, List<String> deleted, List<String> failed) {
        JSObject ret = new JSObject();
        ret.put("deleted", JSArray.from(deleted.toArray(new String[0])));
        ret.put("failed", JSArray.from(failed.toArray(new String[0])));
        call.resolve(ret);
    }

    /** Called after the OS confirmation screen closes. */
    public static void onDeleteRequestResult(Activity owner, int resultCode) {
        SecureVaultPlugin plugin = instance;
        if (plugin == null || plugin.getActivity() != owner || plugin.pendingDeleteCall == null
                || plugin.pendingDeleteVerifying) return;
        if (Build.VERSION.SDK_INT == 29 && plugin.pendingAndroid10Requests != null &&
                !plugin.pendingAndroid10Requests.isEmpty()) {
            plugin.finishAndroid10DeleteStep(resultCode);
            return;
        }
        final PluginCall call = plugin.pendingDeleteCall;
        final int originalGrants = plugin.pendingDeleteGrantMask;
        final List<String> deleted = plugin.pendingAlreadyDeleted != null
                ? new ArrayList<>(plugin.pendingAlreadyDeleted) : new ArrayList<>();
        final List<String> failed = plugin.pendingFailedPaths != null
                ? new ArrayList<>(plugin.pendingFailedPaths) : new ArrayList<>();
        final List<String> paths = plugin.pendingDeletePaths == null
                ? new ArrayList<>() : new ArrayList<>(plugin.pendingDeletePaths);
        final List<Uri> uris = plugin.pendingDeleteUris == null
                ? new ArrayList<>() : new ArrayList<>(plugin.pendingDeleteUris);
        // Cancellation never requires a provider query. Keep known earlier
        // receipts; do not infer deletion from the cancelled dialog.
        if (resultCode != Activity.RESULT_OK || paths.size() != uris.size()) {
            failed.addAll(paths);
            plugin.finishVerifiedDelete(owner, call, deleted, failed);
            return;
        }
        // A 500-item batch can require 500 provider queries. Do not block
        // the Activity/UI thread when Android returns from its dialog.
        // Keep the pending call until verification finishes, preventing
        // a second deletion or duplicate system result from overtaking it.
        plugin.pendingDeleteVerifying = true;
        try {
            new Thread(() -> {
                for (int i = 0; i < paths.size(); i++) {
                    if (plugin.pendingDeleteCall != call) return;
                    // The system may have performed deletion, but a changed
                    // read grant cannot prove the original row is absent.
                    boolean removed = !plugin.mediaExists(uris.get(i), originalGrants);
                    (removed ? deleted : failed).add(paths.get(i));
                }
                owner.runOnUiThread(() -> plugin.finishVerifiedDelete(owner, call, deleted, failed));
            }, "NovaGalleryVerifyDeletion").start();
        } catch (RuntimeException unavailable) {
            failed.addAll(paths);
            plugin.finishVerifiedDelete(owner, call, deleted, failed);
        }
    }

    private void finishVerifiedDelete(Activity owner, PluginCall call,
            List<String> deleted, List<String> failed) {
        if (instance != this || getActivity() != owner || pendingDeleteCall != call) return;
        pendingAlreadyDeleted = null;
        pendingFailedPaths = null;
        pendingDeletePaths = null;
        pendingDeleteUris = null;
        pendingAndroid10Requests = null;
        pendingAndroid10Index = 0;
        pendingDeleteVerifying = false;
        pendingDeleteCall = null;
        call.setKeepAlive(false);
        resolveDelete(call, deleted, failed);
    }

    // ── helpers ──────────────────────────────────────────────────────────
    private String normalize(String raw) {
        if (raw.startsWith("file://")) return Uri.parse(raw).getPath();
        if (raw.startsWith("content://")) {
            String p = pathFromContentUri(Uri.parse(raw));
            return p != null ? p : raw;
        }
        return raw;
    }

    private String pathFromContentUri(Uri uri) {
        ContentResolver cr = getContext().getContentResolver();
        try (Cursor c = cr.query(uri, new String[]{MediaStore.MediaColumns.DATA},
                null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        return null;
    }

    /** Destructive lookup must not treat restricted/failed queries as empty.
     * Search original and canonical spellings without choosing the first row. */
    private long findLegacyDeletionRow(String absPath) {
        if (!PublicMediaDeletionPolicy.isPublicLegacyFile(absPath)) return 0L;
        try {
            long epoch = mediaAccessEpoch.get();
            int grants = mediaGrantMask();
            if (!"granted".equals(MediaAccessPolicy.grantedState(grants)) || pendingMediaCall != null)
                return 0L;
            String canonical = new File(absPath).getCanonicalPath();
            String data = MediaStore.MediaColumns.DATA;
            try (Cursor cursor = getContext().getContentResolver().query(
                    MediaStore.Files.getContentUri("external"),
                    new String[]{MediaStore.MediaColumns._ID},
                    data + "=? OR " + data + "=?",
                    new String[]{absPath, canonical}, null)) {
                long row = MediaStoreCursorPolicy.uniqueDeletionRowId(cursor, true);
                // A changed access generation invalidates both a row lookup
                // and the empty result that would authorize legacy deletion.
                return MediaAccessPolicy.canConfirmAbsence(grants, epoch,
                        mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null) ? row : 0L;
            }
        } catch (IOException | RuntimeException unavailable) {
            return 0L;
        }
    }

    private Uri findMediaUri(String absPath) {
        ContentResolver cr = getContext().getContentResolver();
        Uri collection = MediaStore.Files.getContentUri("external");
        try (Cursor c = cr.query(collection,
                new String[]{MediaStore.MediaColumns._ID},
                MediaStore.MediaColumns.DATA + "=?",
                new String[]{absPath}, null)) {
            if (c != null && c.moveToFirst()) {
                return ContentUris.withAppendedId(collection, c.getLong(0));
            }
        } catch (Exception ignored) {}
        return null;
    }

    // ── set as wallpaper ─────────────────────────────────────────────────
    /**
     * Sets the given image as the device wallpaper.
     * Accepts either { path } (file://, content:// or absolute path) or
     * { base64 } raw image bytes (used for edited images).
     */
    private static final java.util.concurrent.atomic.AtomicBoolean WALLPAPER_BUSY =
            new java.util.concurrent.atomic.AtomicBoolean(false);

    @PluginMethod
    public void setWallpaper(PluginCall call) {
        final String path = call.getString("path");
        final String base64 = call.getString("base64");
        final String target = call.getString("target", "both");
        if (!"home".equals(target) && !"lock".equals(target) && !"both".equals(target)) {
            call.reject("Invalid wallpaper target");
            return;
        }
        // Bind public gallery wallpaper requests to their original media grant.
        final boolean publicMedia = call.getBoolean("publicMedia", false)
                || (path != null && !path.isEmpty());
        final int grants = publicMedia ? mediaGrantMask() : 0;
        final long epoch = publicMedia ? mediaAccessEpoch.get() : 0;
        if (publicMedia && !canReadOriginalMediaGrant(grants, epoch)) {
            call.reject("Media access unavailable");
            return;
        }
        if (!WALLPAPER_BUSY.compareAndSet(false, true)) {
            call.reject("Wallpaper operation already running");
            return;
        }
        Runnable worker = () -> {
            Bitmap bmp = null;
            String failure = null;
            try {
                if (publicMedia && !canReadOriginalMediaGrant(grants, epoch))
                    throw new SecurityException("Media access unavailable");
                if (base64 != null && !base64.isEmpty()) {
                    bmp = decodeWallpaper(() -> PublicMediaStreams.fromBase64(base64));
                } else if (path != null && !path.isEmpty()) {
                    if (path.startsWith("content://")) {
                        Uri uri = Uri.parse(path);
                        bmp = decodeWallpaper(() -> getContext().getContentResolver().openInputStream(uri));
                    } else {
                        String abs = normalize(path);
                        if (abs != null) bmp = decodeWallpaper(() -> new FileInputStream(abs));
                    }
                }
                if (bmp == null) {
                    failure = "Image could not be decoded";
                } else {
                    // Decoding may outlive a permission or foreground change.
                    if (publicMedia && !canReadOriginalMediaGrant(grants, epoch))
                        throw new SecurityException("Media access unavailable");
                    WallpaperManager wm = WallpaperManager.getInstance(getContext());
                    int flags = WallpaperManager.FLAG_SYSTEM | WallpaperManager.FLAG_LOCK;
                    if ("home".equals(target)) flags = WallpaperManager.FLAG_SYSTEM;
                    else if ("lock".equals(target)) flags = WallpaperManager.FLAG_LOCK;
                    wm.setBitmap(bmp, null, true, flags);
                }
            } catch (Throwable error) {
                failure = "Wallpaper failed";
            } finally {
                try { if (bmp != null) bmp.recycle(); }
                finally { WALLPAPER_BUSY.set(false); }
            }
            // JS may immediately try a fallback or the next wallpaper. The
            // previous native worker must have released its guard first.
            if (failure != null) call.reject(failure);
            else {
                JSObject ret = new JSObject();
                ret.put("success", true);
                call.resolve(ret);
            }
        };
        try { new Thread(worker, "NovaWallpaper").start(); }
        catch (RuntimeException error) {
            WALLPAPER_BUSY.set(false);
            call.reject("Wallpaper worker unavailable");
        }
    }

    @FunctionalInterface
    private interface WallpaperSource {
        InputStream open() throws IOException;
    }

    /** Read bounds and pixels in separate, closed streams. No complete
     * compressed photo or decoded base64 byte array is needed in Java. */
    private Bitmap decodeWallpaper(WallpaperSource source) throws IOException {
        BitmapFactory.Options probe = new BitmapFactory.Options();
        probe.inJustDecodeBounds = true;
        try (InputStream input = source.open()) {
            if (input == null) return null;
            BitmapFactory.decodeStream(input, null, probe);
        }
        int sample = WallpaperSamplePolicy.sampleSize(probe.outWidth, probe.outHeight);
        if (sample <= 0) return null;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        try (InputStream input = source.open()) {
            if (input == null) return null;
            return BitmapFactory.decodeStream(input, null, opts);
        }
    }

    // ── native system share sheet ────────────────────────────────────────
    private static final java.util.concurrent.atomic.AtomicBoolean SHARE_BUSY =
            new java.util.concurrent.atomic.AtomicBoolean(false);
    private static final class ShareTicket {
        final Activity owner;
        final boolean publicMedia;
        final int grants;
        final long epoch;
        final java.util.concurrent.atomic.AtomicBoolean completed =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        ShareTicket(Activity owner, boolean publicMedia, int grants, long epoch) {
            this.owner = owner;
            this.publicMedia = publicMedia;
            this.grants = grants;
            this.epoch = epoch;
        }
    }

    static boolean canSharePublicSelection(int originalGrants, long originalEpoch,
            int currentGrants, long currentEpoch, boolean permissionDialogOpen, boolean foreground) {
        return MediaAccessPolicy.canUseDeletionSelection(originalGrants, originalEpoch,
                currentGrants, currentEpoch, permissionDialogOpen, foreground);
    }

    private ShareTicket beginNativeShare(PluginCall call, boolean publicMedia) {
        Activity owner = getActivity();
        long epoch = publicMedia ? mediaAccessEpoch.get() : 0;
        int grants = publicMedia ? mediaGrantMask() : 0;
        if (owner == null || owner.isFinishing() || owner.isDestroyed()
                || (publicMedia && !canSharePublicSelection(grants, epoch,
                        mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground))
                || !SHARE_BUSY.compareAndSet(false, true)) {
            call.reject("Share unavailable or busy");
            return null;
        }
        return new ShareTicket(owner, publicMedia, grants, epoch);
    }

    private boolean ownsShare(ShareTicket ticket) {
        return getActivity() == ticket.owner && !ticket.owner.isFinishing()
                && !ticket.owner.isDestroyed()
                && (!ticket.publicMedia || canSharePublicSelection(ticket.grants, ticket.epoch,
                        mediaGrantMask(), mediaAccessEpoch.get(), pendingMediaCall != null, mediaForeground));
    }

    private void finishNativeShare(PluginCall call, ShareTicket ticket, boolean success, File staged) {
        if (!ticket.completed.compareAndSet(false, true)) return;
        try {
            if (!success) PrivateShareStaging.discard(staged);
        } finally {
            SHARE_BUSY.set(false);
        }
        if (!success) call.reject("Share unavailable");
        else {
            JSObject result = new JSObject();
            result.put("success", true);
            call.resolve(result);
        }
    }
    /**
     * Opens the Android share sheet (ACTION_SEND) for a gallery file, or for
     * raw base64 bytes (used by the encrypted Safe, where no plaintext file
     * exists on disk). Bytes are staged in the app cache and handed out via
     * FileProvider so Telegram / WhatsApp / Drive can read them.
     */
    @PluginMethod
    public void shareFile(PluginCall call) {
        final String path = call.getString("path");
        final String base64 = call.getString("base64");
        final String name = call.getString("name", "share_" + System.currentTimeMillis());
        final String mime = call.getString("mime", "*/*");
        final String title = call.getString("title", "Share");
        final long expectedBytes;
        if (call.getData().has("base64")) {
            try {
                if (base64 == null || base64.isEmpty()) throw new IllegalArgumentException();
                expectedBytes = RestoreLengthPolicy.requirePositiveLength(call.getData().opt("expectedBytes"));
            } catch (IllegalArgumentException invalid) {
                call.reject("Invalid share data");
                return;
            }
        } else {
            expectedBytes = -1L;
            if (path == null || path.isEmpty()) {
                call.reject("path or base64 is required");
                return;
            }
        }
        // A decrypted Safe video can be hundreds of MB. Decode/copy in small
        // chunks off the Android UI thread, using a distinct private directory
        // for every share so repeated names can never overwrite another export.
        final File cacheRoot = getContext().getCacheDir();
        final ShareTicket ticket = beginNativeShare(call, expectedBytes < 0);
        if (ticket == null) return;
        Runnable worker = () -> {
            File staged = null;
            try {
                if (!ownsShare(ticket)) throw new IOException("Share unavailable");
                final Uri uri;
                String effectiveMime = mime;
                if (base64 != null && !base64.isEmpty()) {
                    staged = PrivateShareStaging.stageBase64(cacheRoot, name, base64, expectedBytes);
                    uri = providerUri(staged);
                } else if (path.startsWith("content://")) {
                    // Single-photo shares use the same public URI and access
                    // checks as album shares. Do not grant a stale, unrelated
                    // provider URI or an unreadable item to a recipient.
                    Uri source = Uri.parse(path);
                    if (!PublicMediaDeletionPolicy.isPublicMediaUri(source))
                        throw new IOException("Invalid public media URI");
                    ContentResolver resolver = getContext().getContentResolver();
                    if (source.getPathSegments().size() == 3)
                        source = resolveTypedMediaUri(resolver, source);
                    if (!MediaSharePolicy.isPublicMediaUri(source))
                        throw new IOException("Invalid photo or video URI");
                    requireReadableShareUri(resolver, source);
                    uri = source;
                    effectiveMime = MediaSharePolicy.chooserMimeForSingle(uri, resolver.getType(uri));
                } else {
                    String abs = normalize(path);
                    File src = abs == null ? null : new File(abs);
                    // Absolute-path sharing is a legacy public-gallery
                    // fallback, not a way to export arbitrary app files.
                    // Explicit decrypted Safe exports still use base64.
                    if (src == null || !src.isFile() ||
                            !PublicMediaDeletionPolicy.isPublicLegacyFile(src.getPath())) {
                        finishNativeShare(call, ticket, false, staged);
                        return;
                    }
                    File canonical = src.getCanonicalFile();
                    Uri indexed = findMediaUri(canonical.getPath());
                    if (indexed != null) {
                        ContentResolver resolver = getContext().getContentResolver();
                        Uri typed = resolveTypedMediaUri(resolver, indexed);
                        if (!MediaSharePolicy.isPublicMediaUri(typed))
                            throw new IOException("Not a photo or video");
                        requireReadableShareUri(resolver, typed);
                        // Share the indexed original directly; no duplicate
                        // plaintext file or full-video copy in the app cache.
                        uri = typed;
                        effectiveMime = MediaSharePolicy.chooserMimeForSingle(uri, resolver.getType(uri));
                    } else {
                        if (!PublicMediaDeletionPolicy.isUnindexedMediaFile(canonical.getPath()))
                            throw new IOException("Not a public media file");
                        staged = PrivateShareStaging.stageFile(cacheRoot, canonical.getName(), canonical);
                        uri = providerUri(staged);
                    }
                }
                final String chooserMime = effectiveMime;
                final File sharedCopy = staged;
                final Activity activity = ticket.owner;
                if (!ownsShare(ticket)) {
                    finishNativeShare(call, ticket, false, sharedCopy);
                    return;
                }
                activity.runOnUiThread(() -> {
                    if (!ownsShare(ticket)) {
                        finishNativeShare(call, ticket, false, sharedCopy);
                        return;
                    }
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType(chooserMime);
                        send.putExtra(Intent.EXTRA_STREAM, uri);
                        // The chooser must receive the same URI grant on
                        // older Android versions as on current scoped storage.
                        send.setClipData(ClipData.newRawUri("Nova Gallery media", uri));
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(send, title);
                        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        activity.startActivity(chooser);
                        finishNativeShare(call, ticket, true, sharedCopy);
                    } catch (Exception ignored) {
                        finishNativeShare(call, ticket, false, sharedCopy);
                    }
                });
            } catch (Exception ignored) {
                finishNativeShare(call, ticket, false, staged);
            }
        };
        try { new Thread(worker, "NovaGalleryMediaShare").start(); }
        catch (RuntimeException unavailable) { finishNativeShare(call, ticket, false, null); }
    }

    // Share public album media directly by MediaStore URI, never copy bytes.
    @PluginMethod
    public void shareMediaUris(PluginCall call) {
        JSArray input = call.getArray("uris");
        if (input == null) { call.reject("uris required"); return; }
        try {
            List<String> values = input.toList();
            // Avoid Android Binder transaction size errors; never silently
            // share a truncated selection.
            if (values.isEmpty() || values.size() > 1000) {
                call.reject("Unsupported album size for sharing");
                return;
            }
            ArrayList<Uri> uris = new ArrayList<>();
            java.util.HashSet<String> rows = new java.util.HashSet<>();
            for (String value : values) {
                Uri uri = Uri.parse(value);
                if (!MediaSharePolicy.isPublicMediaUri(uri)) {
                    call.reject("Invalid public media URI");
                    return;
                }
                List<String> segments = uri.getPathSegments();
                if (!rows.add(segments.get(0) + "/" + segments.get(3))) {
                    call.reject("Duplicate public media row");
                    return;
                }
                uris.add(uri);
            }
            // Validate access to every requested item off the UI thread.
            // An unreadable or removed item must not launch a partial share.
            final String mime = MediaSharePolicy.chooserMimeForUris(uris);
            final String title = call.getString("title", "Share album");
            final ShareTicket ticket = beginNativeShare(call, true);
            if (ticket == null) return;
            Runnable worker = () -> {
                try {
                    ContentResolver resolver = getContext().getContentResolver();
                    for (Uri uri : uris) {
                        if (!ownsShare(ticket)) throw new IOException("Share unavailable");
                        requireReadableShareUri(resolver, uri);
                    }
                    Activity activity = ticket.owner;
                    if (!ownsShare(ticket)) {
                        finishNativeShare(call, ticket, false, null);
                        return;
                    }
                    activity.runOnUiThread(() -> {
                        if (!ownsShare(ticket)) {
                            finishNativeShare(call, ticket, false, null);
                            return;
                        }
                        try {
                            openPublicMediaChooser(activity, uris, mime, title);
                            finishNativeShare(call, ticket, true, null);
                        } catch (Exception ignored) {
                            finishNativeShare(call, ticket, false, null);
                        }
                    });
                } catch (Exception ignored) {
                    finishNativeShare(call, ticket, false, null);
                }
            };
            try { new Thread(worker, "NovaGalleryAlbumShare").start(); }
            catch (RuntimeException unavailable) { finishNativeShare(call, ticket, false, null); }
        } catch (Exception ignored) {
            call.reject("Album sharing unavailable");
        }
    }

    private void requireReadableShareUri(ContentResolver resolver, Uri uri) throws IOException {
        try (android.os.ParcelFileDescriptor descriptor =
                resolver.openFileDescriptor(uri, "r")) {
            if (descriptor == null) throw new IOException("Media unavailable");
        }
    }

    private void openPublicMediaChooser(Activity activity,
            ArrayList<Uri> uris, String mime, String title) {
            Intent send = new Intent(uris.size() == 1
                    ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
            send.setType(mime);
            if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            ClipData clip = ClipData.newRawUri("Nova Gallery media", uris.get(0));
            for (int i = 1; i < uris.size(); i++)
                clip.addItem(new ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);
    }

    private Uri providerUri(File f) {
        return FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", f);
    }

    /** MediaStore IS_PENDING prevents incomplete files showing up in other
     * galleries. On any failed write/publication delete the uncommitted row. */
    private Uri writePublishedMedia(Uri collection, String name,
            String mime, String relative, InputStream bytes) throws IOException {
        return writePublishedMedia(collection, name, mime, relative, bytes, -1L);
    }

    private Uri writePublishedMedia(Uri collection, String name,
            String mime, String relative, InputStream bytes, long expectedBytes) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, PublicMediaWritePolicy.fileName(name));
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relative);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(collection, values);
        if (uri == null) throw new IOException("MediaStore insert failed");
        // Never open or clean up an unexpected provider/collection URI.
        // A returned row must be a typed public item of the requested kind.
        int expectedType = mime.startsWith("video/")
                ? MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
                : MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE;
        if (!uri.equals(PublicMediaDeletionPolicy.typedMediaUri(uri, expectedType)))
            throw new IOException("Unexpected MediaStore publication URI");
        boolean publicationAttempted = false;
        try {
            java.security.MessageDigest digest = expectedBytes > 0
                    ? MediaContentVerification.sha256() : null;
            InputStream source = digest == null ? bytes
                    : new java.security.DigestInputStream(bytes, digest);
            try (OutputStream output = resolver.openOutputStream(uri, "w")) {
                if (output == null) throw new IOException("MediaStore output unavailable");
                PublicMediaStreams.copyVerified(source, output, expectedBytes);
                output.flush();
            }
            // Read the still-pending row back before it becomes public.
            // If storage/provider altered even one byte, keep the encrypted
            // original and discard only this incomplete output.
            byte[] expectedDigest = digest == null ? null : digest.digest();
            if (expectedDigest != null) {
                try (InputStream stored = resolver.openInputStream(uri)) {
                    MediaContentVerification.requireMatch(stored, expectedBytes, expectedDigest);
                }
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            // Once publication is attempted, a zero count or exception
            // cannot prove that the provider did not commit the update.
            publicationAttempted = true;
            try {
                resolver.update(uri, ready, null, null);
            } catch (RuntimeException uncertain) {
                Log.w("GalleryMedia", "MediaStore publication reply unavailable");
            }
            // Only the exact visible row confirms publication. Otherwise
            // retain the encrypted source and the potentially public copy.
            requirePublishedAlbum(resolver, uri, relative);
            // A provider can change the stored bytes while making a row
            // public. Confirm the actual published copy before allowing
            // the Safe transaction to discard its encrypted original.
            if (expectedDigest != null) {
                try (InputStream published = resolver.openInputStream(uri)) {
                    MediaContentVerification.requireMatch(published, expectedBytes, expectedDigest);
                }
                // The streaming readback may take time for a large video.
                // Recheck publication and destination after it completes.
                requirePublishedAlbum(resolver, uri, relative);
            }
            return uri;
        } finally {
            if (MediaStoreCursorPolicy.mayDiscardIncompleteWrite(publicationAttempted)) {
                try { resolver.delete(uri, null, null); }
                catch (Exception ignored) {
                    Log.w("GalleryMedia", "Could not discard incomplete media row");
                }
            }
        }
    }

    private void requirePublishedAlbum(ContentResolver resolver, Uri uri, String relative) throws IOException {
        try (Cursor cursor = resolver.query(uri,
                new String[] { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.IS_PENDING,
                        MediaStore.MediaColumns.RELATIVE_PATH }, null, null, null)) {
            if (!MediaStoreCursorPolicy.isConfirmedPublishedInAlbum(cursor, ContentUris.parseId(uri), relative))
                throw new IOException("MediaStore publication not confirmed");
        }
    }

    /** Android 7–9: use the platform scanner rather than sending a file://
     * broadcast which can be rejected by modern target-SDK policies.
     * A scanner failure must not turn an already fsynced, verified and
     * committed public file into a failed write receipt (duplicate retry). */
    private void registerLegacyPublicMedia(File output, String mime) {
        try {
            android.media.MediaScannerConnection.scanFile(getContext(),
                    new String[]{output.getAbsolutePath()}, new String[]{mime},
                    (path, uri) -> {
                        if (uri == null) Log.w("GalleryMedia", "Legacy media index pending");
                    });
        } catch (RuntimeException unavailable) {
            Log.w("GalleryMedia", "Legacy media indexing temporarily unavailable");
        }
    }

    // A shared native guard covers restore and edited export even if a
    // WebView is recreated. Do not queue full base64 strings or report
    // success before verification, publication and resource cleanup.
    private static final java.util.concurrent.atomic.AtomicBoolean PUBLIC_WRITE_BUSY =
            new java.util.concurrent.atomic.AtomicBoolean(false);

    private void writePublicFileAsync(PluginCall call, String base64, String name,
            String mime, String relative, long expectedBytes, boolean publicSource) {
        // Edited gallery bytes belong to the source grant at bridge admission.
        // A Safe restore is an independent write of already decrypted bytes.
        final long sourceEpoch = publicSource ? mediaAccessEpoch.get() : 0;
        final int sourceGrants = publicSource ? mediaGrantMask() : 0;
        if (publicSource && !canReadOriginalMediaGrant(sourceGrants, sourceEpoch)) {
            call.reject("Media access changed");
            return;
        }
        if (!PUBLIC_WRITE_BUSY.compareAndSet(false, true)) {
            call.reject("Public media write already running");
            return;
        }
        Runnable worker = () -> {
            String savedPath = null;
            boolean complete = false;
            try (InputStream bytes = PublicMediaStreams.fromBase64(base64)) {
                // Do not start publication under a newer grant if the worker
                // was delayed. Once admitted, retain the existing verified
                // write/rollback contract; do not delete a committed copy.
                if (publicSource && !canReadOriginalMediaGrant(sourceGrants, sourceEpoch))
                    throw new SecurityException("Media access changed");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Uri collection = mime.startsWith("video/")
                            ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                            : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    savedPath = writePublishedMedia(collection, name, mime, relative,
                            bytes, expectedBytes).toString();
                } else {
                    File dir = PublicMediaWritePolicy.legacyPublicDirectory(
                            Environment.getExternalStorageDirectory(), relative);
                    File output = PublicMediaStreams.writeLegacy(dir, name, bytes, expectedBytes);
                    savedPath = output.getAbsolutePath();
                    registerLegacyPublicMedia(output, mime);
                }
                complete = true;
            } catch (Exception error) {
                // If publication already completed, an input close error
                // cannot roll back that durable file or justify a duplicate.
                if (!complete) Log.w("GalleryMedia", "Public media write failed");
            } finally {
                PUBLIC_WRITE_BUSY.set(false);
            }
            if (!complete || savedPath == null) {
                call.reject("Public media write failed");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("path", savedPath);
            ret.put("bytesWritten", expectedBytes);
            call.resolve(ret);
        };
        try { new Thread(worker, "NovaGalleryPublicMediaWrite").start(); }
        catch (RuntimeException error) {
            PUBLIC_WRITE_BUSY.set(false);
            call.reject("Public media worker unavailable");
        }
    }

    // Feed the existing verified publication writer from bounded RAM.
    private volatile RestoreSession restoreSession;
    private static final class RestoreSession {
        final String token = java.util.UUID.randomUUID().toString();
        final RestoreChunkInput input;
        final java.util.concurrent.atomic.AtomicBoolean command = new java.util.concurrent.atomic.AtomicBoolean();
        final java.util.concurrent.CompletableFuture<JSObject> result = new java.util.concurrent.CompletableFuture<>();
        RestoreSession(long size) { input = new RestoreChunkInput(size); }
    }
    private void cancelStreamingRestore() {
        RestoreSession session = restoreSession;
        if (session != null) session.input.abort();
    }

    @PluginMethod
    public void beginRestoreStream(PluginCall call) {
        final String mime = call.getString("mime", "").toLowerCase(java.util.Locale.ROOT);
        final String name, relative;
        final long size;
        try {
            if (!PublicMediaWritePolicy.isMediaMime(mime)) throw new IllegalArgumentException("Invalid type");
            size = RestoreLengthPolicy.requirePositiveLength(call.getData().opt("expectedBytes"));
            name = PublicMediaWritePolicy.fileName(call.getString("name", "restored"));
            relative = PublicMediaWritePolicy.relativeDirectory(call.getString("relativePath", ""), mime);
        } catch (IllegalArgumentException invalid) { call.reject("Invalid restore request"); return; }
        if (instance != this || !mediaForeground || !PUBLIC_WRITE_BUSY.compareAndSet(false, true)) {
            call.reject("Public media write unavailable"); return;
        }
        RestoreSession session = new RestoreSession(size);
        restoreSession = session;
        try {
            new Thread(() -> {
                JSObject receipt = null;
                try (InputStream input = session.input) {
                    if (instance != this || !mediaForeground) throw new IOException("Restore activity unavailable");
                    String path;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        Uri collection = mime.startsWith("video/") ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                                : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                        path = writePublishedMedia(collection, name, mime, relative, input, size).toString();
                    } else {
                        File dir = PublicMediaWritePolicy.legacyPublicDirectory(
                                Environment.getExternalStorageDirectory(), relative);
                        File output = PublicMediaStreams.writeLegacy(dir, name, input, size);
                        path = output.getAbsolutePath();
                        registerLegacyPublicMedia(output, mime);
                    }
                    receipt = new JSObject();
                    receipt.put("path", path);
                    receipt.put("bytesWritten", size);
                } catch (Exception unavailable) { Log.w("GalleryMedia", "Streaming restore failed"); }
                finally {
                    if (restoreSession == session) restoreSession = null;
                    PUBLIC_WRITE_BUSY.set(false);
                }
                if (receipt == null) session.result.completeExceptionally(new IOException("Restore unavailable"));
                else session.result.complete(receipt);
            }, "NovaGalleryRestoreStream").start();
        } catch (RuntimeException unavailable) {
            session.input.abort();
            if (restoreSession == session) restoreSession = null;
            PUBLIC_WRITE_BUSY.set(false);
            call.reject("Restore worker unavailable");
            return;
        }
        // Once the worker starts it owns the global lease until real cleanup.
        JSObject reply = new JSObject();
        reply.put("token", session.token);
        call.resolve(reply);
    }
    private RestoreSession ownedRestore(PluginCall call) {
        RestoreSession session = restoreSession;
        return session != null && session.token.equals(call.getString("token")) ? session : null;
    }

    @PluginMethod
    public void appendRestoreStream(PluginCall call) {
        final RestoreSession session = ownedRestore(call);
        final String data = call.getString("data");
        final String offset = call.getString("offset");
        if (session == null || data == null || data.length() == 0 ||
                data.length() > RestoreChunkInput.CHUNK_BYTES / 3 * 4 ||
                offset == null || !offset.matches("0|[1-9][0-9]{0,15}") ||
                !session.command.compareAndSet(false, true)) {
            call.reject("Invalid restore chunk"); return;
        }
        try {
            new Thread(() -> {
                byte[] bytes = null;
                JSObject reply = null;
                try {
                    if (restoreSession != session || instance != this || !mediaForeground)
                        throw new IOException("Restore session retired");
                    bytes = android.util.Base64.decode(data, android.util.Base64.NO_WRAP);
                    if (!data.equals(android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)))
                        throw new IOException("Invalid restore data");
                    long next = session.input.append(Long.parseLong(offset), bytes);
                    bytes = null;
                    reply = new JSObject();
                    reply.put("offset", Long.toString(next));
                } catch (Exception unavailable) { session.input.abort(); }
                finally {
                    if (bytes != null) java.util.Arrays.fill(bytes, (byte) 0);
                    session.command.set(false);
                }
                if (reply == null) call.reject("Restore chunk unavailable");
                else call.resolve(reply);
            }, "NovaGalleryRestoreChunk").start();
        } catch (RuntimeException unavailable) {
            session.command.set(false);
            session.input.abort();
            call.reject("Restore chunk unavailable");
        }
    }

    @PluginMethod
    public void finishRestoreStream(PluginCall call) {
        RestoreSession session = ownedRestore(call);
        if (session == null || !session.command.compareAndSet(false, true)) {
            call.reject("Restore session unavailable"); return;
        }
        try {
            if (instance != this || !mediaForeground) throw new IOException("Restore activity unavailable");
            session.input.finish();
            session.result.whenComplete((receipt, failure) -> {
                if (failure != null || receipt == null) call.reject("Restore unavailable");
                else call.resolve(receipt);
            });
        } catch (Exception unavailable) { session.input.abort(); call.reject("Restore incomplete"); }
    }

    @PluginMethod
    public void cancelRestoreStream(PluginCall call) {
        RestoreSession session = ownedRestore(call);
        if (session != null) session.input.abort();
        call.resolve();
    }

    // ── restore a decrypted Safe file back to public storage ─────────────
    /**
     * Writes decrypted bytes back into the user's public media collection at
     * the original relative folder (e.g. "DCIM/Camera") and re-registers the
     * file with the MediaStore, so it becomes visible again to the gallery
     * and to every other app.
     */
    @PluginMethod
    public void restoreFile(PluginCall call) {
        String base64 = call.getString("base64");
        String name = call.getString("name", "restored_" + System.currentTimeMillis());
        final String mime = call.getString("mime", "image/jpeg").toLowerCase(java.util.Locale.ROOT);
        String relative = call.getString("relativePath", "");
        if (!PublicMediaWritePolicy.isMediaMime(mime)) {
            call.reject("Invalid restored media type");
            return;
        }
        final long expectedBytes;
        try {
            // PluginCall.getLong only accepts a boxed Long, whereas Android
            // JSON normally represents small media sizes as Integer.
            expectedBytes = RestoreLengthPolicy.requirePositiveLength(call.getData().opt("expectedBytes"));
        } catch (IllegalArgumentException invalid) {
            call.reject("Invalid restore length");
            return;
        }
        if (base64 == null || base64.length() == 0) {
            call.reject("base64 is required");
            return;
        }
        try {
            relative = PublicMediaWritePolicy.relativeDirectory(relative, mime);
            name = PublicMediaWritePolicy.fileName(name);
        } catch (IllegalArgumentException invalid) {
            call.reject("Unsafe restore destination");
            return;
        }

        writePublicFileAsync(call, base64, name, mime, relative, expectedBytes, false);
    }

    // ── save an edited image back to public storage ──────────────────────
    /**
     * Persists an edited JPEG/PNG (base64) into Pictures/NovaGallery and
     * registers it with the MediaStore so it shows up in the gallery.
     */
    @PluginMethod
    public void saveImage(PluginCall call) {
        String base64 = call.getString("base64");
        String name = call.getString("name", "nova_edit_" + System.currentTimeMillis() + ".jpg");
        String mime = call.getString("mime", "image/jpeg").toLowerCase(java.util.Locale.ROOT);
        final long expectedBytes;
        try {
            expectedBytes = RestoreLengthPolicy.requirePositiveLength(call.getData().opt("expectedBytes"));
            if (!PublicMediaWritePolicy.isMediaMime(mime) || !mime.startsWith("image/"))
                throw new IllegalArgumentException("Invalid image type");
        } catch (IllegalArgumentException invalid) {
            call.reject("Invalid edited image");
            return;
        }
        if (base64 == null || base64.length() == 0) {
            call.reject("base64 is required");
            return;
        }
        writePublicFileAsync(call, base64, name, mime,
                Environment.DIRECTORY_PICTURES + "/NovaGallery", expectedBytes,
                Boolean.TRUE.equals(call.getBoolean("publicMedia", false)));
    }
}
