import { createAuthService } from './authService.js';
import { createDashboardService } from './dashboardService.js';
import { createDriverService } from './driverService.js';
import { createFleetService } from './fleetService.js';
import { createImportService } from './importService.js';
import { createMaintenanceService } from './maintenanceService.js';
import { createParentService } from './parentService.js';
import { createRoleService } from './roleService.js';
import { createSchoolService } from './schoolService.js';
import { createSettingsService } from './settingsService.js';
import { createStopService } from './stopService.js';
import { createStudentService } from './studentService.js';
import { createUserService } from './userService.js';

/** Everything the routes work with: accounts and the records of the transport office. */
export function createServices({ config, city, database, osrmClient, logger, importHooks }) {
  const auth = createAuthService({ config, environments: database.environments });
  const users = createUserService({ auth });
  return {
    auth,
    users,
    roles: createRoleService({ auth }),
    schools: createSchoolService({ city }),
    buses: createFleetService({ city }),
    drivers: createDriverService({ users, city }),
    maintenance: createMaintenanceService({ city }),
    students: createStudentService(),
    parents: createParentService({ auth }),
    stops: createStopService({ city, osrmClient }),
    imports: createImportService({ auth, logger, ...importHooks }),
    settings: createSettingsService(),
    dashboard: createDashboardService({ city }),
  };
}
