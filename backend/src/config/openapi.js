import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import * as schemas from '../validators/schemas.js';

const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const csv = { 'text/csv': { schema: { type: 'string' } } };
const failure = (description) => json(description, schemas.errorResponse);

/** API description built from the same list and the same rules that run the API. */
export function createOpenApiDocument(endpoints) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'accessToken', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });

  const health = (path, summary, responses) =>
    registry.registerPath({ method: 'get', path, summary, tags: ['Operations'], responses });
  health('/health', 'Is the backend running?', { 200: json('Running', schemas.livenessResponse) });
  health('/health/ready', 'Are the services it depends on available?', {
    200: json('Serving: the body says which services are up, degraded or down', schemas.readinessResponse),
    503: json('Not ready: the database has not been reached since the process started', schemas.readinessResponse),
  });

  for (const endpoint of endpoints) {
    const { method, path, access, also, tag, summary, params, query, body, response, status = 200 } = endpoint;
    const open = access === 'public';
    const rule = { public: 'No login needed. Send the header `X-Requested-With: bell`.', authenticated: 'Any logged-in user.' }[
      access
    ];
    registry.registerPath({
      method,
      path: path.replace(/:(\w+)/g, '{$1}'),
      tags: [tag],
      summary,
      description: rule ?? `Needs the permission \`${access}\`${also ? ` and \`${also}\`` : ''}.`,
      security: open ? [] : [{ accessToken: [] }],
      request: {
        ...{ params, query },
        ...(body && { body: { required: true, content: { 'application/json': { schema: body } } } }),
        ...(endpoint.upload && { body: { required: true, content: csv } }),
      },
      responses: {
        ...(endpoint.download && { 200: { description: 'A CSV file', content: csv } }),
        ...(response ? { [status]: json('Success', response) } : !endpoint.download && { 204: { description: 'Success' } }),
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
      title: 'ZOOP School Transport API',
      version: '0.7.0',
      description: 'All times are UTC. Coordinates are [longitude, latitude].',
    },
    servers: [{ url: '/api/v1' }],
  });
}
