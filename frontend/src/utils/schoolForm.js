const EMPTY = {
  ...{ code: '', name: '', address: '', phone: '', transportPhone: '', email: '', status: 'active', location: ['', ''] },
  ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
  ...{ operatingDays: [1, 2, 3, 4, 5], holidays: [], classes: [], sections: [] },
  ...{ safety: {}, responders: [], officials: [] },
};
/** The provisional defaults the owner approved (24 Dec 2026); a school may change them. No speed limit is preset. */
export const SAFETY_DEFAULTS = {
  gpsLostAfterSeconds: 120,
  offlineAfterSeconds: 300,
  escalateAfterSeconds: 120,
  untrustedEscalateAfterSeconds: 300,
  signalEscalateAfterSeconds: 600,
  overdueGraceSeconds: 1200,
  speedLimitKmh: null,
  emergencySteps: '',
  attendantRule: 'warn',
};
const minutes = (seconds) => Math.round((seconds / 60) * 10) / 10;

/** A school as a form needs it: lists as text, days as check boxes. */
export function toSchoolForm(school = EMPTY) {
  const { location, operatingDays, holidays, classes, sections, safety, responders, officials, ...rest } = {
    ...EMPTY,
    ...school,
  };
  const rules = { ...SAFETY_DEFAULTS, ...safety };
  return {
    ...Object.fromEntries(
      Object.keys(EMPTY)
        .filter((name) => name in rest)
        .map((name) => [name, rest[name]]),
    ),
    safety: {
      gpsLostMinutes: minutes(rules.gpsLostAfterSeconds),
      offlineMinutes: minutes(rules.offlineAfterSeconds),
      escalateMinutes: minutes(rules.escalateAfterSeconds),
      untrustedEscalateMinutes: minutes(rules.untrustedEscalateAfterSeconds),
      signalEscalateMinutes: minutes(rules.signalEscalateAfterSeconds),
      overdueGraceMinutes: minutes(rules.overdueGraceSeconds),
      speedLimitKmh: rules.speedLimitKmh ?? '',
      emergencySteps: rules.emergencySteps ?? '',
      attendantRule: rules.attendantRule ?? 'warn',
    },
    ...{ responders: [...responders], officials: [...officials] },
    ...{ longitude: location[0], latitude: location[1] },
    days: Array.from({ length: 7 }, (_, day) => operatingDays.includes(day)),
    holidays: holidays.map((holiday) => ({ ...holiday })),
    ...{ classes: classes.join(', '), sections: sections.join(', ') },
  };
}

const list = (text) =>
  text
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

/** The form as the server wants it. */
export function fromSchoolForm({ longitude, latitude, days, holidays, classes, sections, safety, ...rest }) {
  const seconds = (value) => Math.round(Number(value) * 60);
  return {
    ...rest,
    safety: {
      gpsLostAfterSeconds: seconds(safety.gpsLostMinutes),
      offlineAfterSeconds: seconds(safety.offlineMinutes),
      escalateAfterSeconds: seconds(safety.escalateMinutes),
      untrustedEscalateAfterSeconds: seconds(safety.untrustedEscalateMinutes),
      signalEscalateAfterSeconds: seconds(safety.signalEscalateMinutes),
      overdueGraceSeconds: seconds(safety.overdueGraceMinutes),
      speedLimitKmh: safety.speedLimitKmh === '' || safety.speedLimitKmh === null ? null : Number(safety.speedLimitKmh),
      emergencySteps: safety.emergencySteps.trim(),
      attendantRule: safety.attendantRule,
    },
    location: [Number(longitude), Number(latitude)],
    operatingDays: days.flatMap((checked, day) => (checked ? [day] : [])),
    holidays: holidays.map(({ date, name }) => ({ date, name })),
    ...{ classes: list(classes), sections: list(sections) },
  };
}
