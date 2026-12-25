import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { missingParts, prepareDatabase } from '../../src/models/prepare.js';
import { createDatabase } from '../../src/services/database.js';
import { rolesOf } from '../../src/services/databaseAccess.js';
import { captureLogs } from '../helpers/app.js';
import { integrationConfig } from '../helpers/config.js';

let database;

beforeAll(async () => {
  database = createDatabase(integrationConfig(), captureLogs().logger);
  await database.connect();
  if (database.live.readyState !== 1)
    throw new Error('MongoDB is not running. Start it with: node scripts/services.mjs start mongo');
  if (database.live.name !== 'bell_test') throw new Error('Refusing to run: this is not the test database');
  await database.live.dropDatabase();
});

afterAll(async () => {
  if (database?.live.readyState === 1) await database.live.dropDatabase();
  await database?.close();
});

describe('MongoDB', () => {
  it('is a replica set that supports transactions', async () => {
    expect(await database.check()).toEqual({ replicaSet: expect.any(String), transactions: true });
  });

  it('undoes every change when a transaction fails', async () => {
    const Item = database.live.model('RollbackItem', new mongoose.Schema({ name: String }));
    await Item.init();
    await expect(
      database.live.transaction(async (session) => {
        await Item.create([{ name: 'a' }], { session });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await Item.countDocuments()).toBe(0);
  });

  it('never sells more seats than exist when requests arrive together', async () => {
    const Bus = database.live.model('SeatProbe', new mongoose.Schema({ capacity: Number, occupied: Number }));
    const { _id } = await Bus.create({ capacity: 10, occupied: 0 });
    const takeSeat = () =>
      database.live.transaction(async (session) => {
        const filter = { _id, $expr: mongoose.trusted({ $lt: ['$occupied', '$capacity'] }) };
        const { modifiedCount } = await Bus.updateOne(filter, { $inc: { occupied: 1 } }, { session });
        if (modifiedCount === 0) throw new Error('FULL');
      });
    const results = await Promise.allSettled(Array.from({ length: 60 }, takeSeat));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(10);
    expect(results.filter((result) => result.reason?.message === 'FULL')).toHaveLength(50);
    expect((await Bus.findById(_id)).occupied).toBe(10);
  });

  it('does not run MongoDB operators that arrive in user input', async () => {
    const User = database.live.model('FilterProbe', new mongoose.Schema({ email: String }));
    await User.create({ email: 'a@example.com' });
    await expect(User.findOne({ email: JSON.parse('{"$ne":null}') })).rejects.toThrow(/Cast to string failed/);
  });

  it('never changes a production database on its own, and says what is missing', async () => {
    await database.live.dropDatabase();
    const { logger, lines } = captureLogs();
    const production = createDatabase({ ...integrationConfig(), isProduction: true, SIMULATION_ENABLED: false }, logger);
    await production.connect();
    await expect(production.check()).rejects.toThrow();
    expect(await database.live.db.listCollections().toArray()).toEqual([]);
    expect(lines.find((line) => line.reason)?.reason).toContain('the live database is not prepared: roles');
    await production.close();
  });

  it('starts in production once somebody has prepared the database', async () => {
    const config = { ...integrationConfig(), isProduction: true, SIMULATION_ENABLED: false };
    const { models } = database.environments.live;
    await prepareDatabase(models);
    expect(await missingParts(models)).toEqual([]);
    const production = createDatabase(config, captureLogs().logger);
    await production.connect();
    expect((await production.check()).transactions).toBe(true);
    await production.close();
  });

  it('a second preparation changes no role at all, not even its update time (migration test, 25 Dec 2026)', async () => {
    const { models } = database.environments.live;
    await prepareDatabase(models);
    const before = await models.Role.find().sort({ key: 1 }).lean();
    expect(before.every((role) => role.createdAt instanceof Date && role.updatedAt instanceof Date)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await prepareDatabase(models);
    expect(await models.Role.find().sort({ key: 1 }).lean()).toEqual(before);
  });

  it('reads the roles of the database user, which holds no administrative role here', async () => {
    const { roles, admin } = await rolesOf(database.live.db);
    expect(roles.length).toBeGreaterThan(0);
    expect(admin).toEqual([]);
  });

  it('refuses for good, in production, a database user with administrative roles', async () => {
    const { logger, lines } = captureLogs();
    const refusals = [];
    const config = { ...integrationConfig(), isProduction: true, SIMULATION_ENABLED: false };
    const production = createDatabase(config, logger, {
      readRoles: async () => ({ roles: ['root'], admin: ['root'], broad: [] }),
      onRefused: (error) => refusals.push(error.message),
    });
    await production.connect();
    expect(refusals).toEqual([expect.stringContaining('administrative roles (root)')]);
    await expect(production.check()).rejects.toThrow();
    // The message names the problem, never the address or its password.
    const text = JSON.stringify(lines);
    expect(text).toContain('MongoDB connection refused');
    expect(text).not.toContain(config.MONGODB_URI);
    await production.close();
  });

  it('keeps simulated data in a different database', () => {
    expect(database.simulation.name).not.toBe(database.live.name);
  });

  it('cannot open databases that do not belong to the project', async () => {
    await expect(database.live.useDb('someone_elses').collection('x').findOne()).rejects.toThrow(/not authorized/);
  });
});
