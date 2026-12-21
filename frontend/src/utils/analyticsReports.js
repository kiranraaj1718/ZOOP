/** The same columns and rows are used on screen, in print and in each CSV download. */
export function analyticsTables(d) {
  const table = (title, headings, rows, note) => ({ title, headings, rows, note });
  const runs = d.optimisation.approved;
  return [
    table(
      'Fleet utilisation',
      ['Day', 'Buses used', 'Active fleet', 'Utilisation (%)'],
      d.daily.map((r) => [r.date, r.busesUsed, d.fleet.buses, r.utilisationPercent]),
    ),
    table(
      'Bus occupancy',
      ['Route', 'Trips', 'Average occupancy (%)'],
      d.occupancy.byRoute.map((r) => [r.route, r.trips, r.averagePercent]),
    ),
    table(
      'Route efficiency',
      ['Route', 'Trips', 'Assigned students per trip', 'Km per trip', 'Km per assigned student', 'Minutes per trip'],
      d.routeEfficiency.map((r) => [r.route, r.trips, r.averageStudents, r.averageKm, r.kmPerStudent, r.averageMinutes]),
    ),
    table(
      'Student transport attendance',
      ['Records', 'Boardings', 'Drop-offs', 'Absences'],
      [[d.attendance.records, d.attendance.boarded, d.attendance.droppedOff, d.attendance.absent]],
    ),
    table(
      'Daily completed trips',
      ['Day', 'Planned', 'Completed', 'Cancelled'],
      d.daily.map((r) => [r.date, r.planned, r.completed, r.cancelled]),
    ),
    table(
      'Delayed trips',
      ['Day', 'Completed', 'Delayed'],
      d.daily.map((r) => [r.date, r.completed, r.delayed]),
      d.trips.delayRule,
    ),
    table(
      'Average travel time',
      ['Completed trips', 'Actual minutes', 'Planned minutes'],
      [[d.travel.trips, d.travel.averageMinutes, d.travel.averagePlannedMinutes]],
    ),
    table(
      'Average student waiting time',
      ['Observed pickups', 'Estimated minutes'],
      [[d.waiting.pickups, d.waiting.averageMinutes]],
      d.waiting.note,
    ),
    table(
      'Distance travelled',
      ['Completed trips', 'Planned road km'],
      [[d.distance.completedTrips, d.distance.totalKm]],
      d.distance.note,
    ),
    table(
      'Estimated fuel consumption',
      ['Approval date', 'Direction', 'Baseline litres', 'Proposed litres'],
      runs.map((r) => [r.approvedAt.slice(0, 10), r.direction, r.fuelLitres?.baseline, r.fuelLitres?.proposal]),
      'School-wide approvals in this period. ' + d.optimisation.fuelNote,
    ),
    table(
      'Route optimisation savings',
      ['Approval date', 'Direction', 'Comparable', 'Distance saved (%)', 'Estimated litres saved'],
      runs.map((r) => [r.approvedAt.slice(0, 10), r.direction, r.fair, r.distanceSavingPercent, r.fuelSavedLitresPerTrip]),
      'School-wide approvals in this period.',
    ),
    table(
      'Driver trip activity',
      ['Driver', 'Trips', 'Completed', 'Delayed', 'Cancelled', 'Hours'],
      d.driverActivity.map((r) => [r.driver, r.trips, r.completed, r.delayed, r.cancelled, r.hours]),
    ),
    table(
      'GPS connectivity',
      ['Trips with positions', 'Accepted', 'Late', 'Duplicate', 'Rejected', 'Expected', 'Received (%)'],
      [
        [
          d.gps.tripsWithPositions,
          d.gps.accepted,
          d.gps.late,
          d.gps.duplicate,
          d.gps.rejected,
          d.gps.expectedForCompleted,
          d.gps.receivedPercent,
        ],
      ],
      d.gps.note,
    ),
    table(
      'Notification delivery',
      ['Total', 'Delivered', 'Pending', 'Disconnected', 'Read', 'Delivered (%)', 'Read (%)'],
      [
        [
          d.delivery.total,
          d.delivery.delivered,
          d.delivery.pending,
          d.delivery.notConnected,
          d.delivery.read,
          d.delivery.deliveredPercent,
          d.delivery.readPercent,
        ],
      ],
      d.delivery.note,
    ),
    table(
      'AI model performance',
      ['Version', 'Mean absolute error (s)', 'Root mean squared error (s)'],
      d.modelPerformance.map((r) => [r.version, r.mae, r.rmse]),
      'Evaluation on held-out simulated trips for each model version.',
    ),
    table(
      'ETA prediction accuracy',
      ['Method', 'Trips', 'Estimates', 'Mean absolute error (s)', 'Root mean squared error (s)'],
      (d.etaAccuracy?.byMethod ?? []).map((r) => [r.method, r.trips, r.estimates, r.maeSeconds, r.rmseSeconds]),
    ),
  ];
}

export function reportCsv(table, period) {
  function cell(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }
  return {
    fileName: table.title + ' ' + period + '.csv',
    text: [table.headings, ...table.rows].map((row) => row.map(cell).join(',')).join('\r\n'),
  };
}
