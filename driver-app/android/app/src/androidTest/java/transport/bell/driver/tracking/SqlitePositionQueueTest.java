package transport.bell.driver.tracking;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Arrays;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The SQLite queue on a phone or emulator (./gradlew connectedDebugAndroidTest): the same rules as the memory
 * queue, plus that positions survive a new instance, as after the app was killed.
 */
@RunWith(AndroidJUnit4.class)
public class SqlitePositionQueueTest {

    private Context context;
    private SqlitePositionQueue queue;

    @Before
    public void open() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        context.deleteDatabase("zoop-positions-test.db");
        queue = SqlitePositionQueue.forTest(context, "zoop-positions-test.db");
    }

    @After
    public void close() {
        queue.close();
        context.deleteDatabase("zoop-positions-test.db");
    }

    private static Fix fix(String id, long at) {
        return new Fix(id, "trip", at, 11.0168, 76.9558, null, null, null, null);
    }

    @Test
    public void keepsOrderLimitAndAcknowledgement() {
        assertEquals(0, queue.add(fix("b", 2000), 2));
        assertEquals(0, queue.add(fix("a", 1000), 2));
        assertEquals(0, queue.add(fix("a", 1000), 2));
        assertEquals(1, queue.add(fix("c", 3000), 2));
        List<Fix> batch = queue.take("trip", 10);
        assertEquals(2, batch.size());
        assertEquals("b", batch.get(0).eventId);
        assertNull(batch.get(0).accuracy);
        assertEquals(3000L, queue.newestRecordedAt("trip"));
        assertEquals(1, queue.remove(Arrays.asList("b", "gone")));
        assertEquals(1, queue.count("trip"));
    }

    @Test
    public void positionsSurviveANewInstanceAsAfterTheAppWasKilled() {
        queue.add(fix("kept", 1000), 2000);
        queue.close();
        SqlitePositionQueue reopened = SqlitePositionQueue.forTest(context, "zoop-positions-test.db");
        try {
            assertTrue(reopened.take("trip", 1).get(0).eventId.equals("kept"));
        } finally {
            reopened.close();
        }
    }
}
