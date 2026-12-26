package transport.bell.driver.tracking;

import com.getcapacitor.JSObject;

/**
 * From the location service to the page. The plugin registers itself while the page is open; without a page (the app
 * was swiped away) events go nowhere, and the positions simply wait in the queue until the trip page opens again.
 */
public final class TrackingEvents {

    public interface Listener {
        void onEvent(String name, JSObject data);
    }

    private static volatile Listener listener;

    private TrackingEvents() {}

    public static void setListener(Listener value) {
        listener = value;
    }

    public static void emit(String name, JSObject data) {
        Listener current = listener;
        if (current != null) current.onEvent(name, data);
    }
}
