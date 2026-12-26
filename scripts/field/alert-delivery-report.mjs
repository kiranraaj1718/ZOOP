/**
 * The delivery evidence of alerts (infrastructure verification D6, docs/field/alert-delivery-test-plan.md): for each
 * notification of a time window, or of one incident, when it was queued, accepted by FCM, shown by a browser, seen
 * in the open app or read, acknowledged and escalated. A stage without a time is printed as missing.
 *
 *   node scripts/field/alert-delivery-report.mjs --since 2026-12-26T09:00:00+05:30 [--until ...] [--incident <id>]
 *       [--environment simulation|live] [--target local|atlas] [--json]
 *
 * Read-only: it reads notifications, channelDeliveries and tripIncidents. It prints no names, addresses or tokens:
 * the notification ID, its kind and the stage times only. Simulated data is the default.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MongoClient, ObjectId } from 'mongodb';
import { assertProjectMongo, ENV_FILE, loadEnv } from '../lib/env.mjs';
import { alertStages } from '../lib/alert-delivery.mjs';

const { values } = parseArgs({
  options: {
    since: { type: 'string' },
    until: { type: 'string' },
    incident: { type: 'string' },
    environment: { type: 'string', default: 'simulation' },
    target: { type: 'string' },
    json: { type: 'boolean', default: false },
  },
});
if (!values.incident && !values.since) throw new Error('Give --since <time> or --incident <id>.');
if (values.incident && !ObjectId.isValid(values.incident)) throw new Error('--incident must be an incident ID.');
if (!['simulation', 'live'].includes(values.environment)) throw new Error('--environment must be simulation or live');

const env = existsSync(ENV_FILE) ? loadEnv() : process.env;
const target = values.target ?? env.MONGODB_TARGET ?? 'local';
const uri = target === 'atlas' ? env.MONGODB_ATLAS_URI : env.MONGODB_URI;
if (!uri) throw new Error(`There is no ${target === 'atlas' ? 'MONGODB_ATLAS_URI' : 'MONGODB_URI'} in .env or the environment.`);
if (target === 'local') assertProjectMongo(uri);
const name = values.environment === 'live' ? (env.MONGODB_DB_LIVE ?? 'bell') : (env.MONGODB_DB_SIMULATION ?? 'bell_sim');

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
try {
  await client.connect();
  const db = client.db(name);
  const filter = values.incident
    ? { incidentId: new ObjectId(values.incident) }
    : {
        createdAt: {
          $gte: new Date(values.since),
          ...(values.until && { $lte: new Date(values.until) }),
        },
      };
  const notifications = await db
    .collection('notifications')
    .find(filter, { projection: { title: 0, text: 0, studentIds: 0 } })
    .sort({ createdAt: 1 })
    .limit(500)
    .toArray();
  const ids = notifications.map((item) => item._id);
  const deliveries = await db
    .collection('channelDeliveries')
    .find({ notificationId: { $in: ids } }, { projection: { deviceId: 0, userId: 0 } })
    .toArray();
  const incidentIds = [
    ...new Set(
      notifications
        .map((item) => item.incidentId)
        .filter(Boolean)
        .map(String),
    ),
  ].map((id) => new ObjectId(id));
  const incidents = await db
    .collection('tripIncidents')
    .find({ _id: { $in: incidentIds } }, { projection: { acknowledgedAt: 1, escalations: 1, status: 1 } })
    .toArray();
  const byIncident = new Map(incidents.map((item) => [String(item._id), item]));
  const rows = notifications.map((notification) =>
    alertStages({
      notification,
      deliveries: deliveries.filter((row) => row.notificationId === notification._id),
      incident: notification.incidentId ? (byIncident.get(String(notification.incidentId)) ?? null) : null,
    }),
  );
  if (values.json) console.log(JSON.stringify({ database: name, target, rows }, null, 2));
  else {
    console.log(`${rows.length} notifications in ${name} (${target})`);
    const show = (stage) => (typeof stage === 'string' ? stage : `+${stage.afterSeconds}s`);
    for (const row of rows)
      console.log(
        [
          row.notification,
          row.kind,
          row.urgent ? 'urgent' : 'normal',
          `queued ${show(row.queued)}`,
          `accepted ${show(row.accepted)}`,
          `shown ${show(row.shown)}`,
          `seen ${show(row.seen)}`,
          `acknowledged ${show(row.acknowledged)}`,
          `escalated ${show(row.escalated)}`,
          `push ${row.push.map((push) => `${push.state}${push.providerCode ? `:${push.providerCode}` : ''}`).join(',') || 'none'}`,
        ].join(' | '),
      );
  }
} finally {
  await client.close();
}
