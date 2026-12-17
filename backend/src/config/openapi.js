import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import * as schemas from '../validators/schemas.js';

const json = (description, schema) => ({ description, content: { 'application/json': { schema } } });

/** API description built from the same rules that check the data. */
export function createOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  const get = (path, summary, tag, responses) => registry.registerPath({ method: 'get', path, summary, tags: [tag], responses });

  get('/health', 'Is the backend running?', 'Operations', { 200: json('Running', schemas.livenessResponse) });
  get('/health/ready', 'Are the services it depends on available?', 'Operations', {
    200: json('Ready, or degraded but usable', schemas.readinessResponse),
    503: json('The database is unavailable', schemas.readinessResponse),
  });
  get('/city', 'Configured demonstration city', 'Setup', { 200: json('City', schemas.cityResponse) });
  get('/demo/map-preview', 'Simulated stops and one sample road route (development only)', 'Setup', {
    200: json('Preview', schemas.mapPreviewResponse),
    404: json('Demo data has not been generated', schemas.errorResponse),
  });

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'School Transport Platform API',
      version: '0.1.0',
      description: 'All times are UTC. Coordinates are [longitude, latitude].',
    },
    servers: [{ url: '/api/v1' }],
  });
}
