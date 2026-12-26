import { AppError } from '../utils/errors.js';
import * as r from './records.js';

/**
 * Fuel fill-ups and odometer readings per bus (add-fleet-compliance-operations 3.1). Implausible entries are
 * refused with the last reading: an odometer below the previous one, or more than 2,000 km since the last
 * fill-up. The measured consumption (km per litre or kWh between fill-ups) is shown next to the bus's stated
 * figure, which the analytics estimates use; each is labelled, and neither replaces the other.
 */
export const MAX_KM_BETWEEN_FILLS = 2000;
const target = (bus) => ({ type: 'bus', id: bus._id, name: `${bus.name} (${bus.registrationNumber})` });
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

/** km per unit over full fills: the distance from the first fill to the last, by the quantity after the first. */
export function measuredConsumption(fills) {
  const sorted = fills.toSorted((a, b) => a.odometerKm - b.odometerKm);
  if (sorted.length < 2) return null;
  const km = sorted.at(-1).odometerKm - sorted[0].odometerKm;
  const quantity = sorted.slice(1).reduce((sum, fill) => sum + fill.quantity, 0);
  return km > 0 && quantity > 0 ? round(km / quantity) : null;
}

export function createFuelService({ city }) {
  const toItem = (record) => ({
    id: String(record._id),
    kind: record.kind,
    date: r.day(record.date),
    odometerKm: record.odometerKm,
    quantity: record.quantity ?? null,
    cost: record.cost ?? null,
    by: record.byName ?? '',
  });

  async function busOf(actor, busId, session = null) {
    const bus = await r.load(actor.models.Bus, busId, 'bus', session);
    const activeCity = r.activeCityOf(actor, city);
    if (activeCity?.key) await r.assertSchoolInCity(actor.models, bus.schoolId, activeCity.key, session, actor);
    return bus;
  }

  async function list(actor, busId) {
    const bus = await busOf(actor, busId);
    const records = await actor.models.FuelRecord.find({ busId: bus._id }).sort({ odometerKm: -1, date: -1 }).limit(200).lean();
    const unit = bus.fuelType === 'electric' ? 'kWh' : bus.fuelType === 'cng' ? 'kg' : 'litre';
    return {
      unit,
      measuredKmPerUnit: measuredConsumption(records.filter((record) => record.kind === 'fill')),
      statedKmPerUnit: bus.kmPerUnit ?? null,
      items: records.map(toItem),
    };
  }

  async function add(actor, busId, { kind, date, odometerKm, quantity = null, cost = null }, request) {
    if (kind === 'fill' && !(quantity > 0)) throw new AppError(422, 'QUANTITY_NEEDED', 'A fill-up needs the quantity.');
    if (date > r.today(city.timeZone)) throw new AppError(422, 'FUTURE_DATE', 'A fill-up or reading cannot be in the future.');
    await r.transact(actor, request, async (session, models) => {
      const bus = await busOf(actor, busId, session);
      const [last] = await models.FuelRecord.find({ busId: bus._id }).sort({ odometerKm: -1 }).limit(1).session(session).lean();
      if (last && odometerKm < last.odometerKm)
        throw new AppError(
          422,
          'ODOMETER_LOWER',
          `The odometer cannot go back: the last reading is ${last.odometerKm} km on ${r.day(last.date)}.`,
        );
      if (kind === 'fill') {
        const [fill] = await models.FuelRecord.find({ busId: bus._id, kind: 'fill' })
          .sort({ odometerKm: -1 })
          .limit(1)
          .session(session)
          .lean();
        if (fill && odometerKm - fill.odometerKm > MAX_KM_BETWEEN_FILLS)
          throw new AppError(
            422,
            'TOO_FAR_SINCE_FILL',
            `More than ${MAX_KM_BETWEEN_FILLS} km since the last fill-up (${fill.odometerKm} km on ${r.day(fill.date)}). Check the odometer, or record the missing fill-up first.`,
          );
      }
      const [record] = await models.FuelRecord.create(
        [
          {
            ...{ busId: bus._id, kind, date: r.toDate(date), odometerKm },
            ...(kind === 'fill' && { quantity, cost }),
            ...{ byId: actor.id, byName: actor.name },
          },
        ],
        { session },
      );
      return {
        audit: {
          action: kind === 'fill' ? 'fuel.filled' : 'fuel.odometer_read',
          target: target(bus),
          changes: { date, odometerKm, ...(kind === 'fill' && { quantity, cost }), record: String(record._id) },
        },
      };
    });
    return list(actor, busId);
  }

  return { list, add };
}
