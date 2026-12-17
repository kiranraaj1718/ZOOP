import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import * as schemas from '../validators/schemas.js';

const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const failure = (description) => json(description, schemas.errorResponse);

/** API description built from the same list and the same rules that run the API. */
export function createOpenApiDocument(endpoints) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'accessToken', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });

  const health = (path, summary, responses) =>
    registry.registerPath({ method: 'get', path, summary, tags: ['Operations'], responses });
  health('/health', 'Is the backend running?', { 200: json('Running', schemas.livenessResponse) });
  health('/health/ready', 'Are the services it depends on available?', {
    200: json('Ready, or degraded but usable', schemas.readinessResponse),
    503: json('The database is unavailable', schemas.readinessResponse),
  });

  for (const { method, path, access, tag, summary, params, query, body, response, status = 200 } of endpoints) {
    const open = access === 'public';
    const rule = { public: 'No login needed. Send the header `X-Requested-With: bell`.', authenticated: 'Any logged-in user.' }[
      access
    ];
    registry.registerPath({
      method,
      path: path.replace(/:(\w+)/g, '{$1}'),
      tags: [tag],
      summary,
      description: rule ?? `Needs the permission \`${access}\`.`,
      security: open ? [] : [{ accessToken: [] }],
      request: { params, query, ...(body && { body: { required: true, content: { 'application/json': { schema: body } } } }) },
      responses: {
        ...(response ? { [status]: json('Success', response) } : { 204: { description: 'Success' } }),
        ...((body || query || params) && { 400: failure('The information sent is not valid') }),
        401: failure('Not logged in, or the session has ended'),
        ...(access !== 'authenticated' && { 403: failure('Not allowed') }),
        429: failure('Too many requests'),
      },
    });
  }

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'School Transport Platform API',
      version: '0.2.0',
      description: 'All times are UTC. Coordinates are [longitude, latitude].',
    },
    servers: [{ url: '/api/v1' }],
  });
}
