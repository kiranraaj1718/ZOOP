package transport.bell.driver.tracking;

/**
 * When the native side wakes the page to send. It is driven by native time, not by the page's JavaScript timers,
 * which Android may slow down while the screen is off (risk R-1, docs/30).
 *
 * - "batch": positions are waiting and the last offer is at least one sending interval ago;
 * - "contact": no new position for one and a half sending intervals (a bus standing still, or no GPS), so the page
 *   tells the server the phone is still there and what its GPS is doing.
 */
public final class TransmissionPolicy {

    private final long sendMillis;
    private long lastBatchAt = Long.MIN_VALUE / 2;
    private long lastContactAt = Long.MIN_VALUE / 2;

    public TransmissionPolicy(long sendMillis) {
        this.sendMillis = sendMillis;
    }

    /** Whether to offer the queue now. Records the offer when it answers true. */
    public boolean batchDue(long now, int queued) {
        if (queued <= 0 || now - lastBatchAt < sendMillis) return false;
        lastBatchAt = now;
        return true;
    }

    /** Whether to send a contact now, given the time of the newest position. Records it when it answers true. */
    public boolean contactDue(long now, long lastFixAt) {
        boolean quiet = now - lastFixAt >= sendMillis * 3 / 2;
        if (!quiet || now - lastContactAt < sendMillis) return false;
        lastContactAt = now;
        return true;
    }
}
