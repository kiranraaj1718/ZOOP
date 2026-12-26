package transport.bell.driver.tracking;

/**
 * What the phone itself refuses to queue. Only values that cannot be a position are refused here; whether a position
 * is plausible (jumps, speed, mock locations) is the server's decision and stays there.
 */
public final class FixFilter {

    private FixFilter() {}

    /** Null when the position may be queued, otherwise the reason it is not. */
    public static String reject(Fix fix, long newestQueuedAt) {
        if (fix == null) return "missing";
        if (Double.isNaN(fix.latitude) || Double.isNaN(fix.longitude)) return "not a number";
        if (fix.latitude < -90 || fix.latitude > 90 || fix.longitude < -180 || fix.longitude > 180) return "out of range";
        if (fix.latitude == 0 && fix.longitude == 0) return "no position";
        if (fix.recordedAt <= 0) return "no time";
        // Android may repeat its last position: one taken at the same time or earlier than the newest is not new.
        if (fix.recordedAt <= newestQueuedAt) return "not newer";
        return null;
    }

    /** Accuracy, speed and heading as the server expects them: absent instead of negative or not a number. */
    public static Double cleanMeasure(Double value) {
        if (value == null || value.isNaN() || value.isInfinite() || value < 0) return null;
        return value;
    }
}
