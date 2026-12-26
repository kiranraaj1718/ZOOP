package transport.bell.driver.tracking;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.List;
import org.junit.Test;

/**
 * The native tracking rules that do not need a phone: settings, what the phone refuses to queue, the queue's limit,
 * order and acknowledgement, and when the page is woken. The SQLite queue's same rules run on a phone
 * (androidTest/SqlitePositionQueueTest).
 */
public class TrackingLogicTest {

    private static Fix fix(String id, String trip, long at) {
        return new Fix(id, trip, at, 11.0168, 76.9558, 8.0, 7.5, 90.0, false);
    }

    // --- Settings: sampling and sending are separate ----------------------------------------------------------

    @Test
    public void defaultsKeepTodaysRateOfOnePositionEveryTenSeconds() {
        TrackingConfig config = TrackingConfig.of("trip-1", null, null);
        assertEquals(10, config.sampleSeconds);
        assertEquals(10, config.sendSeconds);
        assertEquals(10_000L, config.sampleMillis());
    }

    @Test
    public void samplingAndSendingCanDifferForFieldMeasurements() {
        TrackingConfig config = TrackingConfig.of("trip-1", 5, 30);
        assertEquals(5_000L, config.sampleMillis());
        assertEquals(30_000L, config.sendMillis());
    }

    @Test
    public void sendingIntervalDefaultsToAtLeastTheSamplingInterval() {
        assertEquals(15, TrackingConfig.of("t", 15, null).sendSeconds);
    }

    @Test
    public void refusesIntervalsOutsideTheLimitsAndSendingFasterThanSampling() {
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of("t", 0, 10));
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of("t", 5, 61));
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of("t", 10, 5));
    }

    @Test
    public void refusesATripIdThatCouldBeAnything() {
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of(null, 5, 10));
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of("../etc", 5, 10));
        assertThrows(IllegalArgumentException.class, () -> TrackingConfig.of("a".repeat(65), 5, 10));
    }

    // --- What the phone refuses to queue -------------------------------------------------------------------------

    @Test
    public void refusesOnlyValuesThatCannotBeAPosition() {
        assertNull(FixFilter.reject(fix("a", "t", 1000), 0));
        assertEquals("not a number", FixFilter.reject(new Fix("a", "t", 1000, Double.NaN, 76, null, null, null, null), 0));
        assertEquals("out of range", FixFilter.reject(new Fix("a", "t", 1000, 91, 76, null, null, null, null), 0));
        assertEquals("no position", FixFilter.reject(new Fix("a", "t", 1000, 0, 0, null, null, null, null), 0));
        assertEquals("no time", FixFilter.reject(new Fix("a", "t", 0, 11, 76, null, null, null, null), 0));
    }

    @Test
    public void refusesARepeatedOrOlderPositionSoNothingIsQueuedTwice() {
        assertEquals("not newer", FixFilter.reject(fix("b", "t", 1000), 1000));
        assertEquals("not newer", FixFilter.reject(fix("b", "t", 999), 1000));
        assertNull(FixFilter.reject(fix("b", "t", 1001), 1000));
    }

    @Test
    public void keepsAMockLocationForTheServerToJudge() {
        Fix mocked = new Fix("m", "t", 1000, 11.0, 76.9, 5.0, null, null, true);
        assertNull(FixFilter.reject(mocked, 0));
    }

    @Test
    public void dropsNegativeOrBrokenMeasures() {
        assertNull(FixFilter.cleanMeasure(-1.0));
        assertNull(FixFilter.cleanMeasure(Double.NaN));
        assertNull(FixFilter.cleanMeasure(Double.POSITIVE_INFINITY));
        assertEquals(Double.valueOf(3.5), FixFilter.cleanMeasure(3.5));
    }

    // --- The queue: nothing lost before the server answers, nothing twice ----------------------------------------

    @Test
    public void givesPositionsOldestFirstAndKeepsThemUntilAcknowledged() {
        PositionQueue queue = new MemoryPositionQueue();
        queue.add(fix("c", "t", 3000), 2000);
        queue.add(fix("a", "t", 1000), 2000);
        queue.add(fix("b", "t", 2000), 2000);
        List<Fix> batch = queue.take("t", 2);
        assertEquals("a", batch.get(0).eventId);
        assertEquals("b", batch.get(1).eventId);
        assertEquals(3, queue.count("t"));
        assertEquals(2, queue.remove(Arrays.asList("a", "b", "unknown")));
        assertEquals("c", queue.take("t", 10).get(0).eventId);
    }

    @Test
    public void ignoresTheSameEventIdTwice() {
        PositionQueue queue = new MemoryPositionQueue();
        queue.add(fix("a", "t", 1000), 2000);
        queue.add(fix("a", "t", 1000), 2000);
        assertEquals(1, queue.count("t"));
    }

    @Test
    public void dropsTheOldestWhenFullAndSaysHowMany() {
        PositionQueue queue = new MemoryPositionQueue();
        int dropped = 0;
        for (int i = 1; i <= 5; i++) dropped += queue.add(fix("p" + i, "t", i * 1000L), 3);
        assertEquals(2, dropped);
        assertEquals("p3", queue.take("t", 1).get(0).eventId);
        assertEquals(5000L, queue.newestRecordedAt("t"));
    }

    @Test
    public void keepsTripsApartAndClearsOnlyTheGivenTrip() {
        PositionQueue queue = new MemoryPositionQueue();
        queue.add(fix("a", "t1", 1000), 2000);
        queue.add(fix("b", "t2", 1000), 2000);
        queue.clear("t1");
        assertEquals(0, queue.count("t1"));
        assertEquals(1, queue.count("t2"));
        assertEquals(0L, queue.newestRecordedAt("t1"));
        queue.clear(null);
        assertEquals(0, queue.count("t2"));
    }

    @Test
    public void aFullQueueAtTheRealLimitHoldsAboutFiveHoursOfPositions() {
        PositionQueue queue = new MemoryPositionQueue();
        int dropped = 0;
        for (int i = 0; i < TrackingConfig.QUEUE_LIMIT + 10; i++) dropped += queue.add(fix("q" + i, "t", 1000L + i * 5000L), TrackingConfig.QUEUE_LIMIT);
        assertEquals(10, dropped);
        assertEquals(TrackingConfig.QUEUE_LIMIT, queue.count("t"));
    }

    @Test
    public void keepsNoLocationHistoryOlderThanTheCutoff() {
        PositionQueue queue = new MemoryPositionQueue();
        queue.add(fix("old", "t1", 1000), 2000);
        queue.add(fix("new", "t2", 9000), 2000);
        assertEquals(1, queue.removeOlderThan(5000));
        assertEquals(0, queue.count("t1"));
        assertEquals(1, queue.count("t2"));
    }

    // --- When the page is woken (native time, not JavaScript timers) ---------------------------------------------

    @Test
    public void offersTheQueueAtMostOncePerSendingInterval() {
        TransmissionPolicy policy = new TransmissionPolicy(10_000);
        assertTrue(policy.batchDue(100_000, 1));
        assertFalse(policy.batchDue(105_000, 2));
        assertTrue(policy.batchDue(110_000, 2));
    }

    @Test
    public void doesNotWakeThePageForAnEmptyQueue() {
        TransmissionPolicy policy = new TransmissionPolicy(10_000);
        assertFalse(policy.batchDue(100_000, 0));
    }

    @Test
    public void sendsAContactWhenNoNewPositionCameForOneAndAHalfIntervals() {
        TransmissionPolicy policy = new TransmissionPolicy(10_000);
        assertFalse(policy.contactDue(114_000, 100_000));
        assertTrue(policy.contactDue(115_000, 100_000));
        assertFalse(policy.contactDue(120_000, 100_000));
        assertTrue(policy.contactDue(125_000, 100_000));
    }
}
