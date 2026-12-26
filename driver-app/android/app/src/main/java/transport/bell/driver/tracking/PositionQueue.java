package transport.bell.driver.tracking;

import java.util.Collection;
import java.util.List;

/**
 * Positions waiting to be sent, kept until the server has answered for them. The Android app uses
 * {@link SqlitePositionQueue}, which survives the app being closed or killed; the tests use {@link MemoryPositionQueue}
 * with the same rules.
 */
public interface PositionQueue {
    /**
     * Adds a position. A position with an event ID already present is ignored. When the trip has more than
     * {@code limit} positions waiting, the oldest are removed. Answers how many were removed for the limit.
     */
    int add(Fix fix, int limit);

    /** Up to {@code limit} positions of the trip, oldest first. They stay until {@link #remove} is called. */
    List<Fix> take(String tripId, int limit);

    /** Removes the positions the server has answered for. Unknown IDs are ignored. Answers how many were removed. */
    int remove(Collection<String> eventIds);

    /** Removes every waiting position of the trip, or of every trip when {@code tripId} is null. */
    void clear(String tripId);

    int count(String tripId);

    /** The time of the newest waiting position of the trip, or 0. */
    long newestRecordedAt(String tripId);

    /**
     * Removes positions taken before {@code cutoff}, of every trip: the phone keeps no location history beyond what
     * still has to be sent (data minimisation). Answers how many were removed.
     */
    int removeOlderThan(long cutoff);
}
