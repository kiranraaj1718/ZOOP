/**
 * Three answers, kept apart (DR-40):
 * - process liveness, GET /health: the process answers. A hung process answers nothing and Railway restarts it.
 * - deployment readiness, the status code of GET /health/ready: 503 until the database has been reached once since
 *   the process started (a deployment with wrong settings never goes live), then 200.
 * - dependency health, the body of GET /health/ready: each service up, down or off, and the overall status.
 */
export const createHealthController = ({ healthService }) => ({
  live: (_req, res) => res.json({ status: 'ok', uptimeSeconds: Math.floor(process.uptime()) }),
  ready: async (_req, res) => {
    const result = await healthService.readiness();
    const refuse =
      result.status === 'unavailable' && (result.deployment === 'starting' || healthService.readyAfterFirstSuccess === false);
    res.status(refuse ? 503 : 200).json(result);
  },
});
