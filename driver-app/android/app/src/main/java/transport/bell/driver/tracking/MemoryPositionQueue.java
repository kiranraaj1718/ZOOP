package transport.bell.driver.tracking;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The queue's rules in memory, for the tests. The SQLite queue follows exactly the same rules. */
public final class MemoryPositionQueue implements PositionQueue {

    private final List<Fix> items = new ArrayList<>();

    @Override
    public synchronized int add(Fix fix, int limit) {
        for (Fix item : items) {
            if (item.eventId.equals(fix.eventId)) return 0;
        }
        items.add(fix);
        List<Fix> ofTrip = sorted(fix.tripId);
        int dropped = 0;
        while (ofTrip.size() - dropped > limit) {
            items.remove(ofTrip.get(dropped));
            dropped += 1;
        }
        return dropped;
    }

    @Override
    public synchronized List<Fix> take(String tripId, int limit) {
        List<Fix> ofTrip = sorted(tripId);
        return new ArrayList<>(ofTrip.subList(0, Math.min(limit, ofTrip.size())));
    }

    @Override
    public synchronized int remove(Collection<String> eventIds) {
        Set<String> gone = new HashSet<>(eventIds);
        int before = items.size();
        items.removeIf((item) -> gone.contains(item.eventId));
        return before - items.size();
    }

    @Override
    public synchronized void clear(String tripId) {
        if (tripId == null) items.clear();
        else items.removeIf((item) -> item.tripId.equals(tripId));
    }

    @Override
    public synchronized int count(String tripId) {
        return sorted(tripId).size();
    }

    @Override
    public synchronized long newestRecordedAt(String tripId) {
        long newest = 0;
        for (Fix item : items) {
            if (item.tripId.equals(tripId) && item.recordedAt > newest) newest = item.recordedAt;
        }
        return newest;
    }

    @Override
    public synchronized int removeOlderThan(long cutoff) {
        int before = items.size();
        items.removeIf((item) -> item.recordedAt < cutoff);
        return before - items.size();
    }

    private List<Fix> sorted(String tripId) {
        List<Fix> ofTrip = new ArrayList<>();
        for (Fix item : items) {
            if (item.tripId.equals(tripId)) ofTrip.add(item);
        }
        ofTrip.sort(Comparator.comparingLong((Fix item) -> item.recordedAt).thenComparing((item) -> item.eventId));
        return ofTrip;
    }
}
