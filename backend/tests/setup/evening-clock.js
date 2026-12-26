/**
 * The tests time schools, routes and trips around the present moment in Kolkata (helpers/trips.js), up to two hours
 * ahead, and a route must fit into one day. Late in the evening there is no room left: CI on 26 Dec 2026 refused
 * routes at 23:43 in Kolkata ("does not fit into one day", "bus busy"), and at 23:29 two routes got the same start.
 *
 * From 20:00 in Kolkata each test file therefore sees a clock 10 hours ahead, 06:00 to 10:00 the next morning. Only
 * Date is moved, by a fixed amount, and it keeps the real pace: timers, sockets and the database work as usual, and
 * since the clock moves forward, MongoDB's TTL clean-up (on the server's real clock) never removes a record early.
 */
const RealDate = globalThis.Date;
const OFFSET_MS = 10 * 3600 * 1000;
const FROM_HOUR = 20;

const kolkataHour = () =>
  Number(new RealDate().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }));

if (!RealDate.bellEveningClock && kolkataHour() >= FROM_HOUR) {
  // Named Date: Mongoose knows a schema type by its name.
  const MorningDate = class Date extends RealDate {
    static bellEveningClock = true;

    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + OFFSET_MS);
      else super(...args);
    }

    static now() {
      return RealDate.now() + OFFSET_MS;
    }

    // Dates made by Node itself (file times, for example) are still dates.
    static [Symbol.hasInstance](value) {
      return value instanceof RealDate;
    }
  };
  globalThis.Date = MorningDate;
}
