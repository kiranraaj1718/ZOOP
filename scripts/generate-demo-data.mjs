/**
 * Creates the synthetic school, stops, students, parents, drivers and buses for the configured city.
 *
 * Stops are real road positions near real localities. Every person is invented. Phone numbers start
 * with 0, which no Indian number does, and email addresses use example.com, which is reserved for examples.
 *
 * Needs OSRM: node scripts/services.mjs start osrm
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createOsrmClient } from '../backend/src/services/osrmClient.js';
import { loadEnv, selectedCity } from './lib/env.mjs';
import { distanceMeters, isInside, offset } from './lib/geo.mjs';
import { DATA, fromRoot } from './lib/paths.mjs';
import { createRandom } from './lib/random.mjs';

const SEED = 20261216;
const STOPS = 160;
const STUDENTS = 1000;
const MIN_SPACING_METERS = 300;
const MAX_FROM_PLACE_METERS = 900;
const MAX_SNAP_METERS = 100;
/** Direct drive to school without traffic. Leaves room for other stops within a 90-minute route. */
const MAX_DRIVE_SECONDS = 35 * 60;
const PLACE_KINDS = new Set(['town', 'suburb', 'quarter', 'neighbourhood', 'village', 'hamlet', 'locality']);

const FIRST_NAMES =
  'Aadhavan Aarthi Abinaya Adhira Agalya Akilan Amudhan Anbu Arivu Arul Bharathi Charulatha Deepan Devi Dharani Elango Ezhil Gayathri Gokul Harini Ilakkiya Iniyan Janani Kabilan Kavin Kayal Keerthana Kiruba Lakshana Madhan Magizhan Malar Maran Meena Mithran Mugil Nandhini Naveen Nila Nithila Oviya Pavithra Ponni Pradeep Pugazh Ragavi Rithika Sakthi Sanjana Selvi Senthil Shalini Sneha Sudar Surya Tamizh Tharani Thenmozhi Vaishnavi Varun Vetri Vidhya Vikram Yazhini Yuvan'.split(
    ' ',
  );
const INITIALS = 'ABCDEGIJKLMNPRSTVY';

const numbered = (prefix, number, width = 4) => `${prefix}-${String(number).padStart(width, '0')}`;
const invalidPhone = (number) => `+91 00000 ${String(number).padStart(5, '0')}`;
const round = (location) => location.map((value) => Number(value.toFixed(6)));

async function createStops({ city, osrm, places, random }) {
  const school = city.demoSchool.location;
  const usable = random.shuffle(
    places.filter((place) => PLACE_KINDS.has(place.kind) && isInside(place.location, city.serviceArea)),
  );
  const stops = [];
  const names = new Map();

  // Visits the localities in turn, so stops spread across the city instead of filling one area.
  for (let attempt = 0; stops.length < STOPS; attempt += 1) {
    if (attempt > 20_000) throw new Error(`Only ${stops.length} suitable stops were found in ${city.name}`);
    const place = usable[attempt % usable.length];
    const candidate = offset(place.location, random.between(0, MAX_FROM_PLACE_METERS), random.between(0, 2 * Math.PI));
    const road = await osrm.nearest(candidate);
    const location = round(road.location);
    if (road.distanceMeters > MAX_SNAP_METERS || !isInside(location, city.serviceArea)) continue;
    if (distanceMeters(location, school) < MIN_SPACING_METERS) continue;
    if (stops.some((stop) => distanceMeters(stop.location, location) < MIN_SPACING_METERS)) continue;
    const [toSchool, fromSchool] = await Promise.all([osrm.route([location, school]), osrm.route([school, location])]);
    if (Math.max(toSchool.durationSeconds, fromSchool.durationSeconds) > MAX_DRIVE_SECONDS) continue;

    const base = road.road && road.road !== place.name ? `${road.road}, ${place.name}` : place.name;
    const count = (names.get(base) ?? 0) + 1;
    names.set(base, count);
    stops.push({
      code: numbered('STOP', stops.length + 1, 3),
      name: count === 1 ? base : `${base} (${count})`,
      location,
      simulated: true,
    });
  }
  return stops;
}

/** Marks a few stops that lie on the way from a distant stop to the school, for the map preview. */
async function markSampleRoute({ stops, school, osrm }) {
  const { distanceMeters: matrix } = await osrm.table([...stops.map((stop) => stop.location), school], { timeout: 30_000 });
  const end = stops.length;
  const toSchool = stops.map((_, index) => matrix[index][end]);
  const start = toSchool.indexOf(Math.max(...toSchool));
  const onTheWay = stops
    .map((_, index) => index)
    .filter((index) => index !== start && matrix[start][index] + toSchool[index] < toSchool[start] * 1.12)
    .sort((a, b) => toSchool[b] - toSchool[a]);
  const step = Math.max(1, onTheWay.length / 8);
  const chosen = [start, ...Array.from({ length: Math.min(8, onTheWay.length) }, (_, i) => onTheWay[Math.floor(i * step)])];
  chosen.forEach((index, order) => (stops[index].sampleRouteOrder = order + 1));
}

function createFamilies({ stops, random }) {
  const students = [];
  const parents = [];
  const personName = () => `${random.pick(FIRST_NAMES)} ${random.pick(INITIALS)}`;
  // Some stops are busier than others.
  const weighted = stops.flatMap((stop) => Array(random.int(1, 6)).fill(stop));

  while (students.length < STUDENTS) {
    const stop = random.pick(weighted);
    const children = Math.min(random.chance(0.18) ? 2 : 1, STUDENTS - students.length);
    const guardians = Array.from({ length: random.chance(0.6) ? 2 : 1 }, () => {
      const number = parents.length + 1;
      const parent = {
        code: numbered('PARENT', number),
        name: personName(),
        phone: invalidPhone(number),
        email: `parent${number}@example.com`,
        studentCodes: [],
        simulated: true,
      };
      parents.push(parent);
      return parent;
    });
    for (let child = 0; child < children; child += 1) {
      const code = numbered('STU', students.length + 1);
      const [morning, evening] = random.pick([...Array(17).fill([true, true]), ...Array(2).fill([true, false]), [false, true]]);
      students.push({
        code,
        name: personName(),
        class: String(random.int(1, 12)),
        section: random.pick(['A', 'B', 'C', 'D']),
        morning: { enabled: morning, stopCode: stop.code },
        evening: { enabled: evening, stopCode: random.chance(0.94) ? stop.code : random.pick(stops).code },
        parentCodes: guardians.map((guardian) => guardian.code),
        simulated: true,
      });
      for (const guardian of guardians) guardian.studentCodes.push(code);
    }
  }
  return { students, parents };
}

const isoDate = (random, firstYear, lastYear) =>
  `${random.int(firstYear, lastYear)}-${String(random.int(1, 12)).padStart(2, '0')}-${String(random.int(1, 28)).padStart(2, '0')}`;

const createDrivers = (random) =>
  Array.from({ length: 24 }, (_, index) => ({
    code: numbered('DRIVER', index + 1, 2),
    name: `${random.pick(FIRST_NAMES)} ${random.pick(INITIALS)}`,
    phone: invalidPhone(90_000 + index + 1),
    email: `driver${index + 1}@example.com`,
    licenceNumber: numbered('DEMO-LICENCE', index + 1, 2),
    licenceExpiry: isoDate(random, 2027, 2033),
    simulated: true,
  }));

const createBuses = (random) =>
  Array.from({ length: 20 }, (_, index) => ({
    code: numbered('BUS', index + 1, 2),
    registrationNumber: numbered('TN-00-DEMO', index + 1, 2),
    capacity: index % 2 === 0 ? 60 : 50,
    kmPerLitre: Number(random.between(4.5, 6.5).toFixed(1)),
    insuranceExpiry: isoDate(random, 2027, 2028),
    fitnessExpiry: isoDate(random, 2027, 2028),
    simulated: true,
  }));

export async function generateDemoData(city, osrmUrl) {
  const osrm = createOsrmClient({ baseUrl: osrmUrl });
  const { places } = JSON.parse(await readFile(path.join(DATA, 'maps', city.key, 'places.json'), 'utf8'));
  const random = createRandom(SEED);

  const stops = await createStops({ city, osrm, places, random });
  await markSampleRoute({ stops, school: city.demoSchool.location, osrm });
  const { students, parents } = createFamilies({ stops, random });
  const files = { stops, students, parents, drivers: createDrivers(random), buses: createBuses(random) };

  const dir = fromRoot('data', 'demo', city.key);
  await mkdir(dir, { recursive: true });
  for (const [name, records] of Object.entries(files)) {
    // One record per line keeps the files small and easy to compare.
    await writeFile(path.join(dir, `${name}.json`), `[\n${records.map((record) => JSON.stringify(record)).join(',\n')}\n]\n`);
  }
  return files;
}

if (import.meta.main) {
  try {
    const env = loadEnv();
    const city = selectedCity(env);
    const files = await generateDemoData(city, env.OSRM_URL);
    console.log(`Synthetic data for ${city.name} saved in data/demo/${city.key}:`);
    for (const [name, records] of Object.entries(files)) console.log(`  ${name}: ${records.length}`);
  } catch (error) {
    console.error(
      error.code === 'SERVICE_UNAVAILABLE'
        ? 'Road routing is not running. Start it with: node scripts/services.mjs start osrm'
        : error,
    );
    process.exitCode = 1;
  }
}
