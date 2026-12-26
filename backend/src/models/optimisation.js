import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId, Mixed } = Schema.Types;
const sub = (fields) => new Schema(fields, { _id: false });

/**
 * One run of the route optimiser, kept as history. It holds the exact question (with the road matrix), what the
 * baseline and the optimiser answered, the checks of Node.js, and the office's decision. It changes nothing in
 * the routes by itself; only an approval does that, through the normal versions of routes and seats.
 */
/**
 * OSRM's answer for the places of an optimisation: the school first, then its stops (optimisationMatrix.js). Kept for
 * a while so that an optimisation can still be made from real road times when OSRM does not answer, also for fewer
 * stops than were asked then. Nothing personal: places of the school and its stops, distances and times.
 */
export const roadMatrixSchema = new Schema(
  {
    /** "longitude,latitude" of the school, to find the copies of a school. */
    schoolPoint: { type: String, required: true },
    /** The matrix source's key of these points (optimisationMatrix.js): one copy per set of points. */
    key: { type: String, required: true },
    /** One node for each direction a bus can pass a stop in (the default), or one node per stop. */
    headed: { type: Boolean, required: true },
    points: { type: [[Number]], required: true },
    distanceMeters: { type: Mixed, required: true },
    durationSeconds: { type: Mixed, required: true },
    nodesOf: { type: Mixed, required: true },
    headings: { type: Mixed, default: null },
    unreachable: { type: [Number], default: [] },
    builtAt: { type: Date, required: true },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);
roadMatrixSchema.index({ schoolPoint: 1, headed: 1, builtAt: -1 });
roadMatrixSchema.index({ key: 1 });
roadMatrixSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const optimisationRunSchema = new Schema(
  {
    schoolId: { type: ObjectId, required: true },
    city: { type: String, required: true },
    direction: { type: String, enum: ['morning', 'evening'], required: true },
    status: { type: String, enum: ['running', 'completed', 'failed', 'interrupted'], required: true },
    /** What a running optimisation is doing now. */
    phase: { type: String, enum: ['matrix', 'solving', 'checking', 'drawing', null], default: null },
    /** True while it runs. The database allows one such run per environment. */
    active: { type: Boolean, default: false },
    settings: { type: Mixed, required: true },
    /** The request as sent, including the road matrix, so that the result can be reproduced and checked. */
    request: { type: Mixed, default: null },
    /** A hash of everything the request was built from, apart from the matrix. Differs when the data changed. */
    inputFingerprint: { type: String, default: null },
    vehicles: { type: Mixed, default: [] },
    result: { type: Mixed, default: null },
    error: { type: sub({ code: String, message: String }), default: null },
    timings: { type: Mixed, default: {} },
    /**
     * The traffic profile the buses were planned with (trafficProfile.js): "history" with the percent learned from
     * the school's completed trips of this direction, or "static" (OSRM's static times and each bus's own buffer).
     */
    traffic: { type: Mixed, default: null },
    /** Where the road matrix came from: OSRM now, or a stored copy of OSRM's answer when OSRM did not answer. */
    roads: { type: Mixed, default: null },
    decision: {
      type: sub({
        status: { type: String, enum: ['none', 'pending', 'approved', 'rejected', 'stale'] },
        reason: String,
        byId: ObjectId,
        byName: String,
        at: Date,
        rank: Number,
        effectiveFrom: Date,
        published: Mixed,
      }),
      default: () => ({ status: 'none' }),
    },
    startedById: ObjectId,
    startedByName: String,
    endedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw', optimisticConcurrency: false, minimize: false },
);
optimisationRunSchema.index({ schoolId: 1, direction: 1, createdAt: -1 });
optimisationRunSchema.index(
  { city: 1 },
  { name: 'one_active_optimisation', unique: true, partialFilterExpression: { active: true } },
);
