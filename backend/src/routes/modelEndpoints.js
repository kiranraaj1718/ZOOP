import { recordAudit } from '../services/auditService.js';
import { z } from 'zod';
import { get, post } from './transportEndpoints.js';

const versionParams = z.strictObject({ version: z.string().trim().min(3).max(60) });
const anything = z.record(z.string(), z.unknown());
const modelsResponse = z.object({ aiServiceReachable: z.boolean(), models: z.array(anything) }).openapi('EtaModels');
const trainingResponse = z
  .object({
    state: z.enum(['idle', 'running', 'completed', 'failed']),
    version: z.string().nullable(),
  })
  .openapi('EtaTraining');
const performanceResponse = anything.openapi('AiPerformance');

/**
 * ETA models (Phase 9). Everyone who sees the dashboard sees how the models did; only people who may change
 * settings can put a model into use, and only one whose criterion was met.
 */
export function createModelEndpoints({ etaModels }) {
  const VIEW = 'system.read';
  const MANAGE = 'settings.manage';
  const tag = 'AI models';
  return [
    get('/ai/training', MANAGE, tag, 'Status of the current ETA training job', {
      response: trainingResponse,
      handler: () => etaModels.training(),
    }),
    post('/ai/training', MANAGE, tag, 'Train a candidate on the registered simulated dataset', {
      response: trainingResponse,
      handler: async ({ actor, req }) => {
        const job = await etaModels.startTraining();
        await recordAudit(actor.models, req, {
          actor,
          action: 'model.training_requested',
          target: { type: 'model', id: job.version },
        });
        return job;
      },
    }),
    get('/ai/models', VIEW, tag, 'ETA models: their measures on held-out test days and which one is in use', {
      response: modelsResponse,
      handler: ({ actor }) => etaModels.list(actor),
    }),
    get('/ai/performance', VIEW, tag, 'Accuracy of the baseline and the models: test days, and the estimates made live', {
      response: performanceResponse,
      handler: ({ actor }) => etaModels.performance(actor),
    }),
    post('/ai/models/:version/activate', MANAGE, tag, 'Use this model for live arrival times. The baseline stays the fallback', {
      ...{ params: versionParams, response: modelsResponse },
      handler: ({ actor, params, req }) => etaModels.activate(actor, params.version, req),
    }),
    post('/ai/models/:version/deactivate', MANAGE, tag, 'Stop using this model. The baseline answers again', {
      ...{ params: versionParams, response: modelsResponse },
      handler: ({ actor, params, req }) => etaModels.deactivate(actor, params.version, req),
    }),
  ];
}
