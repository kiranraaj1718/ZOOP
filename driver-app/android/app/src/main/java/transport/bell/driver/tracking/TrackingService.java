package transport.bell.driver.tracking;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSObject;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationAvailability;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

/**
 * The trip's location service (infrastructure verification, R-1). A foreground service of type "location" with a
 * visible notice, started only from the open trip page. It takes positions natively every sampling interval, keeps
 * them in the phone's SQLite queue and wakes the page every sending interval, so neither collecting nor sending
 * depends on JavaScript timers.
 *
 * Android's limits, kept on purpose: no "all the time" location, so the service does not restart by itself after the
 * phone restarts or Android ends the app; the queue keeps every position until the trip page is opened again.
 */
public class TrackingService extends Service {

    public static final String CHANNEL = "trip_tracking";
    private static final int NOTICE_ID = 4711;

    private static volatile boolean running = false;
    private static volatile long lastFixAt = 0;
    private static volatile String gpsState = "starting";

    private FusedLocationProviderClient client;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private TrackingConfig config;
    private TransmissionPolicy policy;
    private PositionQueue queue;
    /** The newest position queued in this session; with the queue's newest, nothing older or equal is queued again. */
    private long lastQueuedAt = 0;

    public static boolean isRunning() {
        return running;
    }

    public static long lastFixAt() {
        return lastFixAt;
    }

    public static String gpsState() {
        return gpsState;
    }

    private final LocationCallback callback = new LocationCallback() {
        @Override
        public void onLocationResult(@NonNull LocationResult result) {
            for (Location location : result.getLocations()) onLocation(location);
        }

        @Override
        public void onLocationAvailability(@NonNull LocationAvailability availability) {
            if (!availability.isLocationAvailable()) setGps(locationEnabled() ? "unavailable" : "gps_off");
        }
    };

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running || config == null) return;
            long now = System.currentTimeMillis();
            if (!locationEnabled()) setGps("gps_off");
            if (policy.batchDue(now, queue.count(config.tripId))) emitBatch();
            if (policy.contactDue(now, lastFixAt)) {
                JSObject data = new JSObject();
                data.put("tripId", config.tripId);
                data.put("gps", gpsState);
                TrackingEvents.emit("contact", data);
            }
            handler.postDelayed(this, Math.max(1000, config.sendMillis() / 2));
        }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        config = TrackingState.load(this);
        if (config == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        queue = SqlitePositionQueue.get(this);
        queue.removeOlderThan(System.currentTimeMillis() - TrackingConfig.KEEP_MILLIS);
        policy = new TransmissionPolicy(config.sendMillis());
        createChannel();
        String title = TrackingState.text(this, "title", "ZOOP: trip running");
        String text = TrackingState.text(this, "text", "The bus location is shared with the school until the trip ends.");
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0;
        ServiceCompat.startForeground(this, NOTICE_ID, notice(title, text), type);
        running = true;
        gpsState = "starting";
        startUpdates();
        handler.removeCallbacks(tick);
        handler.postDelayed(tick, 1000);
        // Not restarted by Android: a location service may not start from the background (see the class comment).
        return START_NOT_STICKY;
    }

    private void startUpdates() {
        boolean allowed =
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!allowed) {
            setGps("denied");
            return;
        }
        client = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest request = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, config.sampleMillis())
            .setMinUpdateIntervalMillis(config.sampleMillis())
            .setWaitForAccurateLocation(false)
            .build();
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper());
        } catch (SecurityException revoked) {
            setGps("denied");
        }
    }

    private void onLocation(Location location) {
        if (config == null) return;
        Boolean mock = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? location.isMock() : location.isFromMockProvider();
        Fix fix = Fix.taken(
            config.tripId,
            location.getTime(),
            location.getLatitude(),
            location.getLongitude(),
            location.hasAccuracy() ? FixFilter.cleanMeasure((double) location.getAccuracy()) : null,
            location.hasSpeed() ? FixFilter.cleanMeasure((double) location.getSpeed()) : null,
            location.hasBearing() ? FixFilter.cleanMeasure((double) location.getBearing()) : null,
            mock
        );
        long newest = Math.max(lastQueuedAt, queue.newestRecordedAt(config.tripId));
        if (FixFilter.reject(fix, newest) != null) return;
        TrackingState.addDropped(this, queue.add(fix, TrackingConfig.QUEUE_LIMIT));
        lastQueuedAt = fix.recordedAt;
        lastFixAt = System.currentTimeMillis();
        setGps(fix.accuracy != null && fix.accuracy > 100 ? "inaccurate" : "ok");
        if (policy.batchDue(lastFixAt, queue.count(config.tripId))) emitBatch();
    }

    private void emitBatch() {
        JSObject data = new JSObject();
        data.put("tripId", config.tripId);
        data.put("queued", queue.count(config.tripId));
        TrackingEvents.emit("batch", data);
    }

    private void setGps(String state) {
        if (state.equals(gpsState)) return;
        gpsState = state;
        JSObject data = new JSObject();
        data.put("gps", state);
        TrackingEvents.emit("gps", data);
    }

    private boolean locationEnabled() {
        LocationManager manager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        return manager != null && LocationManagerCompat.isLocationEnabled(manager);
    }

    /** The app was swiped away: collecting goes on, and the notice says that sending waits for the app. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        if (!running) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        String title = TrackingState.text(this, "title", "ZOOP: trip running");
        String paused = TrackingState.text(this, "pausedText", "Open ZOOP to send the bus location.");
        if (manager != null) manager.notify(NOTICE_ID, notice(title, paused));
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacks(tick);
        if (client != null) client.removeLocationUpdates(callback);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createChannel() {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Trip tracking", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Shown while the bus location is shared during a trip.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private Notification notice(String title, String text) {
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent tap = open == null ? null : PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(tap)
            .build();
    }
}
