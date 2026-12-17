export const USER_STATUS = {
  active: { tone: 'good', label: 'Active' },
  invited: { tone: 'warn', label: 'Not activated' },
  inactive: { tone: 'neutral', label: 'Inactive' },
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
};
export const actionLabel = (action) => ACTIONS[action] ?? action;
export const ACTION_OPTIONS = Object.entries(ACTIONS).map(([value, label]) => ({ value, label }));

export const RELATIONSHIPS = [
  { value: 'mother', label: 'Mother' },
  { value: 'father', label: 'Father' },
  { value: 'guardian', label: 'Guardian' },
];
