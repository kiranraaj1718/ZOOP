import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const options = { timestamps: true, strict: 'throw', optimisticConcurrency: true };
const DIRECTIONS = ['morning', 'evening'];
const direction = { type: String, enum: DIRECTIONS, required: true };
const ref = (model, required = true) => ({ type: ObjectId, ref: model, required, ...(!required && { default: null }) });
const text = (maxlength) => ({ type: String, trim: true, required: true, maxlength });
const optionalText = (maxlength) => ({ type: String, trim: true, maxlength, default: '' });
/** Seconds after midnight in the time zone of the school. */
const second = { type: Number, required: true, min: 0, max: 86_399 };
const guard = { type: Number, default: 0, select: false };
const sub = (fields) => new Schema(fields, { _id: false });

/** Who did what to a record, and when. Kept with the record for ever. */
const event = sub({
  at: { type: Date, required: true },
  action: { type: String, required: true },
  byId: ObjectId,
  byName: String,
  note: optionalText(300),
});

/**
 * A period in which one published version of the route is in force. It repeats what is needed to find
 * conflicts without reading the versions. Periods of a route never overlap.
 */
const period = sub({
  versionId: ref('RouteVersion'),
  number: { type: Number, required: true },
  from: { type: Date, required: true },
  /** Last day, or null while no end is known. */
  to: { type: Date, default: null },
  busId: ref('Bus'),
  driverId: ref('Driver'),
  start: second,
  end: second,
  days: [{ type: Number, min: 0, max: 6 }],
  stopIds: [ObjectId],
});

export const routeSchema = new Schema(
  {
    code: { ...text(20), uppercase: true, unique: true },
    name: text(80),
    schoolId: ref('School'),
    city: text(40),
    direction,
    status: { type: String, enum: ['draft', 'published', 'inactive', 'archived'], default: 'draft', required: true },
    /** Number of the newest version, published or not. */
    lastNumber: { type: Number, default: 0 },
    periods: [period],
    /** Raised by everything that depends on this route, so that allocations and publications wait for each other. */
    guard,
  },
  options,
);
routeSchema.index(
  { schoolId: 1, direction: 1, name: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['draft', 'published', 'inactive'] } } },
);
routeSchema.index({ status: 1, schoolId: 1, direction: 1 });
routeSchema.index({ 'periods.busId': 1 });
routeSchema.index({ 'periods.driverId': 1 });
routeSchema.index({ 'periods.stopIds': 1 });

const routeStop = sub({
  stopId: ref('Stop'),
  // Copies, so that an old version still shows what was approved after a location has changed.
  code: String,
  name: String,
  location: [Number],
  dwellSeconds: { type: Number, required: true, min: 0, max: 1800 },
});

/** Everything that was calculated from the road network, with a fingerprint of what it was calculated from. */
const calculation = sub({
  inputHash: { type: String, required: true },
  at: { type: Date, required: true },
  /** Morning: from each stop to the next point. Evening: from the point before to each stop. */
  legs: [sub({ distanceMeters: Number, drivingSeconds: Number })],
  distanceMeters: Number,
  drivingSeconds: Number,
  bufferSeconds: Number,
  dwellSeconds: Number,
  totalSeconds: Number,
  start: Number,
  end: Number,
  arrivals: [Number],
  schoolLocation: [Number],
  geometry: new Schema({ type: String, coordinates: [[Number]] }, { _id: false }),
});

export const routeVersionSchema = new Schema(
  {
    routeId: ref('Route'),
    number: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', required: true },
    /** The version this one was started from. */
    basedOn: { type: Number, default: null },
    reason: optionalText(300),
    busId: ref('Bus', false),
    driverId: ref('Driver', false),
    stops: [routeStop],
    /** Morning: arrival at the school. Evening: departure from it. */
    schoolTime: second,
    bufferPercent: { type: Number, required: true, min: 0, max: 200 },
    operatingDays: [{ type: Number, min: 0, max: 6 }],
    effectiveFrom: { type: Date, required: true },
    effectiveTo: { type: Date, default: null },
    calculation: { type: calculation, default: null },
    createdById: ObjectId,
    createdByName: String,
    publishedAt: Date,
    publishedById: ObjectId,
    publishedByName: String,
    /** State at the moment of approval, for later comparison. */
    approved: { type: sub({ students: Number, capacity: Number }), default: null },
  },
  options,
);
routeVersionSchema.index({ routeId: 1, number: 1 }, { unique: true });
// Two people cannot prepare two drafts of the same route.
routeVersionSchema.index({ routeId: 1 }, { name: 'one_draft', unique: true, partialFilterExpression: { status: 'draft' } });
routeVersionSchema.index({ publishedAt: -1 });

// A published version is history. Nothing in the application may change or delete it.
const refuse = () => {
  throw new Error('A published route version cannot be changed');
};
routeVersionSchema.pre('save', async function keepPublished() {
  if (this.isNew) return;
  const stored = await this.constructor.findById(this._id, { status: 1 }).session(this.$session()).lean();
  if (stored?.status === 'published') refuse();
});
for (const operation of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'findOneAndDelete'])
  routeVersionSchema.pre(operation, refuse);
for (const operation of ['deleteOne', 'deleteMany'])
  routeVersionSchema.pre(operation, { query: true, document: false }, function keepHistory() {
    if (this.getFilter().status !== 'draft') refuse();
  });

export const seatAllocationSchema = new Schema(
  {
    studentId: ref('Student'),
    schoolId: ref('School'),
    direction,
    routeId: ref('Route'),
    stopId: ref('Stop'),
    /** First and last day of the seat. No last day means: until further notice. */
    startDate: { type: Date, required: true },
    endDate: { type: Date, default: null },
    /** Cancelled before the first day. A seat that ended normally stays "active" and has a last day. */
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', required: true },
    /** True while there is no last day. The database allows only one such seat per student and direction. */
    open: { type: Boolean, required: true },
    /** The student does not travel on these days, but keeps the seat. */
    suspension: { type: sub({ from: Date, to: Date, reason: optionalText(200) }), default: null },
    source: { type: String, enum: ['manual', 'suggested', 'waiting_list', 'reassigned'], default: 'manual' },
    events: [event],
  },
  options,
);
seatAllocationSchema.index(
  { studentId: 1, direction: 1 },
  { name: 'one_open_seat', unique: true, partialFilterExpression: { open: true } },
);
seatAllocationSchema.index({ studentId: 1, startDate: -1 });
seatAllocationSchema.index({ routeId: 1, status: 1, startDate: 1 });
seatAllocationSchema.index({ schoolId: 1, direction: 1, status: 1 });
seatAllocationSchema.index({ stopId: 1, status: 1 });
// An open seat has no last day, and a seat with a last day is not open.
seatAllocationSchema.pre('validate', function setOpen() {
  this.open = this.status === 'active' && !this.endDate;
});

export const waitingSchema = new Schema(
  {
    studentId: ref('Student'),
    schoolId: ref('School'),
    direction,
    stopId: ref('Stop'),
    preferredRouteId: ref('Route', false),
    requestedAt: { type: Date, required: true },
    /** Higher goes first. 0 is the normal order of requests. */
    priority: { type: Number, default: 0, min: 0, max: 9 },
    priorityReason: optionalText(200),
    reason: text(200),
    /** After this day the request no longer counts. */
    expiresOn: { type: Date, default: null },
    status: { type: String, enum: ['waiting', 'allocated', 'cancelled', 'expired'], default: 'waiting', required: true },
    allocationId: ref('SeatAllocation', false),
    events: [event],
  },
  options,
);
waitingSchema.index(
  { studentId: 1, direction: 1 },
  { name: 'one_request', unique: true, partialFilterExpression: { status: 'waiting' } },
);
waitingSchema.index({ status: 1, schoolId: 1, direction: 1, priority: -1, requestedAt: 1 });
