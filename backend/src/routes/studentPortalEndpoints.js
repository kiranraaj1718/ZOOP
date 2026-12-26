import { scheduleQuery, scheduleResponse, studentPortalResponse } from '../validators/familySchemas.js';
import { childHistory } from './operationEndpoints.js';
import { get } from './transportEndpoints.js';

/** Self-service routes for the logged-in student's own assigned bus, live tracking, schedule and attendance. */
export function createStudentPortalEndpoints({ family, attendance }) {
  return [
    get('/student-portal/transport', 'own.transport', 'Student', 'Own assigned bus, route and stop without live position', {
      response: studentPortalResponse,
      handler: ({ actor }) => family.studentTransport(actor),
    }),
    get('/student-portal/live', 'own.transport', 'Student', 'Own transport with live bus position where allowed', {
      response: studentPortalResponse,
      handler: ({ actor }) => family.studentTransport(actor, { location: true }),
    }),
    get('/student-portal/schedule', 'own.transport', 'Student', 'Own planned pickup and drop-off schedule', {
      ...{ query: scheduleQuery, response: scheduleResponse },
      handler: ({ actor, query }) => family.studentSchedule(actor, query),
    }),
    get('/student-portal/attendance', 'own.transport', 'Student', 'Own bus boarding and drop-off attendance records', {
      response: childHistory,
      handler: async ({ actor }) => {
        const student = await family.ownStudent(actor);
        return { items: await attendance.ofStudent(actor.models, String(student._id)) };
      },
    }),
  ];
}
