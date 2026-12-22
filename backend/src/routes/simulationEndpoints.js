import { idParams } from '../validators/accountSchemas.js';
import * as s from '../validators/simulationSchemas.js';
import { get, post, put } from './transportEndpoints.js';

/** The simulator. Only for simulated data, and only for people allowed to run it. */
export function createSimulationEndpoints({ simulator }) {
  const RUN = 'simulator.manage';
  const one = { params: idParams, response: s.runResponse };
  return [
    get('/simulations', RUN, 'Simulator', 'Runs and datasets, newest first, and the scenarios', {
      ...{ query: s.runsQuery, response: s.runsResponse },
      handler: ({ actor, query }) => simulator.list(actor, query),
    }),
    post('/simulations', RUN, 'Simulator', "Start a live run with today's simulated trips. One at a time", {
      ...{ body: s.startBody, response: s.runResponse, status: 201 },
      handler: ({ actor, body, req }) => simulator.start(actor, body, req),
    }),
    get('/simulations/:id', RUN, 'Simulator', 'One run with its counters and its last events', {
      ...one,
      handler: ({ actor, params }) => simulator.get(actor, params.id),
    }),
    post('/simulations/:id/pause', RUN, 'Simulator', 'Pause: the clock of the run stands still', {
      ...one,
      handler: ({ actor, params }) => simulator.pause(actor, params.id),
    }),
    post('/simulations/:id/resume', RUN, 'Simulator', 'Go on', {
      ...one,
      handler: ({ actor, params }) => simulator.resume(actor, params.id),
    }),
    post('/simulations/:id/stop', RUN, 'Simulator', 'Stop. Running trips are completed, waiting ones go back to the plan', {
      ...one,
      handler: ({ actor, params }) => simulator.stop(actor, params.id),
    }),
    put('/simulations/:id/speed', RUN, 'Simulator', 'Another speed, from 1 to 10 times real time', {
      ...{ ...one, body: s.speedBody },
      handler: ({ actor, params, body }) => simulator.setSpeed(actor, params.id, body),
    }),
    post('/simulations/:id/scenario', RUN, 'Simulator', 'Trigger a demonstration scenario on a running bus', {
      ...{ ...one, body: s.triggerScenarioBody },
      handler: ({ actor, params, body, req }) => simulator.triggerScenario(actor, params.id, body, req),
    }),
    post(
      '/simulations/datasets',
      RUN,
      'Simulator',
      'Write a dataset for training to ai-ml/datasets. The same settings give the same files',
      {
        ...{ body: s.datasetBody, response: s.runResponse, status: 202 },
        handler: ({ actor, body }) => simulator.createDataset(actor, body),
      },
    ),
  ];
}
