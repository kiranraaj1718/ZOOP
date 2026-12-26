package transport.bell.driver.tracking;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;

/**
 * The page's access to the native trip tracking (frontend/src/services/nativeLocation.js). The page starts and stops
 * it, reads the queue in batches, and removes positions only after the server answered for them.
 */
@CapacitorPlugin(
    name = "ZoopTracking",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class TrackingPlugin extends Plugin {

    private static final int MAX_BATCH = 100;

    @Override
    public void load() {
        TrackingEvents.setListener((name, data) -> notifyListeners(name, data));
    }

    @Override
    protected void handleOnDestroy() {
        TrackingEvents.setListener(null);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void start(PluginCall call) {
        TrackingConfig config;
        try {
            config = TrackingConfig.of(call.getString("tripId"), call.getInt("sampleSeconds"), call.getInt("sendSeconds"));
        } catch (IllegalArgumentException wrong) {
            call.reject(wrong.getMessage(), "INVALID_SETTINGS");
            return;
        }
        if (!locationAllowed()) {
            requestPermissionForAlias("location", call, "afterLocationPermission");
            return;
        }
        begin(call, config);
    }

    @PermissionCallback
    private void afterLocationPermission(PluginCall call) {
        if (!locationAllowed()) {
            call.reject("Location is not allowed", "LOCATION_DENIED");
            return;
        }
        begin(call, TrackingConfig.of(call.getString("tripId"), call.getInt("sampleSeconds"), call.getInt("sendSeconds")));
    }

    private void begin(PluginCall call, TrackingConfig config) {
        Context context = getContext();
        TrackingState.save(
            context,
            config,
            call.getString("title", "ZOOP: trip running"),
            call.getString("text", "The bus location is shared with the school until the trip ends."),
            call.getString("pausedText", "Open ZOOP to send the bus location.")
        );
        try {
            ContextCompat.startForegroundService(context, new Intent(context, TrackingService.class));
        } catch (RuntimeException refused) {
            // Android 12+ refuses a foreground service started while the app is not in front.
            TrackingState.clear(context);
            call.reject("Android refused to start the location service: " + refused.getClass().getSimpleName(), "START_REFUSED");
            return;
        }
        JSObject answer = new JSObject();
        answer.put("started", true);
        answer.put("sampleSeconds", config.sampleSeconds);
        answer.put("sendSeconds", config.sendSeconds);
        call.resolve(answer);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        context.stopService(new Intent(context, TrackingService.class));
        TrackingState.clear(context);
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context context = getContext();
        TrackingConfig saved = TrackingState.load(context);
        PositionQueue queue = SqlitePositionQueue.get(context);
        JSObject answer = new JSObject();
        answer.put("running", TrackingService.isRunning());
        answer.put("tripId", saved == null ? null : saved.tripId);
        answer.put("queued", saved == null ? 0 : queue.count(saved.tripId));
        answer.put("dropped", TrackingState.dropped(context));
        answer.put("lastFixAt", TrackingService.lastFixAt() == 0 ? null : Instant.ofEpochMilli(TrackingService.lastFixAt()).toString());
        answer.put("gps", TrackingService.gpsState());
        answer.put("location", locationAllowed() ? "granted" : "denied");
        answer.put("precise", granted(Manifest.permission.ACCESS_FINE_LOCATION));
        answer.put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled());
        LocationManager locations = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        answer.put("locationEnabled", locations != null && LocationManagerCompat.isLocationEnabled(locations));
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        if (power != null) {
            answer.put("powerSave", power.isPowerSaveMode());
            answer.put("ignoringBatteryOptimizations", power.isIgnoringBatteryOptimizations(context.getPackageName()));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) answer.put("locationPowerSaveMode", power.getLocationPowerSaveMode());
        }
        answer.put("androidVersion", Build.VERSION.SDK_INT);
        answer.put("maker", Build.MANUFACTURER);
        call.resolve(answer);
    }

    @PluginMethod
    public void take(PluginCall call) {
        String tripId = call.getString("tripId");
        if (tripId == null) {
            call.reject("tripId is required", "INVALID_SETTINGS");
            return;
        }
        int limit = Math.max(1, Math.min(MAX_BATCH, call.getInt("limit", MAX_BATCH)));
        JSArray positions = new JSArray();
        for (Fix fix : SqlitePositionQueue.get(getContext()).take(tripId, limit)) positions.put(toJs(fix));
        JSObject answer = new JSObject();
        answer.put("positions", positions);
        call.resolve(answer);
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        JSArray given = call.getArray("eventIds", new JSArray());
        List<String> eventIds = new ArrayList<>();
        try {
            for (Object item : given.toList()) if (item instanceof String) eventIds.add((String) item);
        } catch (JSONException broken) {
            call.reject("eventIds must be a list of strings", "INVALID_SETTINGS");
            return;
        }
        JSObject answer = new JSObject();
        answer.put("removed", SqlitePositionQueue.get(getContext()).remove(eventIds));
        call.resolve(answer);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        SqlitePositionQueue.get(getContext()).clear(call.getString("tripId"));
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    /** The phone's list of battery optimisation exceptions, where the driver chooses "Unrestricted" or "Don't optimise". */
    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
        } catch (RuntimeException missing) {
            openSettings(call);
            return;
        }
        call.resolve();
    }

    private boolean locationAllowed() {
        return granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private static JSObject toJs(Fix fix) {
        JSObject item = new JSObject();
        item.put("eventId", fix.eventId);
        item.put("recordedAt", Instant.ofEpochMilli(fix.recordedAt).toString());
        JSArray location = new JSArray();
        location.put(Double.valueOf(fix.longitude));
        location.put(Double.valueOf(fix.latitude));
        item.put("location", location);
        item.put("accuracy", fix.accuracy);
        item.put("speed", fix.speed);
        item.put("heading", fix.heading);
        item.put("mock", fix.mock);
        item.put("source", "phone_android");
        return item;
    }
}
