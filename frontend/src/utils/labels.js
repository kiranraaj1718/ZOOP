export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Choices for a filter, made from a list of states. */
export const filterOptions = (all, states) => [
  { value: '', label: all },
  ...Object.entries(states).map(([value, { label }]) => ({ value, label })),
];
export const labelIn = (options, value) => options.find((option) => option.value === value)?.label ?? value;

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

const ACTIONS = {
  'auth.login': 'Login',
  'auth.logout': 'Logout',
  'auth.password_changed': 'Password changed',
  'auth.password_reset': 'New password set after a reset',
  'auth.session_ended': 'Session ended by its user',
  'auth.token_reused': 'Copied login detected',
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
};
export const actionLabel = (action) => ACTIONS[action] ?? action;
export const ACTION_OPTIONS = Object.entries(ACTIONS).map(([value, label]) => ({ value, label }));

export const RELATIONSHIPS = [
  { value: 'mother', label: 'Mother' },
  { value: 'father', label: 'Father' },
  { value: 'guardian', label: 'Guardian' },
];
