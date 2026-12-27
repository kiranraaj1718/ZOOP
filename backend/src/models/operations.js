import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const sub = (fields) => new Schema(fields, { _id: false });

export const NOTIFICATION_KINDS = [
  'trip_started',
  'trip_completed',
  'trip_cancelled',
  'approaching',
  'arrived',
  'delayed',
  'delay_recovered',
  'stop_missed',
  'early_arrival',
  'route_deviation',
  'unexpected_stop',
  'boarded',
  'dropped_off',
  'absent',
  'deletion_decided',
  'concern_answered',
  // Safety (add-student-safety-alerts). Urgent kinds go to the school's responders and escalate.
  'sos',
  'accident',
  'medical',
  'unaccounted_student',
  'wrong_bus',
  'escalation',
  'incident_family',
  'gps_lost',
  'gps_recovered',
  // A phone's positions are not trusted (mock location, frozen position) and trusted again (gpsTrust.js).
  'location_untrusted',
  'location_trusted',
  // Tracking still unreliable after the school's thresholds, told to its responders (safetyService.js).
  'tracking_unreliable',
  'offline',
  'back_online',
  'speeding',
  'prolonged_stop',
  // Account security (harden-security-and-recovery): an office sign-in from a device not seen recently.
  'new_device',
  // Storage and backup watch (harden-security-and-recovery), for people with "system.recovery".
  'storage_alert',
  // Advance document expiry reminders to the fleet office (add-fleet-compliance-operations).
  'document_expiry',
  // A child kept on the bus because no adult was at the stop (add-fleet-compliance-operations).
  'no_adult',
  // A whole day cancelled or taken back (add-fleet-compliance-operations), one per child.
  'day_cancelled',
  'day_restored',
  'backup_alert',
  // Monitoring alerts to Super Admin (infrastructure verification D9): a service down, many errors, late GPS.
  'system_alert',
  // Manual notices from drivers and the office (add-manual-notifications).
  'notice_delayed',
  'notice_early',
  'notice_on_time',
  'notice_traffic',
  'notice_breakdown',
  'announcement',
  // Phase B: automatic early-running episodes and early pickup departures.
  'running_early',
  'early_recovered',
  'early_departure',
  'notice_early_departure',
  // Task 6.6: a driver asks the office to leave a pickup stop early.
  'departure_exception_requested',
  // Overdue running trips (add-overdue-trip-safety-alert): urgent unverified attendance, and normal reminder.
  'overdue_unverified',
  'trip_overdue',
];
export const NOTICE_KINDS = [
  'notice_delayed',
  'notice_early',
  'notice_on_time',
  'notice_traffic',
  'notice_breakdown',
  'announcement',
];
export const NOTICE_MINUTES = [5, 10, 15, 20, 30];
export const NOTICE_SCOPES = ['trip', 'route', 'bus', 'students', 'all'];
/** Kinds that need an answer from the office now. */
export const URGENT_KINDS = [
  'sos',
  'accident',
  'medical',
  'unaccounted_student',
  'wrong_bus',
  'escalation',
  'overdue_unverified',
];

/**
 * In-app notifications and their outbox in one document (Phase 10). The _id is "<event id>:<recipient>", so one
 * event gives one notification per person however often it is processed. Delivery to an open app is attempted
 * by the dispatcher with retries; the notification is in the person's history in any case.
 */
export const notificationSchema = new Schema(
  {
    _id: String,
    eventId: { type: String, required: true },
    userId: { type: ObjectId, required: true },
    kind: { type: String, enum: NOTIFICATION_KINDS, required: true },
    title: { type: String, required: true, maxlength: 120 },
    text: { type: String, default: '', maxlength: 400 },
    tripId: { type: ObjectId, default: null },
    /** The person's own children the event is about. Parents see a notification only while still linked to them. */
    studentIds: [ObjectId],
    /** When it happened, on the trip's clock (the simulated clock for simulated trips). */
    occurredAt: { type: Date, required: true },
    readAt: { type: Date, default: null },
    delivery: {
      type: sub({
        // withdrawn: not sent to the open apps, because the incident was resolved, the person may no longer see it,
        // or it can no longer be acted on (actionableUntil passed, or the request it asks about was settled).
        state: { type: String, enum: ['pending', 'delivered', 'not_connected', 'withdrawn'], default: 'pending' },
        attempts: { type: Number, default: 0 },
        nextAttemptAt: { type: Date, default: Date.now },
        deliveredAt: { type: Date, default: null },
        lastError: { type: String, default: null },
      }),
      default: () => ({}),
    },
    /** Urgent notifications are sent first and also by phone alert (FCM), and belong to an incident. */
    urgent: { type: Boolean, default: false },
    incidentId: { type: ObjectId, default: null },
    /** Who caused this notification (add-manual-notifications). Older records have neither and read as automatic. */
    source: { type: String, enum: ['automatic', 'driver', 'office'], default: 'automatic' },
    noticeId: { type: ObjectId, default: null },
    /**
     * Why these people were chosen, checked again just before every delivery (release review acceptance, 26 Dec):
     * a permission they must still hold, or one of several; a role they must still have; schools of which they must
     * still be assigned to one (people with no schools cover all, Super Admin always). Null: the per-kind rules of
     * notificationAccess.js apply (notifications stored before this field, and families).
     */
    audience: {
      type: sub({
        permission: { type: String, default: null },
        anyPermission: { type: [String], default: undefined },
        role: { type: String, default: null },
        schoolIds: { type: [ObjectId], default: undefined },
      }),
      default: null,
    },
    /** The phone alert of this notification, when one was attempted. */
    fcm: {
      type: sub({
        // queued: a retry is due; muted: the person chose not to get this kind on the phone.
        state: { type: String, enum: ['not_configured', 'no_device', 'queued', 'sent', 'failed', 'muted'] },
        at: Date,
        sent: { type: Number, default: 0 },
        failed: { type: Number, default: 0 },
        error: { type: String, default: null, maxlength: 200 },
      }),
      default: null,
    },
    /**
     * Real time after which it can no longer be acted on (an early-departure request after the stop's pickup time,
     * task 6.6 RV-3): not sent live or by phone after it, and its phone lifetime ends there. It stays in the list.
     */
    actionableUntil: { type: Date, default: null },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
notificationSchema.index({ userId: 1, occurredAt: -1 });
notificationSchema.index({ userId: 1, tripId: 1, occurredAt: -1 });
notificationSchema.index({ noticeId: 1 }, { partialFilterExpression: { noticeId: { $type: 'objectId' } } });
notificationSchema.index({ incidentId: 1 }, { partialFilterExpression: { incidentId: { $type: 'objectId' } } });
notificationSchema.index({ urgent: 1, 'delivery.state': 1, 'delivery.nextAttemptAt': 1 });
notificationSchema.index({ userId: 1, readAt: 1 });
notificationSchema.index({ 'delivery.state': 1, 'delivery.nextAttemptAt': 1 });
notificationSchema.index({ studentIds: 1 });
notificationSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/**
 * Attendance of one student on one trip (Phase 11), confirmed by the driver (or the office). A geofence never
 * confirms boarding: only a person does.
 */
const mark = sub({
  ...{ at: { type: Date, required: true }, byId: ObjectId, byName: String, source: String },
  // Drop-off only: who received the child (add-fleet-compliance-operations).
  handover: { type: String, enum: ['parent', 'authorised', 'school'] },
  receivedBy: { type: String, maxlength: 80 },
});
export const attendanceSchema = new Schema(
  {
    tripId: { type: ObjectId, required: true },
    studentId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    serviceDate: { type: Date, required: true },
    direction: { type: String, enum: ['morning', 'evening'], required: true },
    boarded: { type: mark, default: null },
    droppedOff: { type: mark, default: null },
    absent: { type: mark, default: null },
    /** No adult at the stop: the child stays on the bus, still boarded, and the office was alerted. */
    keptOnBus: { type: sub({ at: Date, byId: ObjectId, byName: String, stop: String }), default: null },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
attendanceSchema.index({ tripId: 1, studentId: 1 }, { unique: true });
attendanceSchema.index({ studentId: 1, serviceDate: -1 });
attendanceSchema.index({ schoolId: 1, serviceDate: -1 });

/**
 * A parent's notice that a child will not travel on a day (pilot readiness). One document per child and day; the
 * directions that are still announced are listed, and a cancelled notice keeps its history. It is not attendance:
 * only the driver or the office confirms absence, and a notice changes nothing on its own.
 */
export const absenceNoticeSchema = new Schema(
  {
    studentId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    /** Calendar day, stored as midnight UTC like every service date. */
    serviceDate: { type: Date, required: true },
    directions: { type: [{ type: String, enum: ['morning', 'evening'] }], default: [] },
    reason: { type: String, default: '', maxlength: 200 },
    reportedBy: { type: ObjectId, required: true },
    reportedByName: { type: String, required: true, maxlength: 100 },
    cancelledAt: { type: Date, default: null },
    /** Removed 90 days after the day it was about. */
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
absenceNoticeSchema.index({ studentId: 1, serviceDate: 1 }, { unique: true });
absenceNoticeSchema.index({ schoolId: 1, serviceDate: 1 });
absenceNoticeSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/**
 * A parent's request to delete a child's data (Phase 13). The record stays after the deletion as proof, with
 * the counts of what was removed and the check that nothing is left; it holds no personal data of the child.
 */
export const deletionRequestSchema = new Schema(
  {
    studentId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    requestedBy: { type: ObjectId, required: true },
    reason: { type: String, default: '', maxlength: 300 },
    status: { type: String, enum: ['pending', 'rejected', 'completed', 'failed'], default: 'pending' },
    /** Shown to the office while pending; removed once the deletion is done. */
    studentLabel: { type: String, default: '' },
    decidedBy: { type: ObjectId, default: null },
    decidedByName: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '', maxlength: 300 },
    removed: { type: Schema.Types.Mixed, default: null },
    kept: { type: Schema.Types.Mixed, default: null },
    verification: { type: sub({ at: Date, passed: Boolean, remaining: Schema.Types.Mixed }), default: null },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
// One waiting request per student. Default index name, so an earlier index with these keys is the same index.
deletionRequestSchema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
deletionRequestSchema.index({ status: 1, createdAt: -1 });
deletionRequestSchema.index({ requestedBy: 1, createdAt: -1 });

/**
 * A parent's concern about a child's transport, and the conversation with the office about it. Only the parent who
 * raised it and the office see it. Deleted with the child's data (Phase 13).
 */
export const CONCERN_CATEGORIES = ['delay', 'safety', 'driver', 'route', 'stop', 'attendance', 'other'];
export const CONCERN_STATUSES = ['open', 'in_progress', 'resolved'];
const concernMessage = sub({
  at: { type: Date, required: true },
  byId: { type: ObjectId, required: true },
  byName: { type: String, required: true },
  side: { type: String, enum: ['parent', 'office'], required: true },
  text: { type: String, required: true, maxlength: 2000 },
});
export const concernSchema = new Schema(
  {
    parentUserId: { type: ObjectId, required: true },
    parentName: { type: String, required: true },
    studentId: { type: ObjectId, required: true },
    schoolId: { type: ObjectId, required: true },
    category: { type: String, enum: CONCERN_CATEGORIES, required: true },
    subject: { type: String, required: true, maxlength: 120 },
    status: { type: String, enum: CONCERN_STATUSES, default: 'open' },
    messages: { type: [concernMessage], default: [] },
    resolvedAt: { type: Date, default: null },
    resolvedByName: { type: String, default: '' },
  },
  { strict: 'throw', timestamps: true },
);
concernSchema.index({ status: 1, updatedAt: -1 });
concernSchema.index({ parentUserId: 1, updatedAt: -1 });
concernSchema.index({ studentId: 1 });
concernSchema.index({ schoolId: 1, status: 1 });

/**
 * A phone or browser that can receive phone alerts through Firebase Cloud Messaging. Registered by its own user
 * only; a token that FCM reports as no longer registered is removed. Unused tokens expire after 60 days.
 */
/** Parent kinds a parent may mute for push. Safety, cancellations and absences always go (add-notification-channels). */
export const MUTABLE_KINDS = [
  'trip_started',
  'trip_completed',
  'approaching',
  'arrived',
  'delayed',
  'delay_recovered',
  'early_arrival',
  'boarded',
  'dropped_off',
  'deletion_decided',
  'concern_answered',
];

/**
 * One notification on one channel to one target (add-notification-channels): a phone (push), an email address or
 * a phone number (SMS). The _id "<notification>:<channel>:<target>" makes each delivery happen at most once.
 *
 * queued: waiting for a send or a retry. accepted: the provider took it (FCM, the mail server or the SMS provider);
 * that is not proof the person saw it. failed: refused after the last try. expired: the phone is no longer
 * registered. skipped: not sent by the person's choice (muted kind or quiet hours).
 */
export const channelDeliverySchema = new Schema(
  {
    _id: String,
    notificationId: { type: String, required: true },
    userId: { type: ObjectId, required: true },
    channel: { type: String, enum: ['push', 'email', 'sms'], required: true },
    /** The device token's id for push; for email and SMS the address is read from the account when sending. */
    deviceId: { type: ObjectId, default: null },
    /** The incident of an urgent alert: a retry stops once it is resolved, and its phone alert is then replaced. */
    incidentId: { type: ObjectId, default: null },
    state: { type: String, enum: ['queued', 'accepted', 'failed', 'expired', 'skipped'], required: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    acceptedAt: { type: Date, default: null },
    providerId: { type: String, default: null, maxlength: 200 },
    /** The provider's error code of the last refusal (FCM: UNREGISTERED, QUOTA_EXCEEDED, ...), for the delivery report. */
    providerCode: { type: String, default: null, maxlength: 60 },
    /** A browser displayed it (the service worker's signed receipt). Android shows pushes itself: not recorded there. */
    shownAt: { type: Date, default: null },
    /** The replacement "Resolved" alert was sent with the same tag (or given up: retractError says why). */
    retractedAt: { type: Date, default: null },
    /** A server is sending the replacement; a claim older than two minutes is taken over (a crash or a restart). */
    retractClaimedAt: { type: Date, default: null },
    retractAttempts: { type: Number, default: 0 },
    retractError: { type: String, default: null, maxlength: 200 },
    error: { type: String, default: null, maxlength: 200 },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
channelDeliverySchema.index({ state: 1, nextAttemptAt: 1 });
// The monitoring page's deliveries of the last 15 minutes (infrastructure verification D9).
channelDeliverySchema.index({ updatedAt: -1 });
channelDeliverySchema.index({ notificationId: 1 });
// Accepted alerts of incidents, for their replacement once the incident is resolved (channelDelivery.retractResolved).
channelDeliverySchema.index(
  { state: 1, retractedAt: 1, acceptedAt: 1 },
  { partialFilterExpression: { incidentId: { $type: 'objectId' } } },
);
channelDeliverySchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export const deviceTokenSchema = new Schema(
  {
    userId: { type: ObjectId, required: true },
    token: { type: String, required: true, maxlength: 4096 },
    platform: { type: String, enum: ['web', 'android'], required: true },
    deviceLabel: { type: String, default: '', maxlength: 60 },
    /** The sign-in the phone was registered in: ending that session (sign-out, revoked) removes the registration. */
    sessionId: { type: ObjectId, default: null },
    lastSeenAt: { type: Date, required: true },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
deviceTokenSchema.index({ token: 1 }, { unique: true });
deviceTokenSchema.index({ userId: 1 });
deviceTokenSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

/**
 * A whole day cancelled for a school or chosen routes (add-fleet-compliance-operations). It keeps the trips it
 * cancelled, so taking it back restores exactly those, until the planned start of the first.
 */
export const dayCancellationSchema = new Schema(
  {
    schoolId: { type: ObjectId, required: true, ref: 'School' },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    routeIds: { type: [ObjectId], default: [] },
    reason: { type: String, required: true, maxlength: 300 },
    trips: [sub({ tripId: { type: ObjectId, required: true }, from: String })],
    children: { type: Number, default: 0 },
    undoUntil: { type: Date, required: true },
    at: { type: Date, required: true },
    byId: ObjectId,
    byName: String,
    undoneAt: { type: Date, default: null },
    undoneById: ObjectId,
    undoneByName: String,
  },
  { versionKey: false },
);
dayCancellationSchema.index({ schoolId: 1, date: -1 });

/**
 * Manual notices sent by drivers or the office (add-manual-notifications). Each notice fans out through the
 * common Notification outbox and never delivers on its own; delivery counts are read from Notification and
 * ChannelDelivery records linked by noticeId. Kept for one year.
 */
export const noticeSchema = new Schema(
  {
    kind: { type: String, enum: NOTICE_KINDS, required: true },
    minutes: { type: Number, default: null },
    message: { type: String, default: '', maxlength: 300 },
    title: { type: String, default: '', maxlength: 120 },
    text: { type: String, default: '', maxlength: 400 },
    source: { type: String, enum: ['driver', 'office'], required: true },
    senderId: { type: ObjectId, required: true },
    senderName: { type: String, default: '', maxlength: 100 },
    requestId: { type: String, required: true, maxlength: 80 },
    schoolIds: { type: [ObjectId], default: [] },
    busId: { type: ObjectId, default: null },
    routeId: { type: ObjectId, default: null },
    tripId: { type: ObjectId, default: null },
    scope: { type: String, enum: NOTICE_SCOPES, required: true },
    studentIds: { type: [ObjectId], default: [] },
    recipients: { type: Number, default: 0 },
    alreadyTold: { type: Number, default: 0 },
    sentAt: { type: Date, default: null },
    failureReason: { type: String, default: null, maxlength: 300 },
    simulated: { type: Boolean, default: false },
    expireAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false, timestamps: true },
);
noticeSchema.index({ senderId: 1, requestId: 1 }, { unique: true });
noticeSchema.index({ tripId: 1, createdAt: -1 });
noticeSchema.index({ schoolIds: 1, createdAt: -1 });
noticeSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });
