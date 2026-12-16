package app.lovable.privacygallery;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.test.ext.junit.rules.ActivityScenarioRule;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.rule.GrantPermissionRule;

import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.*;

/**
 * Full native Safe E2E on a disposable CI emulator: actual PIN UI, AES
 * encryption, private Filesystem storage, WebView restart, PIN re-entry,
 * decrypted preview, native restore to MediaStore and post-restore cleanup.
 * Does not inspect, delete or even name any personal media.
 */
@RunWith(AndroidJUnit4.class)
public final class AndroidSafeRoundTripTest {
    @Rule(order = 0)
    public GrantPermissionRule storagePermission = Build.VERSION.SDK_INT >= 33
            ? GrantPermissionRule.grant("android.permission.READ_MEDIA_IMAGES",
                    "android.permission.READ_MEDIA_VIDEO")
            : Build.VERSION.SDK_INT < 29
                ? GrantPermissionRule.grant("android.permission.READ_EXTERNAL_STORAGE",
                        "android.permission.WRITE_EXTERNAL_STORAGE")
                : GrantPermissionRule.grant("android.permission.READ_EXTERNAL_STORAGE");

    @Rule(order = 1)
    public ActivityScenarioRule<MainActivity> scenario =
            new ActivityScenarioRule<>(MainActivity.class);

    private static final String PNG_B64 =
            "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP84KbBwMDAxMDAwMDAAAARWgFi7u3UigAAAABJRU5ErkJggg==";
    // Valid private ancillary PNG chunk: preserve actual 2x2 pixels while
    // exercising the >=4 MiB native ciphertext path, including append/readback.
    private static final int ANCILLARY_BYTES = 4 * 1024 * 1024;
    private static final byte[] ANCILLARY_TYPE = {'n', 'p', 'A', 'd'};
    private static byte[] originalPng() {
        byte[] png = android.util.Base64.decode(PNG_B64, android.util.Base64.DEFAULT);
        int iend = png.length - 12;
        java.nio.ByteBuffer output = java.nio.ByteBuffer.allocate(png.length + ANCILLARY_BYTES + 12);
        output.put(png, 0, iend);
        output.putInt(ANCILLARY_BYTES);
        output.put(ANCILLARY_TYPE);
        java.util.zip.CRC32 crc = new java.util.zip.CRC32();
        crc.update(ANCILLARY_TYPE);
        for (int i = 0; i < ANCILLARY_BYTES; i++) {
            byte value = (byte) (i * 31);
            output.put(value);
            crc.update(value & 255);
        }
        output.putInt((int) crc.getValue());
        output.put(png, iend, 12);
        return output.array();
    }
    private Uri restored;
    private String ownName;

    private static WebView webView(View view) {
        if (view instanceof WebView) return (WebView) view;
        if (view instanceof ViewGroup) {
            ViewGroup parent = (ViewGroup) view;
            for (int i = 0; i < parent.getChildCount(); i++) {
                WebView web = webView(parent.getChildAt(i));
                if (web != null) return web;
            }
        }
        return null;
    }

    private boolean js(String expression) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> output = new AtomicReference<>("");
        scenario.getScenario().onActivity(activity -> {
            WebView web = webView(activity.getWindow().getDecorView());
            if (web == null) { done.countDown(); return; }
            web.evaluateJavascript("(function(){try{return !!(" + expression +
                    ");}catch(e){return false;}})()", value -> {
                output.set(value);
                done.countDown();
            });
        });
        return done.await(2500L, TimeUnit.MILLISECONDS) && "true".equals(output.get());
    }

    private void until(String stage, String expression) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 32_000L;
        while (SystemClock.elapsedRealtime() < deadline) {
            if (js(expression)) return;
            SystemClock.sleep(260L);
        }
        // Only anonymous booleans: no private filenames, PIN, AES blobs,
        // localStorage contents or native file paths in CI diagnostics.
        String diagnostic = "";
        if (stage.contains("encrypted metadata")) {
            diagnostic = " (folderSaved=" + js("(function(){var x=JSON.parse(localStorage.getItem('vault.store.v3')||'{}');return !!(x.folders&&x.folders.some(function(f){return f.name==='Nova-CI-Safe'&&f.files.length>0}));})()") +
                    ", nativeBlob=" + js("(function(){var x=JSON.parse(localStorage.getItem('vault.store.v3')||'{}');return !!(x.folders&&x.folders.some(function(f){return f.name==='Nova-CI-Safe'&&f.files.some(function(y){return !!y.blobPath})}));})()") +
                    ", fileTile=" + js("!!document.querySelector('[data-safe-private-file]')") + ")";
        } else if (stage.contains("AES decrypted")) {
            diagnostic = " (viewer=" + js("!!document.querySelector('[data-safe-restore]')") +
                    ", image=" + js("!!document.querySelector('[data-safe-decrypted-image]')") +
                    ", imageLoaded=" + js("(function(){var x=document.querySelector('[data-safe-decrypted-image]');return !!(x&&x.complete&&x.naturalWidth>0);})()") +
                    ", pinGate=" + js("!!document.querySelector('[data-safe-pin-gate]')") + ")";
        }
        fail("Safe full round-trip failed at " + stage + " on Android API "
                + Build.VERSION.SDK_INT + diagnostic);
    }

    private void enterPin() throws Exception {
        for (int digit = 1; digit <= 4; digit++) {
            String selector = "[data-safe-pin-key=\"" + digit + "\"]";
            assertTrue("Safe PIN digit unavailable", js(
                    "(function(){var b=document.querySelector('" + selector +
                    "');if(!b)return false;b.click();return true;})()"));
            SystemClock.sleep(85L);
        }
    }

    private void awaitPublishedImage() throws Exception {
        ContentResolver resolver = InstrumentationRegistry.getInstrumentation()
                .getTargetContext().getContentResolver();
        long deadline = SystemClock.elapsedRealtime() + 25_000L;
        while (SystemClock.elapsedRealtime() < deadline) {
            try (Cursor cursor = resolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    new String[] { MediaStore.Images.Media._ID, MediaStore.Images.Media.SIZE },
                    MediaStore.Images.Media.DISPLAY_NAME + "=?",
                    new String[] { ownName }, null)) {
                if (cursor != null && cursor.moveToFirst() && cursor.getLong(1) > 0) {
                    restored = ContentUris.withAppendedId(
                            MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cursor.getLong(0));
                    break;
                }
            }
            SystemClock.sleep(300L);
        }
        assertNotNull("Native restore did not publish the Safe PNG", restored);
        try (InputStream input = resolver.openInputStream(restored)) {
            assertNotNull("Native restored file cannot be opened", input);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            PublicMediaStreams.copy(input, output);
            byte[] restoredBytes = output.toByteArray();
            assertArrayEquals("Restored PNG must match every original byte",
                    originalPng(), restoredBytes);
            Bitmap b = android.graphics.BitmapFactory.decodeByteArray(restoredBytes, 0, restoredBytes.length);
            assertNotNull("Restored media could not be decoded", b);
            try { assertEquals(2, b.getWidth()); assertEquals(2, b.getHeight()); }
            finally { b.recycle(); }
        }
    }

    /** Exercise the actual plugin source-reader on the disposable published
     * fixture. Only counters and a synthetic CRC are kept in JS; never
     * export media or emit URI/data in logs. */
    private void verifyBoundedPublicRead() throws Exception {
        byte[] expected = originalPng();
        java.util.zip.CRC32 checksum = new java.util.zip.CRC32();
        checksum.update(expected);
        final long crc = checksum.getValue();
        final int length = expected.length;
        int baselinePss = android.os.Debug.getPss() > Integer.MAX_VALUE
                ? Integer.MAX_VALUE : (int) android.os.Debug.getPss();
        long started = SystemClock.elapsedRealtime();
        assertTrue("Cannot invoke real bounded public reader", js(
                "(function(){var p=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.SecureVault;" +
                "if(!p||typeof p.readPublicMediaPage!=='function')return false;" +
                "var off=0,token,crc=0xffffffff,table=new Uint32Array(256),count=0;" +
                "for(var j=0;j<256;j++){var v=j;for(var k=0;k<8;k++)v=(v>>>1)^((v&1)?0xedb88320:0);table[j]=v;}" +
                "window.__novaPublicRead=0;" +
                "function step(){return p.readPublicMediaPage({uri:'" + restored.toString() +
                "',token:token,offset:String(off)}).then(function(r){" +
                "if(!r||r.offset!==String(off)||(token&&token!==r.token)||!r.token||typeof r.done!=='boolean')throw Error('receipt');" +
                "token=r.token;var data=atob(r.data);if(data.length>196608||(!r.done&&data.length!==196608))throw Error('length');" +
                "for(var i=0;i<data.length;i++)crc=(crc>>>8)^table[(crc^data.charCodeAt(i))&255];" +
                "off+=data.length;count++;if(off>" + length + ")throw Error('size');" +
                "if(r.done){window.__novaPublicRead=(off===" + length + "&&count>1&&((crc^0xffffffff)>>>0)===" +
                crc + ")?1:-1;return;}return step();});}" +
                "step().catch(function(){window.__novaPublicRead=-1;});return true;})()"));
        long deadline = SystemClock.elapsedRealtime() + 60_000L;
        long sampledPss = baselinePss;
        boolean verified = false;
        while (SystemClock.elapsedRealtime() < deadline) {
            sampledPss = Math.max(sampledPss, android.os.Debug.getPss());
            if (js("window.__novaPublicRead===1")) { verified = true; break; }
            if (js("window.__novaPublicRead===-1")) break;
            SystemClock.sleep(250);
        }
        assertTrue("Bounded native public reader must reproduce the complete fixture", verified);
        android.util.Log.i("NovaMemory", "public-pull fixtureBytes=" + length +
                " processPssBaselineKiB=" + baselinePss + " sampledProcessPssKiB=" + sampledPss +
                " elapsedMs=" + (SystemClock.elapsedRealtime() - started));
    }

    @Test
    public void encryptedPhotoSurvivesRestartAndRestoresThroughRealAndroidMediaStore()
            throws Exception {
        ownName = "nova-ci-safe-" + UUID.randomUUID() + ".png";
        try {
            until("gallery boot", "!!document.querySelector('[data-bottom-nav]')");
            assertTrue("Safe navigation unavailable", js(
                    "(function(){var a=document.querySelector(" +
                    "'[data-bottom-nav] a[href*=\\\"/safe\\\"]');" +
                    "if(!a)return false;a.click();return true;})()"));
            until("first PIN setup", "!!document.querySelector(" +
                    "'[data-safe-pin-stage=enter]')");
            enterPin();
            until("confirmation PIN screen", "!!document.querySelector(" +
                    "'[data-safe-pin-stage=confirm]')");
            enterPin();
            until("Safe unlocked", "!!document.querySelector('[data-safe-create-folder]')");
            assertTrue("PIN verifier must be protected by Android Keystore", js(
                    "(function(){var c=JSON.parse(localStorage.getItem('vault.store.v3')||'{}').crypto;" +
                    "return !!(c&&c.format==='android-keystore-v1'&&c.iv&&c.ciphertext&&" +
                    "!c.verifier&&!c.wrappedKey&&!c.salt);})()"));
            assertTrue(js("(function(){document.querySelector(" +
                    "'[data-safe-create-folder]').click();return true;})()"));
            until("folder name input", "!!document.querySelector('[data-safe-folder-name]')");
            assertTrue("Cannot set folder name", js("(function(){var e=document.querySelector(" +
                    "'[data-safe-folder-name]');if(!e)return false;" +
                    "var s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;" +
                    "s.call(e,'Nova-CI-Safe');e.dispatchEvent(new Event('input',{bubbles:true}));" +
                    "return true;})()"));
            until("create folder enabled", "(function(){var b=document.querySelector(" +
                    "'[data-safe-create-submit]');return !!(b&&!b.disabled);})()");
            assertTrue(js("(function(){document.querySelector(" +
                    "'[data-safe-create-submit]').click();return true;})()"));
            until("Safe folder route", "!!document.querySelector('[data-safe-file-input]')");
            String upload = "(function(){var e=document.querySelector('[data-safe-file-input]');" +
                    "if(!e||typeof DataTransfer==='undefined')return false;" +
                    "var d=new DataTransfer(),raw=atob('" + PNG_B64 + "'),n=" + ANCILLARY_BYTES + ";" +
                    "var end=raw.length-12,bytes=new Uint8Array(raw.length+n+12),view=new DataView(bytes.buffer);" +
                    "for(var i=0;i<end;i++)bytes[i]=raw.charCodeAt(i);" +
                    "view.setUint32(end,n);bytes.set([110,112,65,100],end+4);" +
                    "for(var i=0;i<n;i++)bytes[end+8+i]=(i*31)&255;" +
                    "var table=new Uint32Array(256);for(var j=0;j<256;j++){var v=j;" +
                    "for(var k=0;k<8;k++)v=(v>>>1)^((v&1)?0xedb88320:0);table[j]=v;}" +
                    "var crc=0xffffffff;for(var i=end+4;i<end+8+n;i++)crc=(crc>>>8)^table[(crc^bytes[i])&255];" +
                    "view.setUint32(end+8+n,(crc^0xffffffff)>>>0);" +
                    "for(var i=0;i<12;i++)bytes[end+12+n+i]=raw.charCodeAt(end+i);" +
                    "d.items.add(new File([bytes],'" + ownName + "',{type:'image/png'}));" +
                    "e.files=d.files;e.dispatchEvent(new Event('change',{bubbles:true}));" +
                    "return true;})()";
            assertTrue("Could not select disposable PNG for real Safe import", js(upload));
            until("encrypted metadata committed and native blob referenced",
                    "(function(){var x=JSON.parse(localStorage.getItem('vault.store.v3')||'{}');" +
                    "return !!(x.folders&&x.folders.some(function(f){" +
                    "return f.name==='Nova-CI-Safe'&&f.files.length===1&&" +
                    "f.files[0].size>" + ANCILLARY_BYTES + "&&" +
                    "!!f.files[0].blobPath&&!f.files[0].cipher;}));})()");
            until("encrypted file visible", "!!document.querySelector('[data-safe-private-file]')");
            // Reload the actual WebView, not only the React route. AES key is
            // RAM-only and must require a new real PIN authentication.
            scenario.getScenario().onActivity(activity -> {
                WebView web = webView(activity.getWindow().getDecorView());
                assertNotNull(web);
                web.reload();
            });
            until("PIN required after WebView restart",
                    "!!document.querySelector('[data-safe-pin-stage=unlock]')");
            assertFalse("Private preview visible before re-unlocking", js(
                    "!!document.querySelector('[data-safe-decrypted-image]')"));
            enterPin();
            until("encrypted file indexed after restart",
                    "!!document.querySelector('[data-safe-private-file]')");
            // Older WebViews can drop a synthetic click without opening the
            // real Safe tile. Retry through the normal onClick handler at
            // most twice; never bypass PIN/AES or directly assign the viewer.
            assertTrue("Cannot find encrypted Safe tile", js(
                    "!!document.querySelector('[data-safe-private-file]')"));
            until("AES decrypted PNG visible in private viewer",
                    "(function(){var x=document.querySelector('[data-safe-decrypted-image]');" +
                    "if(x)return !!(x.complete&&x.naturalWidth===2&&x.naturalHeight===2);" +
                    "var now=Date.now(),n=window.__novaSafeTapCount||0,last=window.__novaSafeTapAt||0;" +
                    "if(n<3&&now-last>1500){" +
                    "window.__novaSafeTapAt=now;window.__novaSafeTapCount=n+1;" +
                    "var b=document.querySelector('[data-safe-private-file]');if(b)b.click();}" +
                    "return false;})()");
            assertTrue("Restore button did not respond", js(
                    "(function(){document.querySelector('[data-safe-restore]')" +
                    ".click();return true;})()"));
            awaitPublishedImage();
            until("original encrypted index cleared after successful native restore",
                    "(function(){var x=JSON.parse(localStorage.getItem('vault.store.v3')||'{}');" +
                    "return !!(x.folders&&x.folders.some(function(f){" +
                    "return f.name==='Nova-CI-Safe'&&f.files.length===0;}));})()");
            verifyBoundedPublicRead();
        } finally {
            if (restored != null) {
                try {
                    InstrumentationRegistry.getInstrumentation().getTargetContext()
                            .getContentResolver().delete(restored, null, null);
                } catch (Exception ignored) { /* Delete only own UUID CI asset. */ }
            }
        }
    }
}
