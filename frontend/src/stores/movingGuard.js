/**
 * Whether the bus is moving, for the driver screen (add-tamil-and-driver-mode 3.2). Moving after 10 seconds above
 * 10 km/h; still again after 10 seconds below 3 km/h. The gap and the wait stop a bus in slow traffic from switching
 * the screen back and forth. SOS and the emergency numbers are never behind this guard.
 */
export const MOVING_KMH = 10;
export const STILL_KMH = 3;
export const HOLD_MS = 10_000;

export function createMovingGuard() {
  let moving = false;
  let since = null;
  return {
    /** speed in metres a second as the phone gives it (null when unknown, read as standing); at in milliseconds. */
    update(speed, at) {
      const kmh = (speed ?? 0) * 3.6;
      const changing = moving ? kmh < STILL_KMH : kmh > MOVING_KMH;
      if (!changing) since = null;
      else {
        since ??= at;
        if (at - since >= HOLD_MS) {
          moving = !moving;
          since = null;
        }
      }
      return moving;
    },
    get moving() {
      return moving;
    },
  };
}
