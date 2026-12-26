/** Words for parents' concerns, shared by the parent and the office pages. */
export const CONCERN_CATEGORY = {
  delay: 'Delay or timing',
  safety: 'Safety',
  driver: 'Driver or staff',
  route: 'Route',
  stop: 'Bus stop',
  attendance: 'Attendance record',
  other: 'Something else',
};
export const CONCERN_STATUS = {
  open: { tone: 'warn', label: 'Waiting for the office' },
  in_progress: { tone: 'neutral', label: 'Answered, being handled' },
  resolved: { tone: 'good', label: 'Resolved' },
};
