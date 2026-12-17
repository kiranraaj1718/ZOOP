import { createAuthService } from './authService.js';
import { createRecordService } from './recordService.js';
import { createRoleService } from './roleService.js';
import { createUserService } from './userService.js';

/** Login, users, roles and the records behind them, ready to pass to the application. */
export function createAccountServices({ config, database }) {
  const auth = createAuthService({ config, environments: database.environments });
  return { auth, users: createUserService({ auth }), roles: createRoleService({ auth }), records: createRecordService() };
}
