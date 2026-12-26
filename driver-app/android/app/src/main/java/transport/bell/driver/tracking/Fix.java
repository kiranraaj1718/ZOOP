package transport.bell.driver.tracking;

import java.util.UUID;

/**
 * One position as the phone took it. The event ID is made here, when the position is taken, so a position sent twice
 * (after a lost answer, a restart of the app or a second page) is stored once by the server.
 */
public final class Fix {

    public final String eventId;
    public final String tripId;
    /** Milliseconds since 1970, the time the position was taken (not the time it is sent). */
    public final long recordedAt;
    public final double latitude;
    public final double longitude;
    /** Metres, or null when the phone gave none. */
    public final Double accuracy;
    /** Metres per second, or null. */
    public final Double speed;
    /** Degrees from north, or null. */
    public final Double heading;
    /** True when Android reports a mock-location provider, null when it cannot tell. */
    public final Boolean mock;

    public Fix(
        String eventId,
        String tripId,
        long recordedAt,
        double latitude,
        double longitude,
        Double accuracy,
        Double speed,
        Double heading,
        Boolean mock
    ) {
        this.eventId = eventId;
        this.tripId = tripId;
        this.recordedAt = recordedAt;
        this.latitude = latitude;
        this.longitude = longitude;
        this.accuracy = accuracy;
        this.speed = speed;
        this.heading = heading;
        this.mock = mock;
    }

    /** A new position with a new random event ID. */
    public static Fix taken(
        String tripId,
        long recordedAt,
        double latitude,
        double longitude,
        Double accuracy,
        Double speed,
        Double heading,
        Boolean mock
    ) {
        return new Fix(UUID.randomUUID().toString(), tripId, recordedAt, latitude, longitude, accuracy, speed, heading, mock);
    }
}
