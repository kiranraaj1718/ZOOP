package transport.bell.driver.tracking;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * The trip being tracked, kept in the app's private settings so that after the app was killed or the phone restarted
 * the page can find it again and send what is still queued. Nothing here restarts tracking by itself: Android does not
 * allow a location service to start from the background without "all the time" access, which ZOOP does not ask for.
 */
public final class TrackingState {

    private static final String FILE = "zoop-tracking";

    private TrackingState() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    public static void save(Context context, TrackingConfig config, String title, String text, String pausedText) {
        prefs(context)
            .edit()
            .putString("tripId", config.tripId)
            .putInt("sampleSeconds", config.sampleSeconds)
            .putInt("sendSeconds", config.sendSeconds)
            .putString("title", title)
            .putString("text", text)
            .putString("pausedText", pausedText)
            .putLong("startedAt", System.currentTimeMillis())
            .apply();
    }

    /** The saved session, or null. */
    public static TrackingConfig load(Context context) {
        SharedPreferences prefs = prefs(context);
        String tripId = prefs.getString("tripId", null);
        if (tripId == null) return null;
        try {
            return TrackingConfig.of(tripId, prefs.getInt("sampleSeconds", 5), prefs.getInt("sendSeconds", 10));
        } catch (IllegalArgumentException broken) {
            return null;
        }
    }

    public static String text(Context context, String key, String fallback) {
        return prefs(context).getString(key, fallback);
    }

    public static void clear(Context context) {
        prefs(context).edit().clear().apply();
    }

    /** Positions removed because the queue was full, since the session started. */
    public static int dropped(Context context) {
        return prefs(context).getInt("dropped", 0);
    }

    public static void addDropped(Context context, int count) {
        if (count <= 0) return;
        SharedPreferences prefs = prefs(context);
        prefs.edit().putInt("dropped", prefs.getInt("dropped", 0) + count).apply();
    }
}
