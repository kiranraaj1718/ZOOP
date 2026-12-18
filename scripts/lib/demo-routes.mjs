/** Locations that are used in one direction only, by their place in the list. */
export const ONE_WAY = { 20: 'morning', 60: 'morning', 40: 'evening', 80: 'evening' };
export const BUFFER_PERCENT = 25;
export const DWELL_SECONDS = 45;
const DIRECTIONS = ['morning', 'evening'];
/** Buses 1 to 14 have a driver. The last two make a second trip. */
const BUSES = 14;
const SECOND_TRIPS = [13, 14];
/** The first routes get more students than seats, so that there is a waiting list. */
const OVERFULL = 3;
const LONGEST_SECONDS = 80 * 60;

const toRoad = ({ distanceMeters, durationSeconds }) => ({
  distanceMeters: Math.round(distanceMeters * 10) / 10,
  drivingSeconds: Math.round(durationSeconds * 10) / 10,
});

/** Road distances between the points, with the shape of the way. */
async function drive(osrm, direction, stops, school) {
  const points = stops.map((stop) => stop.location);
  const road = await osrm.route(direction === 'morning' ? [...points, school] : [school, ...points]);
  return { stops: stops.map((stop) => stop.code), legs: road.legs.map(toRoad), geometry: road.geometry };
}

/**
 * The simple baseline from docs/04, section 2.4: locations are sorted by compass direction around the school,
 * buses are filled one after another, and each bus always drives to the nearest remaining location.
 */
async function sequence(osrm, direction, stops, school) {
  const { distanceMeters } = await osrm.table([school, ...stops.map((stop) => stop.location)]);
  const left = new Set(stops.map((_, index) => index + 1));
  const closest = (from) => [...left].sort((a, b) => distanceMeters[from][a] - distanceMeters[from][b])[0];
  // In the morning the bus starts at the furthest location, in the evening at the school.
  let at = direction === 'morning' ? [...left].sort((a, b) => distanceMeters[b][0] - distanceMeters[a][0])[0] : closest(0);
  const order = [];
  while (at !== undefined) {
    order.push(stops[at - 1]);
    left.delete(at);
    at = left.size > 0 ? closest(at) : undefined;
  }
  return order;
}

/** With the time for traffic and for getting on and off. */
const durationOf = ({ stops, legs }) =>
  legs.reduce((sum, leg) => sum + leg.drivingSeconds * (1 + BUFFER_PERCENT / 100), 0) + stops.length * DWELL_SECONDS;

const bearing = ([x0, y0], [x1, y1]) => Math.atan2((x1 - x0) * Math.cos((y0 * Math.PI) / 180), y1 - y0);
const inMinutes = (seconds) => Math.floor(seconds / 300) * 300;
const upToMinutes = (seconds) => Math.ceil(seconds / 300) * 300;
/** Time a bus or driver needs between two trips, as in the settings. */
const TURNAROUND_SECONDS = 10 * 60;

export async function planDemoRoutes({ osrm, school, stops, students, buses }) {
  const routes = [];
  for (const direction of DIRECTIONS) {
    const demand = Map.groupBy(
      students.filter((student) => student[direction].enabled),
      (student) => student[direction].stopCode,
    );
    const usable = stops
      .filter((stop, index) => (ONE_WAY[index] ?? direction) === direction && demand.has(stop.code))
      .sort((a, b) => bearing(school, a.location) - bearing(school, b.location));
    const trips = [...Array(BUSES).keys()].map((index) => index + 1);
    for (const bus of [...trips, ...SECOND_TRIPS]) {
      const number = routes.filter((route) => route.direction === direction).length + 1;
      const { capacity } = buses[bus - 1];
      const target = number <= OVERFULL ? capacity + 8 : capacity * 0.85;
      const group = [];
      for (let count = 0; usable.length > 0 && count < target; count += demand.get(group.at(-1).code).length)
        group.push(usable.shift());
      if (group.length === 0) break;
      let order = await sequence(osrm, direction, group, school);
      let main = await drive(osrm, direction, order, school);
      // Too long for children: the next bus takes over the last locations.
      while (durationOf(main) > LONGEST_SECONDS && group.length > 1) {
        usable.unshift(group.pop());
        order = await sequence(osrm, direction, group, school);
        main = await drive(osrm, direction, order, school);
      }
      const area = (direction === 'morning' ? order[0] : order.at(-1)).name.split(/[,(-]/)[0].trim();
      const route = { direction, number, busCode: buses[bus - 1].code, name: `${number} ${area}`, ...main };

      const usual = direction === 'morning' ? 8 * 3600 + 15 * 60 : 15 * 3600 + 45 * 60;
      const first = routes.find((other) => other.direction === direction && other.busCode === route.busCode);
      // The second trip of a bus is an earlier one in the morning and a later one in the evening. In between,
      // the bus needs the turnaround and the drive from where one trip ends to where the other starts.
      if (!first) route.schoolTime = usual;
      else {
        const [from, to] = direction === 'morning' ? [school, first.firstPlace] : [first.lastPlace, school];
        const between = (await osrm.route([from, to])).legs[0].durationSeconds * (1 + BUFFER_PERCENT / 100);
        const gap = TURNAROUND_SECONDS + between;
        if (direction === 'morning') route.schoolTime = inMinutes(usual - first.seconds - gap);
        else route.schoolTime = upToMinutes(usual + first.seconds + gap);
      }
      route.firstPlace = order[0].location;
      route.lastPlace = order.at(-1).location;
      route.seconds = Math.round(durationOf(main));

      if (direction === 'morning' && number === 1)
        // An earlier version with the first two locations in the other order.
        route.earlier = await drive(osrm, direction, [order[1], order[0], ...order.slice(2)], school);
      if (direction === 'morning' && number === 4 && usable.length > 0)
        // A draft that would also serve the next location.
        route.draft = await drive(osrm, direction, await sequence(osrm, direction, [...group, usable[0]], school), school);
      routes.push(route);
    }
  }
  // Only needed while planning.
  return routes.map(({ firstPlace: _first, lastPlace: _last, ...route }) => route);
}
