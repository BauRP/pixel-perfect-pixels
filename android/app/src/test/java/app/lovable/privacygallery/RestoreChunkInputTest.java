package app.lovable.privacygallery;

import org.junit.Test;
import java.io.IOException;
import static org.junit.Assert.*;

public class RestoreChunkInputTest {
    @Test public void exactLengthRequiresExplicitFinishAndPreservesBytes() throws Exception {
        RestoreChunkInput input = new RestoreChunkInput(5);
        byte[] first = {1, 2, 3};
        assertEquals(3L, input.append(0, first));
        byte[] result = new byte[5];
        assertEquals(3, input.read(result, 0, 3));
        assertArrayEquals(new byte[3], first);
        assertEquals(5L, input.append(3, new byte[]{4, 5}));
        input.finish();
        assertEquals(2, input.read(result, 3, 2));
        assertEquals(-1, input.read());
        assertArrayEquals(new byte[]{1, 2, 3, 4, 5}, result);
    }
    @Test public void rejectsWrongOffsetAndIncompleteFinish() throws Exception {
        RestoreChunkInput input = new RestoreChunkInput(5);
        try { input.append(1, new byte[]{1}); fail("wrong offset"); }
        catch (IOException expected) {}
        input.append(0, new byte[]{1});
        try { input.finish(); fail("short stream"); }
        catch (IOException expected) {}
        input.abort();
        try { input.read(); fail("aborted"); }
        catch (IOException expected) {}
    }
    @Test public void abortClearsPendingPlaintextAndTimeoutIsNotEof() throws Exception {
        RestoreChunkInput input = new RestoreChunkInput(2, 10);
        byte[] data = {1, 2};
        input.append(0, data);
        input.abort();
        assertArrayEquals(new byte[2], data);
        RestoreChunkInput idle = new RestoreChunkInput(1, 10);
        try { idle.read(); fail("timeout is not EOF"); }
        catch (IOException expected) {}
    }
    @Test public void cannotAcceptExtraBytes() throws Exception {
        RestoreChunkInput input = new RestoreChunkInput(1);
        try { input.append(0, new byte[]{1, 2}); fail("extra bytes"); }
        catch (IOException expected) {}
        input.append(0, new byte[]{9});
        input.finish();
        assertEquals(9, input.read());
        assertEquals(-1, input.read());
    }
}
