import { api } from '../services/api.js';

/**
 * The list endpoints return at most 100 records at a time. This follows the pages until all are read. A record
 * added by someone else between two pages moves the others down, so the last one of a page comes again on the
 * next: each record is kept once (F-52). One added meanwhile may be missing until the list is read again.
 */
export async function readAll(load) {
  const first = await load(1);
  const byId = new Map(first.items.map((item) => [item.id, item]));
  const pages = Math.ceil(first.total / first.limit);
  for (let page = 2; page <= pages && page <= 100; page += 1)
    for (const item of (await load(page)).items) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
}

export const allStops = (filters = {}) => readAll((page) => api.stops({ ...filters, page, limit: 100 }));

export const allBuses = async () => readAll((page) => api.buses({ page, limit: 100 }));

/**
 * Whether a new record can be saved for the chosen bus. Until the bus list has loaded, the choice list holds
 * only its placeholder, so the browser would refuse the form without saying why on a slow connection.
 */
export function busChoice({ data, error }, busId) {
  if (!data) return error ? 'failed' : 'loading';
  return data.some((bus) => bus.id === busId) ? 'ready' : 'choose';
}

export const optionList = (items, labelOf = (item) => item.name) =>
  items.map((item) => ({ value: item.id, label: labelOf(item) }));

/** The fields of a location form as the server wants them. */
export const toStopFields = ({ name, address, longitude, latitude, morning, evening, geofenceRadius, notes }) => ({
  ...{ name, address, morning, evening, notes },
  ...{ location: [Number(longitude), Number(latitude)], geofenceRadius: Number(geofenceRadius) },
});

export const allRoutes = (filters) => readAll((page) => api.routes({ ...filters, page, limit: 100 }));

export const stopLabel = (stop) => `${stop.name} (${stop.code})`;

/** All classes and sections of the given schools, class 9 before class 10. */
export function classChoices(schools) {
  const all = (field) =>
    [...new Set(schools.flatMap((school) => school[field]))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { classes: all('classes'), sections: all('sections') };
}

export const numberOrNull = (value) => (value === '' || value === null || value === undefined ? null : Number(value));

export const textOrNull = (value) => (typeof value === 'string' ? value.trim() || null : null);
