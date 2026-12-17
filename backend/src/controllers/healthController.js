export const createHealthController = ({ healthService }) => ({
  live: (_req, res) => res.json({ status: 'ok', uptimeSeconds: Math.floor(process.uptime()) }),
  ready: async (_req, res) => {
    const result = await healthService.readiness();
    res.status(result.status === 'unavailable' ? 503 : 200).json(result);
  },
});
