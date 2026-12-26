package transport.bell.driver.tracking;

/**
 * The settings of one tracking session. GPS sampling and sending are separate (infrastructure verification, R-1):
 * the phone takes a position every {@code sampleSeconds} and offers the queue to the page every {@code sendSeconds}.
 * Plain Java, so it is tested on the development computer (TrackingLogicTest).
 */
public final class TrackingConfig {

    /** Today's rate, kept until the field measurements (docs/field/android-test-plan.md) support another one. */
    public static final int DEFAULT_SAMPLE_SECONDS = 10;
    public static final int DEFAULT_SEND_SECONDS = 10;
    public static final int MIN_SECONDS = 1;
    public static final int MAX_SECONDS = 60;
    /** Positions kept per trip while they wait; the oldest go first when it is full (as in the browser queue). */
    public static final int QUEUE_LIMIT = 2000;
    /** Positions older than this are removed from the phone when a session starts: no trip lasts this long. */
    public static final long KEEP_MILLIS = 48L * 60 * 60 * 1000;

    public final String tripId;
    public final int sampleSeconds;
    public final int sendSeconds;

    private TrackingConfig(String tripId, int sampleSeconds, int sendSeconds) {
        this.tripId = tripId;
        this.sampleSeconds = sampleSeconds;
        this.sendSeconds = sendSeconds;
    }

    /**
     * Checks and completes the page's request. A missing interval takes the default; an interval outside 1 to 60
     * seconds, or sending more often than sampling, is refused, so a mistake never silently changes tracking.
     */
    public static TrackingConfig of(String tripId, Integer sampleSeconds, Integer sendSeconds) {
        if (tripId == null || !tripId.matches("[A-Za-z0-9_-]{1,64}")) {
            throw new IllegalArgumentException("tripId must be 1 to 64 letters, digits, - or _");
        }
        int sample = sampleSeconds == null ? DEFAULT_SAMPLE_SECONDS : sampleSeconds;
        int send = sendSeconds == null ? Math.max(DEFAULT_SEND_SECONDS, sample) : sendSeconds;
        if (sample < MIN_SECONDS || sample > MAX_SECONDS) {
            throw new IllegalArgumentException("sampleSeconds must be between 1 and 60");
        }
        if (send < MIN_SECONDS || send > MAX_SECONDS) {
            throw new IllegalArgumentException("sendSeconds must be between 1 and 60");
        }
        if (send < sample) {
            throw new IllegalArgumentException("sendSeconds must not be shorter than sampleSeconds");
        }
        return new TrackingConfig(tripId, sample, send);
    }

    public long sampleMillis() {
        return sampleSeconds * 1000L;
    }

    public long sendMillis() {
        return sendSeconds * 1000L;
    }
}
