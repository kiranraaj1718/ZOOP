package transport.bell.driver.tracking;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * The phone's own queue of positions in SQLite (app-private storage, not backed up: allowBackup=false). It survives the
 * page reloading, the app being swiped away or killed, and a restart of the phone. Same rules as
 * {@link MemoryPositionQueue}; checked on a phone by SqlitePositionQueueTest (androidTest).
 */
public final class SqlitePositionQueue extends SQLiteOpenHelper implements PositionQueue {

    private static final String NAME = "zoop-positions.db";
    private static final int VERSION = 1;
    private static SqlitePositionQueue instance;

    /** One instance per process: the service and the plugin share it, and SQLite serialises their writes. */
    public static synchronized SqlitePositionQueue get(Context context) {
        if (instance == null) instance = new SqlitePositionQueue(context.getApplicationContext(), NAME);
        return instance;
    }

    /** For the instrumented test: a separate file. */
    static SqlitePositionQueue forTest(Context context, String name) {
        return new SqlitePositionQueue(context.getApplicationContext(), name);
    }

    private SqlitePositionQueue(Context context, String name) {
        super(context, name, null, VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL(
            "CREATE TABLE positions (event_id TEXT PRIMARY KEY, trip_id TEXT NOT NULL, recorded_at INTEGER NOT NULL, " +
            "latitude REAL NOT NULL, longitude REAL NOT NULL, accuracy REAL, speed REAL, heading REAL, mock INTEGER)"
        );
        db.execSQL("CREATE INDEX positions_trip_time ON positions (trip_id, recorded_at)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        // Version 1 only. A later version must keep waiting positions.
    }

    @Override
    public synchronized int add(Fix fix, int limit) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues values = new ContentValues();
            values.put("event_id", fix.eventId);
            values.put("trip_id", fix.tripId);
            values.put("recorded_at", fix.recordedAt);
            values.put("latitude", fix.latitude);
            values.put("longitude", fix.longitude);
            putOrNull(values, "accuracy", fix.accuracy);
            putOrNull(values, "speed", fix.speed);
            putOrNull(values, "heading", fix.heading);
            if (fix.mock == null) values.putNull("mock");
            else values.put("mock", fix.mock ? 1 : 0);
            long row = db.insertWithOnConflict("positions", null, values, SQLiteDatabase.CONFLICT_IGNORE);
            int dropped = 0;
            if (row != -1) {
                int over = count(db, fix.tripId) - limit;
                if (over > 0) {
                    dropped = db.delete(
                        "positions",
                        "event_id IN (SELECT event_id FROM positions WHERE trip_id = ? ORDER BY recorded_at, event_id LIMIT ?)",
                        new String[] { fix.tripId, String.valueOf(over) }
                    );
                }
            }
            db.setTransactionSuccessful();
            return dropped;
        } finally {
            db.endTransaction();
        }
    }

    @Override
    public synchronized List<Fix> take(String tripId, int limit) {
        List<Fix> found = new ArrayList<>();
        try (
            Cursor cursor = getReadableDatabase()
                .query(
                    "positions",
                    null,
                    "trip_id = ?",
                    new String[] { tripId },
                    null,
                    null,
                    "recorded_at, event_id",
                    String.valueOf(limit)
                )
        ) {
            while (cursor.moveToNext()) {
                found.add(
                    new Fix(
                        cursor.getString(cursor.getColumnIndexOrThrow("event_id")),
                        cursor.getString(cursor.getColumnIndexOrThrow("trip_id")),
                        cursor.getLong(cursor.getColumnIndexOrThrow("recorded_at")),
                        cursor.getDouble(cursor.getColumnIndexOrThrow("latitude")),
                        cursor.getDouble(cursor.getColumnIndexOrThrow("longitude")),
                        doubleOrNull(cursor, "accuracy"),
                        doubleOrNull(cursor, "speed"),
                        doubleOrNull(cursor, "heading"),
                        cursor.isNull(cursor.getColumnIndexOrThrow("mock")) ? null : cursor.getInt(cursor.getColumnIndexOrThrow("mock")) == 1
                    )
                );
            }
        }
        return found;
    }

    @Override
    public synchronized int remove(Collection<String> eventIds) {
        if (eventIds.isEmpty()) return 0;
        SQLiteDatabase db = getWritableDatabase();
        int removed = 0;
        db.beginTransaction();
        try {
            for (String eventId : eventIds) removed += db.delete("positions", "event_id = ?", new String[] { eventId });
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
        return removed;
    }

    @Override
    public synchronized void clear(String tripId) {
        if (tripId == null) getWritableDatabase().delete("positions", null, null);
        else getWritableDatabase().delete("positions", "trip_id = ?", new String[] { tripId });
    }

    @Override
    public synchronized int count(String tripId) {
        return count(getReadableDatabase(), tripId);
    }

    @Override
    public synchronized long newestRecordedAt(String tripId) {
        try (
            Cursor cursor = getReadableDatabase()
                .rawQuery("SELECT MAX(recorded_at) FROM positions WHERE trip_id = ?", new String[] { tripId })
        ) {
            return cursor.moveToFirst() && !cursor.isNull(0) ? cursor.getLong(0) : 0;
        }
    }

    @Override
    public synchronized int removeOlderThan(long cutoff) {
        return getWritableDatabase().delete("positions", "recorded_at < ?", new String[] { String.valueOf(cutoff) });
    }

    private static int count(SQLiteDatabase db, String tripId) {
        try (Cursor cursor = db.rawQuery("SELECT COUNT(*) FROM positions WHERE trip_id = ?", new String[] { tripId })) {
            return cursor.moveToFirst() ? cursor.getInt(0) : 0;
        }
    }

    private static void putOrNull(ContentValues values, String key, Double value) {
        if (value == null) values.putNull(key);
        else values.put(key, value);
    }

    private static Double doubleOrNull(Cursor cursor, String column) {
        int index = cursor.getColumnIndexOrThrow(column);
        return cursor.isNull(index) ? null : cursor.getDouble(index);
    }
}
