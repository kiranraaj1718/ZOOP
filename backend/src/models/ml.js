import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId, Mixed } = Schema.Types;

/**
 * A trained ETA model (Phase 9), as the AI service reports it from its files. Python writes the model files;
 * this record says which one is in use. Nothing is used live until an administrator activates it, and only a
 * model whose registered criterion was met on its held-out test days can be activated. At most one is active.
 */
export const modelVersionSchema = new Schema(
  {
    version: { type: String, required: true, unique: true, maxlength: 60 },
    kind: { type: String, enum: ['eta'], default: 'eta' },
    status: { type: String, enum: ['available', 'active', 'retired'], default: 'available' },
    simulated: { type: Boolean, required: true },
    modelSha256: { type: String, required: true },
    datasetHash: String,
    trainedAt: Date,
    criterionMet: { type: Boolean, required: true },
    /** The measures and settings exactly as the training wrote them. */
    metadata: Mixed,
    activatedAt: Date,
    activatedById: ObjectId,
    activatedByName: String,
    retiredAt: Date,
  },
  { timestamps: true, strict: 'throw', optimisticConcurrency: true },
);
modelVersionSchema.index({ kind: 1 }, { name: 'one_active', unique: true, partialFilterExpression: { status: 'active' } });
