import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId, Mixed } = Schema.Types;
const sub = (fields) => new Schema(fields, { _id: false });

/**
 * One run of the route optimiser, kept as history. It holds the exact question (with the road matrix), what the
 * baseline and the optimiser answered, the checks of Node.js, and the office's decision. It changes nothing in
 * the routes by itself; only an approval does that, through the normal versions of routes and seats.
 */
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
