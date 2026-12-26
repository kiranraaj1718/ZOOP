import { createAllocationService } from './allocationService.js';
import { createAuthService } from './authService.js';
import { createMfaService } from './mfaService.js';
import { createEtaModelService } from './etaModelService.js';
import { createDashboardService } from './dashboardService.js';
import { createDriverService } from './driverService.js';
import { createLatestPositionCache } from './latestPositionCache.js';
import { createFamilyService } from './familyService.js';
import { createAbsenceService } from './absenceService.js';
import { createSimulationService } from '../simulation/runner.js';
import { createFleetService } from './fleetService.js';
import { createImportService } from './importService.js';
import { createMaintenanceService } from './maintenanceService.js';
import { createFuelService } from './fuelService.js';
import { createOptimisationService } from './optimisationService.js';
import { createParentService } from './parentService.js';
import { createRoleService } from './roleService.js';
import { createRouteService } from './routeService.js';
import { createSchoolService } from './schoolService.js';
import { createSettingsService } from './settingsService.js';
import { createStopService } from './stopService.js';
import { createStudentService } from './studentService.js';
import { createSuggestionService } from './suggestionService.js';
import { createAnalyticsService } from './analyticsService.js';
import { createWeatherService } from './weatherService.js';
import { createGeocodingService } from './geocodingService.js';
import { createTrafficService } from './trafficService.js';
import { createAttendanceService } from './attendanceService.js';
import { createFcmService, readServiceAccount } from './fcmService.js';
import { createPushClientService } from './pushClientService.js';
import { createMailService } from './mailService.js';
import { createSmsService } from './smsService.js';
import { createNotificationService } from './notificationService.js';
import { createNoticeService } from './noticeService.js';
import { createRecoveryService } from './recoveryService.js';
import { createComplianceService } from './complianceService.js';
import { createDayCancellation } from './dayCancellation.js';
import { createAttendantService } from './attendantService.js';
import { createHealthHistory } from './healthHistory.js';
import { createSafetyService } from './safetyService.js';
import { createPrivacyService } from './privacyService.js';
import { createPrivacyNoticeService } from './privacyNoticeService.js';
import { createConcernService } from './concernService.js';
import { createTrackService } from './trackService.js';
import { createMetrics, withGpsMetrics } from './metrics.js';
import { alertThresholdsOf, createMonitoring } from './monitoringService.js';
import { createTripService } from './tripService.js';
import { createUserService } from './userService.js';
import { createWaitingListService } from './waitingListService.js';

/** Everything the routes work with: accounts and the records of the transport office. */
export function createServices({
  config,
  city,
  database,
  osrmClient,
  aiClient,
  logger,
  importHooks,
  simulatorOptions,
  cache = null,
  /** Tests give a fake mail server here. */
  mail: givenMail = null,
}) {
  // The second factor needs the auth service (passwords, sessions) and the login needs it back: wired lazily.
  let mfa = null;
  const privacyNotices = createPrivacyNoticeService({ city });
  // Email and SMS (add-notification-channels): off until configured; no provider is part of the project.
  const mail =
    givenMail ??
    createMailService({
      ...{ host: config.SMTP_HOST, port: config.SMTP_PORT, user: config.SMTP_USER, password: config.SMTP_PASSWORD },
      ...{ from: config.MAIL_FROM, logger },
    });
  const auth = createAuthService({
    config,
    environments: database.environments,
    mfa: () => mfa,
    privacyNotices: () => privacyNotices,
    mail,
  });
  mfa = createMfaService({ config, auth });
  const users = createUserService({
    ...{ auth, city, mfa },
    features: { notices: config.NOTICES_ENABLED === true, pickupWaiting: config.PICKUP_WAITING === true },
  });
  const notifications = createNotificationService({ logger, savedPushChoices: config.SAVED_PUSH_CHOICES ?? 'honour' });
  const notices = createNoticeService({
    notifications,
    city,
    enabled: config.NOTICES_ENABLED === true,
    savedPushChoices: config.SAVED_PUSH_CHOICES ?? 'honour',
  });
  // Phone alerts (FCM) and urgent safety alerts (add-student-safety-alerts). Without a key FCM is "not configured".
  const fcm = createFcmService({ serviceAccount: readServiceAccount(config.FCM_SERVICE_ACCOUNT_JSON), logger });
  const sms = createSmsService({ enabled: config.SMS_ENABLED, url: config.SMS_API_URL, apiKey: config.SMS_API_KEY });
  const channels = { push: fcm, email: mail, sms };
  // Browsers' web configuration and the service worker's display receipts (infrastructure verification D5, D6).
  const pushClients = createPushClientService({ config, fcm, environments: database?.environments ?? {} });
  const safety = createSafetyService({ notifications, logger });
  const latestPositions = createLatestPositionCache(cache);
  const pickupWaiting = config.PICKUP_WAITING === true;
  const trips = createTripService({ city, osrmClient, notifications, latestPositions, safety, pickupWaiting });
  // A published or withdrawn route changes the trips of today and the next days.
  const etaModels = createEtaModelService({ aiClient, logger });
  // Requests, GPS answers and process measurements for the monitoring page (infrastructure verification D9).
  const metrics = config.METRICS_ENABLED === false ? null : createMetrics();
  const tracking = withGpsMetrics(
    createTrackService({ osrmClient, trips, etaModels, city, notifications, latestPositions, pickupWaiting }),
    metrics,
  );
  const routes = createRouteService({ city, osrmClient, onChange: () => trips.forgetPlans() });
  const family = createFamilyService({ city, trips, latestPositions });
  const absence = createAbsenceService({ family, city });
  const settingModel = database?.environments?.live?.models?.Setting ?? null;
  const slugOf = (target) =>
    String(target?.key ?? target?.name ?? 'city')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
  const makeQuotaStore = (target) => {
    if (!settingModel) return null;
    const quotaKey = `traffic_quota:${slugOf(target)}`;
    return {
      async read(day) {
        const doc = await settingModel.findOne({ key: quotaKey }).lean();
        return doc?.value?.day === day && typeof doc.value.used === 'number' ? doc.value.used : null;
      },
      async increment(day, count) {
        const doc = await settingModel
          .findOneAndUpdate(
            { key: quotaKey },
            [
              {
                $set: {
                  value: {
                    day,
                    used: {
                      $cond: [{ $eq: ['$value.day', day] }, { $add: [{ $ifNull: ['$value.used', 0] }, count] }, count],
                    },
                  },
                },
              },
            ],
            { upsert: true, returnDocument: 'after' },
          )
          .lean();
        return doc?.value?.used ?? count;
      },
      async write(day, used) {
        await settingModel.findOneAndUpdate(
          { key: quotaKey },
          [
            {
              $set: {
                value: {
                  day,
                  used: {
                    $cond: [{ $eq: ['$value.day', day] }, { $max: [{ $ifNull: ['$value.used', 0] }, used] }, used],
                  },
                },
              },
            },
          ],
          { upsert: true },
        );
      },
    };
  };
  const quotaStore = makeQuotaStore(city);
  const recovery = createRecoveryService({ config, database, notifications, logger });
  const monitoring = metrics
    ? createMonitoring({
        ...{ database, metrics, recovery, fcm, notifications, logger },
        thresholds: alertThresholdsOf(config),
        alertsEnabled: config.ALERT_RULES_ENABLED !== false,
        simulationEnabled: Boolean(config.SIMULATION_ENABLED),
      })
    : null;
  return {
    metrics,
    monitoring,
    auth,
    mfa,
    users,
    roles: createRoleService({ auth }),
    schools: createSchoolService({ city }),
    buses: createFleetService({ city }),
    drivers: createDriverService({ users, city }),
    maintenance: createMaintenanceService({ city }),
    fuel: createFuelService({ city }),
    students: createStudentService({ city }),
    parents: createParentService({ auth, city }),
    stops: createStopService({ city, osrmClient }),
    routes,
    allocations: createAllocationService({ city, routes }),
    suggestions: createSuggestionService({ city, osrmClient, routes }),
    waitingList: createWaitingListService({ city, routes }),
    imports: createImportService({ auth, city, logger, ...importHooks }),
    settings: createSettingsService(),
    dashboard: createDashboardService({ city }),
    trips,
    days: createDayCancellation({ trips, notifications, city }),
    attendants: createAttendantService({ city }),
    tracking,
    simulator: createSimulationService({ city, trips, tracking, logger, pickupWaiting, ...simulatorOptions }),
    family,
    optimisation: createOptimisationService({ city, routes, osrmClient, aiClient, logger }),
    etaModels,
    notifications,
    notices,
    fcm,
    pushClients,
    mail,
    channels,
    safety,
    recovery,
    compliance: createComplianceService({ notifications, logger, timeZone: city.timeZone }),
    healthHistory: createHealthHistory({ database, days: config.HEALTH_HISTORY_DAYS ?? 7 }),
    attendance: createAttendanceService({ notifications, cardSecret: config.JWT_SECRET, city, absence, safety }),
    absence,
    privacy: createPrivacyService({ family, notifications, city }),
    privacyNotices,
    concerns: createConcernService({ family, notifications, city }),
    analytics: createAnalyticsService({ etaModels, city }),
    weather: createWeatherService({ city, enabled: config.WEATHER_ENABLED, cache, logger }),
    geocoding: createGeocodingService({ city, enabled: config.GEOCODING_ENABLED, logger }),
    traffic: createTrafficService({
      city,
      apiKey: config.TOMTOM_API_KEY ?? null,
      cache,
      quotaStore,
      quotaStoreFor: makeQuotaStore,
      logger,
    }),
  };
}
