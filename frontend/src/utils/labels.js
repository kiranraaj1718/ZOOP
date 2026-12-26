import { t } from '../i18n/index.svelte.js';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Choices for a filter, made from a list of states. */
export const filterOptions = (all, states) => [
  { value: '', label: all },
  ...Object.entries(states).map(([value, { label }]) => ({ value, label })),
];
/** The label of a value, in the chosen language; the value itself when it has none. */
export const labelIn = (options, value) => {
  const label = options.find((option) => option.value === value)?.label;
  return label === undefined ? value : t(label);
};

export const USER_STATUS = {
  active: { tone: 'good', label: 'Active' },
  invited: { tone: 'warn', label: 'Not activated' },
  inactive: { tone: 'neutral', label: 'Inactive' },
};

export const EXPIRY_STATUS = {
  valid: { tone: 'good', label: 'Valid' },
  expiring: { tone: 'warn', label: 'Expires soon' },
  expired: { tone: 'bad', label: 'Expired' },
};

export const BUS_STATUS = {
  available: { tone: 'good', label: 'Available' },
  assigned: { tone: 'good', label: 'Assigned' },
  maintenance: { tone: 'warn', label: 'Under maintenance' },
  unavailable: { tone: 'warn', label: 'Temporarily unavailable' },
  inactive: { tone: 'neutral', label: 'Inactive' },
};

export const BUS_STATES = [
  { value: 'available', label: 'Available' },
  { value: 'unavailable', label: 'Temporarily unavailable' },
  { value: 'inactive', label: 'Inactive' },
];

export const VEHICLE_TYPES = [
  { value: 'bus', label: 'Bus' },
  { value: 'minibus', label: 'Minibus' },
  { value: 'van', label: 'Van' },
];

export const FUEL_TYPES = [
  { value: 'diesel', label: 'Diesel' },
  { value: 'petrol', label: 'Petrol' },
  { value: 'cng', label: 'CNG' },
  { value: 'electric', label: 'Electric' },
];

export const EMPLOYMENT_TYPES = [
  { value: 'permanent', label: 'Permanent' },
  { value: 'contract', label: 'Contract' },
  { value: 'temporary', label: 'Temporary' },
];

export const AVAILABILITY = {
  available: { tone: 'good', label: 'Available' },
  unavailable: { tone: 'warn', label: 'Not available' },
};

export const MAINTENANCE_STATUS = {
  scheduled: { tone: 'warn', label: 'Scheduled' },
  in_progress: { tone: 'warn', label: 'In progress' },
  completed: { tone: 'good', label: 'Completed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};

export const MAINTENANCE_TYPES = [
  { value: 'service', label: 'Service' },
  { value: 'repair', label: 'Repair' },
  { value: 'inspection', label: 'Inspection' },
  { value: 'tyres', label: 'Tyres' },
  { value: 'other', label: 'Other' },
];

export const STUDENT_STATUS = {
  active: { tone: 'good', label: 'Active' },
  inactive: { tone: 'neutral', label: 'Inactive' },
};

export const TRANSPORT_STATUS = {
  none: { tone: 'neutral', label: 'No transport' },
  stop_missing: { tone: 'warn', label: 'Stop missing' },
  ready: { tone: 'good', label: 'Ready' },
};

/** What a location is used for, as its symbol on a map shows it. */
export const STOP_KIND = {
  both: 'Pickup and drop-off',
  pickup: 'Pickup only',
  drop_off: 'Drop-off only',
  inactive: 'Inactive',
};
export const STOP_TYPES = [
  { value: 'pickup', label: 'Morning pickup' },
  { value: 'drop_off', label: 'Evening drop-off' },
  { value: 'both', label: 'Both' },
];

export const STOP_STATUS = {
  active: { tone: 'good', label: 'Active' },
  inactive: { tone: 'neutral', label: 'Inactive' },
};

export const SCHOOL_STATUS = STOP_STATUS;

export const IMPORT_STATUS = {
  checked: { tone: 'warn', label: 'Checked, not started' },
  running: { tone: 'warn', label: 'Running' },
  interrupted: { tone: 'bad', label: 'Interrupted' },
  completed: { tone: 'good', label: 'Completed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};

export const DOCUMENT_KINDS = {
  insurance: 'Insurance',
  fitness: 'Fitness certificate',
  registration: 'Registration',
  licence: 'Driving licence',
};

export const DIRECTION = {
  morning: { label: 'Morning', long: 'Morning pickup' },
  evening: { label: 'Evening', long: 'Evening drop-off' },
};
export const DIRECTIONS = Object.entries(DIRECTION).map(([value, { long }]) => ({ value, label: long }));
export const ROUTE_STATUS = {
  draft: { tone: 'warn', label: 'Draft' },
  published: { tone: 'good', label: 'Published' },
  inactive: { tone: 'neutral', label: 'Inactive' },
  archived: { tone: 'neutral', label: 'Archived' },
};
export const SEAT_STATE = {
  none: { tone: 'warn', label: 'No seat' },
  waiting: { tone: 'warn', label: 'Waiting list' },
  current: { tone: 'good', label: 'Has a seat' },
  upcoming: { tone: 'good', label: 'Seat begins later' },
  suspended: { tone: 'neutral', label: 'Break' },
  ended: { tone: 'neutral', label: 'Ended' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};
export const WAITING_STATE = {
  waiting: { tone: 'warn', label: 'Waiting' },
  seat_available: { tone: 'good', label: 'Seat available' },
  allocated: { tone: 'good', label: 'Allocated' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  expired: { tone: 'neutral', label: 'Expired' },
};
export const TRIP_STATUS = {
  scheduled: { tone: 'neutral', label: 'Scheduled' },
  ready: { tone: 'good', label: 'Ready' },
  in_progress: { tone: 'good', label: 'In progress' },
  interrupted: { tone: 'bad', label: 'Interrupted' },
  completed: { tone: 'neutral', label: 'Completed' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  // Abandoned and ended by an administrator: not a completed trip.
  closed: { tone: 'warn', label: 'Closed by the office' },
};
export const TRIP_STATUSES = Object.entries(TRIP_STATUS).map(([value, { label }]) => ({ value, label }));
/** How current a bus's position is. An old one is never shown as live. */
export const TRACKING_STATE = {
  not_started: { tone: 'neutral', label: 'Not started' },
  waiting: { tone: 'warn', label: 'Waiting for GPS' },
  live: { tone: 'good', label: 'Live' },
  delayed: { tone: 'warn', label: 'Update delayed' },
  gps_lost: { tone: 'bad', label: 'GPS signal lost' },
  offline: { tone: 'bad', label: 'No connection' },
  ended: { tone: 'neutral', label: 'Ended' },
};
export const POINT_STATE = {
  pending: { tone: 'neutral', label: 'Ahead' },
  arrived: { tone: 'good', label: 'At the stop' },
  departed: { tone: 'good', label: 'Left' },
  skipped: { tone: 'warn', label: 'Skipped' },
  passed: { tone: 'neutral', label: 'Passed' },
};
export const INCIDENT_TYPES = [
  { value: 'breakdown', label: 'Breakdown' },
  { value: 'accident', label: 'Accident' },
  { value: 'medical', label: 'Medical emergency' },
  { value: 'traffic', label: 'Heavy traffic' },
  { value: 'road_closed', label: 'Road closed' },
  { value: 'other', label: 'Something else' },
];
export const INCIDENT_LABEL = {
  delay: 'Delay',
  ...Object.fromEntries(INCIDENT_TYPES.map(({ value, label }) => [value, label])),
  sos: 'SOS',
  unaccounted_student: 'Child not accounted for',
  wrong_bus: 'Child on the wrong bus',
  overdue_unverified: 'Overdue trip attendance not verified',
};
/** What happened to a child without a drop-off when the office closes a trip by exception. */
export const CLOSURE_OUTCOMES = [
  { value: 'handed_to_school', label: 'Handed over at the school' },
  { value: 'collected_by_parent', label: 'Collected by a parent or guardian' },
  { value: 'recorded_in_error', label: 'Boarding was recorded by mistake' },
  { value: 'other', label: 'Something else (explain)' },
];
/** Who made an arrival estimate (Phase 9): the active ETA model, or the shared baseline when there is none. */
export const ETA_METHOD = {
  model: 'AI estimate',
  baseline: 'Timetable estimate',
};
export const ETA_QUALITY = {
  on_route: 'Estimate',
  off_route: 'Estimate, bus away from the route',
  stale: 'Estimate from an older position',
  unavailable: 'No estimate possible',
};
/** How a parent's bus is doing. None of these says anything about the child itself. */
export const CHILD_STATUS = {
  scheduled: { tone: 'neutral', label: 'Scheduled', text: 'The trip has not started yet.' },
  on_the_way: { tone: 'good', label: 'On the way', text: 'The bus is on the road. An arrival time is not known at the moment.' },
  on_time: { tone: 'good', label: 'On time', text: 'The bus is expected close to its planned time.' },
  approaching: { tone: 'good', label: 'Approaching', text: 'The bus is near.' },
  delayed: { tone: 'warn', label: 'Estimated delay', text: 'The bus is expected later than planned.' },
  arrived: { tone: 'good', label: 'Arrived at stop', text: 'The bus has reached the stop.' },
  stop_completed: { tone: 'neutral', label: 'Stop completed', text: 'The bus has finished this stop, so it is no longer shown.' },
  dropped_off: {
    tone: 'good',
    label: 'Got off the bus',
    text: 'The driver recorded that your child got off, so the bus is no longer shown.',
  },
  stop_missed: {
    tone: 'warn',
    label: 'No stop recorded',
    text: 'The bus went on without a recorded stop here. Please ask the transport office.',
  },
  gps_lost: { tone: 'bad', label: 'GPS signal lost', text: 'The bus sends no current position. Times may be wrong.' },
  offline: { tone: 'bad', label: 'Offline', text: 'There is no connection to the bus. Times may be wrong.' },
  interrupted: { tone: 'bad', label: 'Trip interrupted', text: 'The trip is interrupted. The transport office is informed.' },
  completed: { tone: 'neutral', label: 'Trip completed', text: 'The trip has ended.' },
  cancelled: { tone: 'bad', label: 'Cancelled', text: 'This trip was cancelled. Please ask the transport office.' },
  closed: {
    tone: 'warn',
    label: 'Closed by the office',
    text: 'The transport office closed this trip record. Please ask the office if you have a question.',
  },
};
export const CHILD_TRANSPORT = {
  seat: { tone: 'good', label: 'Has a seat' },
  not_used: { tone: 'neutral', label: 'Not used' },
  no_seat: { tone: 'warn', label: 'No seat yet' },
  waiting_list: { tone: 'warn', label: 'On the waiting list' },
  upcoming: { tone: 'neutral', label: 'Starts later' },
  suspended: { tone: 'neutral', label: 'Paused' },
  ended: { tone: 'neutral', label: 'Ended' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
};
/** What parents will be told from Phase 10 on. Nothing is sent yet. */
export const NOTICE_KINDS = [
  { key: 'trip_started', label: 'Trip started', text: 'The bus of your child has started.' },
  { key: 'approaching', label: 'Bus close', text: 'The bus is expected at your point in 5 minutes or less.' },
  { key: 'arrived', label: 'Bus arrived', text: 'The bus reached your stop, or the school in the morning.' },
  { key: 'delayed', label: 'Running late', text: 'The bus is predicted more than 5 minutes late at your point.' },
  { key: 'delay_recovered', label: 'Back on time', text: 'A predicted delay has gone down to 4 minutes or less.' },
  {
    key: 'stop_missed',
    label: 'Stop passed',
    text: 'The bus went past your stop without stopping; the school office is told too.',
  },
  { key: 'boarded', label: 'Boarded and got off', text: 'The driver recorded your child getting on or off, or absent.' },
  { key: 'cancelled', label: 'Trip cancelled', text: 'A trip of your child does not take place.' },
  { key: 'completed', label: 'Trip completed', text: 'The bus has ended its trip.' },
];
/** Names of the stored notification kinds, for filtering the notification history. */
export const NOTIFICATION_KIND_LABELS = {
  trip_started: 'Trip started',
  trip_completed: 'Trip completed',
  trip_cancelled: 'Trip cancelled',
  approaching: 'Bus close',
  arrived: 'Bus arrived',
  delayed: 'Running late',
  delay_recovered: 'Back on time',
  stop_missed: 'Stop passed',
  early_arrival: 'Early arrival',
  route_deviation: 'Off the route',
  unexpected_stop: 'Unexpected stop',
  boarded: 'Boarded',
  dropped_off: 'Got off',
  absent: 'Absent',
  deletion_decided: 'Deletion request decided',
  concern_answered: 'Concern answered',
  sos: 'SOS',
  accident: 'Accident',
  medical: 'Medical emergency',
  unaccounted_student: 'Child not accounted for',
  wrong_bus: 'Child on the wrong bus',
  escalation: 'Alert not answered',
  incident_family: 'Message from the school',
  gps_lost: 'GPS lost',
  gps_recovered: 'GPS back',
  location_untrusted: 'Location not trusted',
  location_trusted: 'Location trusted again',
  tracking_unreliable: 'Tracking still unreliable',
  offline: 'Phone offline',
  back_online: 'Phone back online',
  speeding: 'Over the speed limit',
  prolonged_stop: 'Long wait at a stop',
  new_device: 'Sign-in from a new device',
  storage_alert: 'Database storage',
  document_expiry: 'Document expires soon',
  no_adult: 'No adult at the stop',
  day_cancelled: 'Day cancelled',
  day_restored: 'Day runs again',
  backup_alert: 'Backup check',
  system_alert: 'System alert',
  notice_delayed: 'Running late (notice)',
  notice_early: 'Running early (notice)',
  notice_on_time: 'Back on time (notice)',
  notice_traffic: 'Heavy traffic',
  notice_breakdown: 'Vehicle breakdown',
  announcement: 'Announcement',
  running_early: 'Running early',
  early_recovered: 'Early arrival resolved',
  early_departure: 'Early departure (office)',
  notice_early_departure: 'Bus left stop early',
  departure_exception_requested: 'Early departure requested',
  overdue_unverified: 'Overdue trip attendance not verified',
  trip_overdue: 'Trip overdue for completion',
};
export const EXCEPTION_REASONS = [
  { value: 'road_closure', label: 'Road closure or hazard' },
  { value: 'office_instruction', label: 'Office instruction' },
  { value: 'other', label: 'Other (explain)' },
];
export const CONFIRM_ALL_PHRASE = 'SEND TO ALL';
export const NOTICE_MINUTES = [5, 10, 15, 20, 30];
export const NOTICE_SEND_KINDS = [
  { value: 'notice_delayed', label: 'Running late', needsMinutes: true },
  { value: 'notice_early', label: 'Running early', needsMinutes: true },
  { value: 'notice_on_time', label: 'Back on time', needsMinutes: false },
  { value: 'notice_traffic', label: 'Heavy traffic', needsMinutes: false },
  { value: 'notice_breakdown', label: 'Vehicle breakdown', needsMinutes: false },
  { value: 'announcement', label: 'Announcement', needsMinutes: false },
];
const TRIP_EVENTS = {
  ...{ planned: 'Planned', replanned: 'Planned again after a route change', ready: 'Ready', started: 'Started' },
  ...{
    interrupted: 'Interrupted',
    resumed: 'Resumed',
    completed: 'Completed',
    cancelled: 'Cancelled',
    reassigned: 'Bus or driver changed',
    closed_by_exception: 'Closed by exception: a child had no drop-off',
    closed_administratively: 'Closed by the office (abandoned trip)',
  },
};
export const tripEventLabel = (action) => TRIP_EVENTS[action] ?? action;
const EVENTS = {
  ...{ allocated: 'Seat given', reassigned: 'Moved to another seat', cancelled: 'Cancelled', suspended: 'Break entered' },
  ...{ resumed: 'Break ended', requested: 'Put on the waiting list', prioritised: 'Priority changed', expired: 'Expired' },
};
export const eventLabel = (action) => EVENTS[action] ?? action;
export const shortDays = (days) =>
  days.length === 7 ? 'Every day' : days.map((weekday) => DAY_NAMES[weekday].slice(0, 3)).join(', ') || 'No days';

const ACTIONS = {
  'auth.login': 'Login',
  'auth.logout': 'Logout',
  'auth.password_changed': 'Password changed',
  'auth.password_reset': 'New password set after a reset',
  'auth.session_ended': 'Session ended by its user',
  'auth.token_reused': 'Copied login detected',
  'auth.mfa_challenge': 'Password right, code asked',
  'auth.mfa_code': 'Wrong code at login',
  'auth.mfa_setup_started': 'Second factor set-up started',
  'auth.mfa_enabled': 'Second factor turned on',
  'auth.mfa_disabled': 'Second factor turned off',
  'auth.mfa_reset': 'Second factor reset by a Super Admin',
  'auth.mfa_recovery_used': 'Recovery code used',
  'auth.mfa_recovery_renewed': 'New recovery codes made',
  'auth.mfa_changed': 'Second factor change refused',
  'access.denied': 'Access denied',
  'profile.updated': 'Own profile changed',
  'user.created': 'Account created',
  'user.activated': 'Account activated',
  'user.updated': 'Details changed',
  'user.role_changed': 'Role or permissions changed',
  'user.children_changed': 'Children changed',
  'user.deactivated': 'Account deactivated',
  'user.reactivated': 'Account reactivated',
  'user.invited_again': 'New activation link',
  'user.password_reset_started': 'Password reset started',
  'user.sessions_ended': 'Sessions ended by an administrator',
  'role.created': 'Role created',
  'role.updated': 'Role changed',
  'role.deleted': 'Role deleted',
  'list.exported': 'List exported',
  'school.created': 'School registered',
  'school.updated': 'School changed',
  'bus.created': 'Bus added',
  'bus.updated': 'Bus changed',
  'bus.status_changed': 'Bus status changed',
  'bus.deactivated': 'Bus deactivated',
  'bus.reactivated': 'Bus reactivated',
  'bus.driver_changed': 'Bus driver changed',
  'bus.attendant_changed': 'Bus attendant changed',
  'trip.attendant_changed': 'Trip attendant changed',
  'maintenance.created': 'Maintenance added',
  'maintenance.updated': 'Maintenance changed',
  'driver.created': 'Driver added',
  'driver.updated': 'Driver changed',
  'student.created': 'Student added',
  'student.updated': 'Student changed',
  'student.deactivated': 'Student deactivated',
  'student.reactivated': 'Student reactivated',
  'student.bulk_changed': 'Students changed together',
  'student.guardians_changed': 'Guardians changed',
  'stop.created': 'Location added',
  'stop.updated': 'Location changed',
  'stop.deactivated': 'Location deactivated',
  'stop.reactivated': 'Location reactivated',
  'stop.bulk_changed': 'Locations changed together',
  'import.checked': 'Student file checked',
  'import.completed': 'Student import completed',
  'import.cancelled': 'Student import cancelled',
  'settings.updated': 'Settings changed',
  'route.created': 'Route created',
  'route.updated': 'Route renamed',
  'route.draft_saved': 'Route draft saved',
  'route.draft_discarded': 'Route draft discarded',
  'route.calculated': 'Route distances calculated',
  'route.published': 'Route published',
  'trip.ready': 'Trip made ready',
  'trip.started': 'Trip started',
  'trip.interrupted': 'Trip interrupted',
  'trip.resumed': 'Trip resumed',
  'trip.completed': 'Trip completed',
  'trip.cancelled': 'Trip cancelled',
  'trip.day_cancelled': 'Whole day cancelled',
  'attendance.kept_on_bus': 'Kept on the bus: no adult at the stop',
  'fuel.filled': 'Fuel filled',
  'fuel.odometer_read': 'Odometer reading',
  'trip.day_cancellation_undone': 'Day cancellation taken back',
  'trip.reassigned': 'Other bus or driver for a trip',
  'trip.corrected': 'Trip times corrected',
  'trip.delay_reported': 'Delay reported',
  'trip.incident_reported': 'Incident reported',
  'trip.incident_resolved': 'Incident resolved',
  'trip.sos': 'SOS sent',
  'trip.closed_by_exception': 'Trip closed by exception',
  'trip.closed_administratively': 'Abandoned trip closed by the office',
  'trip.overdue': 'Overdue trip reminder sent',
  'trip.overdue_unaccounted': 'Overdue trip: child unaccounted',
  'trip.overdue_unverified': 'Overdue trip: attendance unverified',
  'incident.acknowledged': 'Urgent alert acknowledged',
  'incident.families_told': 'Families told about an incident',
  'notice.sent': 'Notification sent to families',
  'notice.refused': 'Notification refused',
  'trip.departure_exception_requested': 'Early departure requested',
  'trip.departure_exception_decided': 'Early departure decided',
  'trip.departure_exception_granted': 'Early departure authorised',
  'trip.early_departure': 'Left pickup stop early',
  'route.version_restored': 'Earlier route version restored',
  'route.deactivated': 'Route taken out of service',
  'route.archived': 'Route archived',
  'allocation.created': 'Seat given',
  'allocation.reassigned': 'Seat changed',
  'allocation.cancelled': 'Seat cancelled',
  'allocation.suspended': 'Break of a seat entered',
  'allocation.resumed': 'Break of a seat ended',
  'allocation.refused': 'Seat refused',
  'waiting.added': 'Added to the waiting list',
  'waiting.cancelled': 'Removed from the waiting list',
  'waiting.prioritised': 'Waiting order changed',
};
export const actionLabel = (action) => ACTIONS[action] ?? action;
export const ACTION_OPTIONS = Object.entries(ACTIONS).map(([value, label]) => ({ value, label }));

export const RELATIONSHIPS = [
  { value: 'mother', label: 'Mother' },
  { value: 'father', label: 'Father' },
  { value: 'guardian', label: 'Guardian' },
];

/** Why a phone's positions are not trusted (the server's gpsTrust.js), for the office and the trip's driver. */
export const TRUST_REASON = {
  mock_location: 'The phone marks its location as simulated (mock location)',
  frozen_position: 'The same exact position repeats while the phone reports driving',
  unconfirmed: 'Waiting for clean positions before trusting them again',
};
