/**
 * Pure adapters converting external public API payloads (FakerAPI, DummyJSON, NHTSA vPIC, OpenStreetMap)
 * into Bell's MongoDB schema shapes while preserving all foreign-key invariants and synthetic labelling.
 */
import { distanceMeters, isInside, offset } from './geo.mjs';

const numbered = (prefix, number, width = 4) => `${prefix}-${String(number).padStart(width, '0')}`;
const syntheticPhone = (number) => `+91 00000 ${String(number).padStart(5, '0')}`;
const roundCoords = (location) => location.map((value) => Number(value.toFixed(6)));
const cleanName = (first, last) => `${String(first ?? '').trim()} ${String(last ?? '').trim()}`.trim().slice(0, 100);
const parseAge = (person, now) => {
  if (Number.isFinite(person?.age)) return person.age;
  if (person?.birthday) {
    const born = Date.parse(person.birthday);
    if (!Number.isNaN(born)) return Math.floor((now.getTime() - born) / (365.25 * 86_400_000));
  }
  return null;
};

/** Normalises person objects from FakerAPI v2 (`firstname`/`lastname`) or DummyJSON (`firstName`/`lastName`). */
export function normaliseExternalProfiles(fakerPersons = [], dummyUsers = [], now = new Date()) {
  const fromFaker = fakerPersons.map((p, index) => ({
    name: cleanName(p.firstname, p.lastname),
    age: parseAge(p, now),
    gender: p.gender ?? 'unspecified',
    source: 'FakerAPI',
    externalId: `faker:${p.id ?? index + 1}`,
  }));
  const fromDummy = dummyUsers.map((u, index) => ({
    name: cleanName(u.firstName, u.lastName),
    age: parseAge(u, now),
    gender: u.gender ?? 'unspecified',
    source: 'DummyJSON',
    externalId: `dummyjson:${u.id ?? index + 1}`,
  }));
  return [...fromFaker, ...fromDummy].filter((p) => p.name.length >= 2);
}

/**
 * Adapts an OpenStreetMap school entry for Coimbatore with locally generated school-specific fields
 * (bell timings, operating days, holidays, classes/sections, synthetic contact details).
 */
export function adaptSchool(osmSchools = [], city, { preferredIndex = 0 } = {}) {
  const picked = osmSchools[preferredIndex] ?? null;
  const name = picked?.name ? `${picked.name} (Synthetic Demo)` : city.demoSchool.name;
  const location = picked?.location && isInside(picked.location, city.serviceArea) ? picked.location : city.demoSchool.location;
  const address = (picked?.address || `1 School Road, ${city.name}`).slice(0, 300);
  const prefix = city.key.toUpperCase().slice(0, 3);
  return {
    code: `${prefix}-DEMO`,
    name: name.slice(0, 120),
    address,
    city: city.key,
    phone: syntheticPhone(0),
    email: `office@${city.key}.example.com`,
    location: { type: 'Point', coordinates: roundCoords(location) },
    timeZone: city.timeZone,
    openingTime: '08:30',
    closingTime: '15:30',
    morningArrival: '08:15',
    eveningDeparture: '15:45',
    operatingDays: [1, 2, 3, 4, 5],
    holidays: [
      { date: '2027-01-15', name: 'Pongal' },
      { date: '2027-01-26', name: 'Republic Day' },
      { date: '2027-08-15', name: 'Independence Day' },
    ],
    classes: Array.from({ length: 12 }, (_, i) => String(i + 1)),
    sections: ['A', 'B', 'C', 'D'],
    status: 'active',
    synthetic: true,
    source: picked ? picked.provider : 'Local city configuration',
  };
}

/**
 * Builds `targetCount` road-snapped stops inside `city.serviceArea` from real OpenStreetMap bus stops first,
 * supplemented by OSRM-snapped points near real OSM Coimbatore localities if fewer than `targetCount` pass
 * spacing/drive-time rules.
 */
export async function adaptStops({
  osmStops = [],
  places = [],
  osrm,
  city,
  schoolLocation,
  random,
  targetCount = 160,
  minSpacingMeters = 300,
  maxSnapMeters = 100,
  maxDriveSeconds = 35 * 60,
}) {
  const stops = [];
  const names = new Map();
  let fromOsmStops = 0;

  const tryPlaceStop = async (candidate, label, address, { stopOrigin, noteText }) => {
    const road = await osrm.nearest(candidate);
    const location = roundCoords(road.location);
    if (road.distanceMeters > maxSnapMeters || !isInside(location, city.serviceArea)) return false;
    if (distanceMeters(location, schoolLocation) < minSpacingMeters) return false;
    if (stops.some((stop) => distanceMeters(stop.location, location) < minSpacingMeters)) return false;
    const [toSchool, fromSchool] = await Promise.all([
      osrm.route([location, schoolLocation]),
      osrm.route([schoolLocation, location]),
    ]);
    if (Math.max(toSchool.durationSeconds, fromSchool.durationSeconds) > maxDriveSeconds) return false;

    const cleanLabel = String(label || road.road || 'Stop')
      .trim()
      .slice(0, 110);
    const count = (names.get(cleanLabel) ?? 0) + 1;
    names.set(cleanLabel, count);
    stops.push({
      code: numbered('STOP', stops.length + 1, 3),
      name: (count === 1 ? cleanLabel : `${cleanLabel} (${count})`).slice(0, 120),
      address: String(address || '').slice(0, 300),
      location,
      stopOrigin,
      notes: noteText,
      simulated: true,
      synthetic: true,
    });
    return true;
  };

  for (const osmStop of osmStops) {
    if (stops.length >= targetCount) break;
    if (!isInside(osmStop.location, city.serviceArea)) continue;
    const added = await tryPlaceStop(osmStop.location, osmStop.name, osmStop.address, {
      stopOrigin: 'mapped_osm_bus_stop',
      noteText: `Mapped OpenStreetMap bus stop (${osmStop.provider ?? 'OSM highway=bus_stop'}, ODbL)`,
    });
    if (added) fromOsmStops += 1;
  }

  const PLACE_KINDS = new Set(['town', 'suburb', 'quarter', 'neighbourhood', 'village', 'hamlet', 'locality']);
  const usable = random.shuffle(
    places.filter((place) => PLACE_KINDS.has(place.kind) && isInside(place.location, city.serviceArea)),
  );
  for (let attempt = 0; stops.length < targetCount && usable.length > 0; attempt += 1) {
    if (attempt > 20_000) break;
    const place = usable[attempt % usable.length];
    const candidate = offset(place.location, random.between(0, 900), random.between(0, 2 * Math.PI));
    const road = await osrm.nearest(candidate);
    const base = road.road && road.road !== place.name ? `${road.road}, ${place.name}` : place.name;
    await tryPlaceStop(candidate, base, `${place.name}, ${city.name}`, {
      stopOrigin: 'generated_pickup_point',
      noteText: `Generated pickup point near ${place.name} (OSM places + OSRM)`,
    });
  }

  return {
    stops,
    stats: {
      total: stops.length,
      mappedOsmBusStops: fromOsmStops,
      generatedPickupPoints: stops.length - fromOsmStops,
    },
  };
}

/**
 * Adapts external synthetic person profiles into linked Student & Parent records.
 * Guarantees unique codes, reserved `example.com` emails, invalid `+91 00000` phones, and valid stop refs.
 */
export function adaptFamilies({ profiles, stops, cityKey, random, targetStudents = 1000 }) {
  const students = [];
  const parents = [];
  let cursor = 0;
  const nextProfile = () => {
    const profile = profiles[cursor % profiles.length];
    cursor += 1;
    return profile;
  };
  const weighted = stops.flatMap((stop) => Array(random.int(1, 6)).fill(stop));

  while (students.length < targetStudents) {
    const stop = random.pick(weighted);
    const children = Math.min(random.chance(0.18) ? 2 : 1, targetStudents - students.length);
    const guardians = Array.from({ length: random.chance(0.6) ? 2 : 1 }, () => {
      const number = parents.length + 1;
      const profile = nextProfile();
      const parent = {
        code: numbered('PARENT', number),
        name: profile.name,
        phone: syntheticPhone(number),
        email: `parent${number}@${cityKey}.example.com`,
        studentCodes: [],
        source: profile.source,
        simulated: true,
        synthetic: true,
      };
      parents.push(parent);
      return parent;
    });
    for (let child = 0; child < children; child += 1) {
      const code = numbered('STU', students.length + 1);
      const profile = nextProfile();
      const [morning, evening] = random.pick([...Array(17).fill([true, true]), ...Array(2).fill([true, false]), [false, true]]);
      students.push({
        code,
        name: profile.name,
        class: String(random.int(1, 12)),
        section: random.pick(['A', 'B', 'C', 'D']),
        morning: { enabled: morning, stopCode: stop.code },
        evening: { enabled: evening, stopCode: random.chance(0.94) ? stop.code : random.pick(stops).code },
        parentCodes: guardians.map((guardian) => guardian.code),
        notes: `Synthetic demo profile (${profile.source})`,
        simulated: true,
        synthetic: true,
      });
      for (const guardian of guardians) guardian.studentCodes.push(code);
    }
  }
  return { students, parents };
}

const isoDate = (random, firstYear, lastYear) =>
  `${random.int(firstYear, lastYear)}-${String(random.int(1, 12)).padStart(2, '0')}-${String(random.int(1, 28)).padStart(2, '0')}`;

/** Adapts adult external profiles (>= 23 yrs) into synthetic Driver records. */
export function adaptDrivers({ profiles, cityKey, random, count = 24 }) {
  const adults = profiles.filter((p) => p.age === null || p.age >= 23);
  const pool = adults.length > 0 ? adults : profiles;
  return Array.from({ length: count }, (_, index) => {
    const profile = pool[index % pool.length];
    return {
      code: numbered('DRIVER', index + 1, 2),
      name: profile.name,
      phone: syntheticPhone(90_000 + index + 1),
      email: `driver${index + 1}@${cityKey}.example.com`,
      licenceNumber: numbered('DEMO-LICENCE', index + 1, 2),
      licenceExpiry: isoDate(random, 2027, 2033),
      notes: `Synthetic demo profile (${profile.source})`,
      simulated: true,
      synthetic: true,
    };
  });
}

const UNSUITABLE_MODEL = /CHASSIS|INCOMPLETE|SHELL|WANDERLODGE|STREETCAR|E6\b|SPRINTER|METRIS|MINI/i;
const SCHOOL_PRIORITY =
  /SCHOOL BUS|ALL AMERICAN|SAF-T-LINER|COMMERCIAL TYPE|RE300|TYPE-[CD] ELECTRIC|TC2000|HDX2|EFX2|B12R|B8R|B7R|XCELSIOR|TOURRIDER/i;

/**
 * Selects suitable full-size school/passenger bus models from NHTSA vPIC round-robin across
 * manufacturers, excluding chassis-only, incomplete, motorhomes, streetcars and light vans.
 */
export function selectSuitableBusModels(nhtsaSpecs = []) {
  const fallback = [
    { manufacturer: 'BLUE BIRD', model: 'All American' },
    { manufacturer: 'THOMAS BUILT', model: 'SAF-T-LINER ER' },
    { manufacturer: 'BYD', model: 'Type-C Electric School Bus' },
    { manufacturer: 'VOLVO', model: 'B8R' },
    { manufacturer: 'GILLIG', model: 'School Bus' },
    { manufacturer: 'MERCEDES-BENZ', model: 'Tourrider Business' },
  ];
  const suitable = nhtsaSpecs.filter((spec) => spec.model && !UNSUITABLE_MODEL.test(spec.model));
  const pool = suitable.length > 0 ? suitable : fallback;

  // Group by manufacturer, putting dedicated school/full-size passenger models first, then round-robin.
  const queues = [...Map.groupBy(pool, (spec) => spec.manufacturer).values()].map((list) =>
    [...list].sort((a, b) => Number(SCHOOL_PRIORITY.test(b.model)) - Number(SCHOOL_PRIORITY.test(a.model))),
  );
  const ordered = [];
  for (let round = 0; queues.some((q) => q.length > round); round += 1) {
    for (const q of queues) if (q[round]) ordered.push(q[round]);
  }
  return ordered;
}

/** Adapts NHTSA vPIC bus makes & models into synthetic school Bus records with local compliance dates. */
export function adaptBuses({ nhtsaSpecs = [], random, count = 20 }) {
  const specs = selectSuitableBusModels(nhtsaSpecs);
  return Array.from({ length: count }, (_, index) => {
    const spec = specs[index % specs.length];
    const upper = `${spec.manufacturer} ${spec.model}`.toUpperCase();
    const fuelType = /ELECTRIC|\bEV\b|BYD|PB11E|PC11E|PC51E/.test(upper) ? 'electric' : index % 6 === 5 ? 'cng' : 'diesel';
    return {
      code: numbered('BUS', index + 1, 2),
      registrationNumber: numbered('TN-00-DEMO', index + 1, 2),
      manufacturer: String(spec.manufacturer).slice(0, 60),
      model: String(spec.model).slice(0, 60),
      year: 2016 + (index % 9),
      vehicleType: 'bus',
      fuelType,
      capacity: index % 2 === 0 ? 60 : 50,
      kmPerLitre: fuelType === 'electric' ? 1.8 : Number(random.between(4.5, 6.5).toFixed(1)),
      insuranceExpiry: isoDate(random, 2027, 2028),
      fitnessExpiry: isoDate(random, 2027, 2028),
      registrationExpiry: isoDate(random, 2027, 2028),
      notes: 'Synthetic fleet record (NHTSA vPIC specs)',
      simulated: true,
      synthetic: true,
    };
  });
}

/** Validates adapted documents against Mongoose schemas and checks relational integrity without writing to DB. */
export async function validateAdaptedBundle({ school, stops, students, parents, drivers, buses }, models) {
  const errors = [];
  const checkDoc = async (Model, doc, label) => {
    const instance = new Model(doc);
    try {
      await instance.validate();
    } catch (err) {
      errors.push(`${label}: ${err.message}`);
    }
  };

  await checkDoc(
    models.School,
    {
      code: school.code,
      name: school.name,
      address: school.address,
      city: school.city,
      phone: school.phone,
      email: school.email,
      location: school.location,
      timeZone: school.timeZone,
      openingTime: school.openingTime,
      closingTime: school.closingTime,
      morningArrival: school.morningArrival,
      eveningDeparture: school.eveningDeparture,
      operatingDays: school.operatingDays,
      holidays: school.holidays,
      classes: school.classes,
      sections: school.sections,
      status: school.status,
    },
    'School',
  );
  const stopCodes = new Set();
  for (const stop of stops) {
    stopCodes.add(stop.code);
    await checkDoc(
      models.Stop,
      {
        code: stop.code,
        name: stop.name,
        address: stop.address,
        city: school.city,
        schoolId: '000000000000000000000001',
        location: { type: 'Point', coordinates: stop.location },
        morning: true,
        evening: true,
        geofenceRadius: 100,
        status: 'active',
        notes: stop.notes,
      },
      `Stop ${stop.code}`,
    );
  }

  const studentMap = new Map();
  for (const student of students) {
    studentMap.set(student.code, student);
    if (student.morning.enabled && !stopCodes.has(student.morning.stopCode))
      errors.push(`Student ${student.code}: unknown morning stop ${student.morning.stopCode}`);
    if (student.evening.enabled && !stopCodes.has(student.evening.stopCode))
      errors.push(`Student ${student.code}: unknown evening stop ${student.evening.stopCode}`);
    await checkDoc(
      models.Student,
      {
        studentCode: student.code,
        admissionNumber: student.code.replace('STU', 'ADM'),
        name: student.name,
        class: student.class,
        section: student.section,
        schoolId: '000000000000000000000001',
        morning: { enabled: student.morning.enabled, stopId: student.morning.enabled ? '000000000000000000000002' : null },
        evening: { enabled: student.evening.enabled, stopId: student.evening.enabled ? '000000000000000000000002' : null },
        notes: student.notes,
      },
      `Student ${student.code}`,
    );
  }

  const parentCodes = new Set();
  for (const parent of parents) {
    parentCodes.add(parent.code);
    for (const sCode of parent.studentCodes) {
      if (!studentMap.has(sCode)) errors.push(`Parent ${parent.code}: unknown student ${sCode}`);
    }
    await checkDoc(
      models.User,
      { email: parent.email, name: parent.name, phone: parent.phone, role: 'parent', status: 'active' },
      `Parent User ${parent.code}`,
    );
  }
  for (const student of students) {
    for (const pCode of student.parentCodes) {
      if (!parentCodes.has(pCode)) errors.push(`Student ${student.code}: unknown parent ${pCode}`);
    }
  }

  for (const driver of drivers) {
    await checkDoc(
      models.User,
      { email: driver.email, name: driver.name, phone: driver.phone, role: 'driver', status: 'active' },
      `Driver User ${driver.code}`,
    );
    await checkDoc(
      models.Driver,
      {
        userId: '000000000000000000000001',
        licenceNumber: driver.licenceNumber,
        licenceExpiry: new Date(driver.licenceExpiry),
        licenceCategory: 'HMV',
        notes: driver.notes,
      },
      `Driver ${driver.code}`,
    );
  }

  for (const bus of buses) {
    await checkDoc(
      models.Bus,
      {
        code: bus.code,
        name: bus.code,
        registrationNumber: bus.registrationNumber,
        schoolId: '000000000000000000000001',
        manufacturer: bus.manufacturer,
        model: bus.model,
        year: bus.year,
        capacity: bus.capacity,
        vehicleType: bus.vehicleType,
        fuelType: bus.fuelType,
        kmPerUnit: bus.kmPerLitre,
        insuranceExpiry: new Date(bus.insuranceExpiry),
        fitnessExpiry: new Date(bus.fitnessExpiry),
        registrationExpiry: new Date(bus.registrationExpiry),
        notes: bus.notes,
      },
      `Bus ${bus.code}`,
    );
  }

  return { ok: errors.length === 0, errors };
}
