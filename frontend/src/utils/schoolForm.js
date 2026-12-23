const EMPTY = {
  ...{ code: '', name: '', address: '', phone: '', transportPhone: '', email: '', status: 'active', location: ['', ''] },
  ...{ openingTime: '08:30', closingTime: '15:30', morningArrival: '08:15', eveningDeparture: '15:45' },
  ...{ operatingDays: [1, 2, 3, 4, 5], holidays: [], classes: [], sections: [] },
};

/** A school as a form needs it: lists as text, days as check boxes. */
export function toSchoolForm(school = EMPTY) {
  const { location, operatingDays, holidays, classes, sections, ...rest } = { ...EMPTY, ...school };
  return {
    ...Object.fromEntries(
      Object.keys(EMPTY)
        .filter((name) => name in rest)
        .map((name) => [name, rest[name]]),
    ),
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
export function fromSchoolForm({ longitude, latitude, days, holidays, classes, sections, ...rest }) {
  return {
    ...rest,
    location: [Number(longitude), Number(latitude)],
    operatingDays: days.flatMap((checked, day) => (checked ? [day] : [])),
    holidays: holidays.map(({ date, name }) => ({ date, name })),
    ...{ classes: list(classes), sections: list(sections) },
  };
}
