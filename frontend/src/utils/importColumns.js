/** The columns of a student CSV file, copied from the backend help so both show the same rules. */
export const COLUMNS = [
  ['student_id', false, 'Leave empty to get a new one'],
  ['admission_number', true, 'Unique at the school'],
  ['name', true, 'Full name'],
  ['class', true, 'A class of the school'],
  ['section', true, 'A section of the school'],
  ['morning_transport', true, 'yes or no'],
  ['morning_stop', false, 'Stop ID, for example STOP-001'],
  ['morning_latitude', false, 'Instead of a stop ID: the closest stop is used'],
  ['morning_longitude', false, ''],
  ['evening_transport', true, 'yes or no'],
  ['evening_stop', false, 'Stop ID'],
  ['evening_latitude', false, 'Instead of a stop ID'],
  ['evening_longitude', false, ''],
  ['guardian_emails', false, 'Email addresses of existing parent accounts, separated by ;'],
  ['guardian_relationship', false, 'mother, father or guardian'],
  ['assistance', false, 'Help needed on the bus'],
];
