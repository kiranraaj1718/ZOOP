import { readFile } from 'node:fs/promises';
import { AppError } from '../utils/errors.js';

/**
 * Serves the generated stops to the map preview, with one sample route to show that road routing works.
 * Development only. Phase 3 replaces it with stops stored in the database.
 */
export function createDemoDataService({ city, osrmClient, dataDir = new URL('../../../data/demo/', import.meta.url) }) {
  return {
    async mapPreview() {
      let stops;
      try {
        stops = JSON.parse(await readFile(new URL(`${city.key}/stops.json`, dataDir), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new AppError(404, 'NO_DEMO_DATA', `No demo data for ${city.name} yet. Run "npm run demo-data".`);
      }
      const onRoute = stops.filter((stop) => stop.sampleRouteOrder).sort((a, b) => a.sampleRouteOrder - b.sampleRouteOrder);
      const sampleRoute = await osrmClient
        .route([...onRoute.map((stop) => stop.location), city.demoSchool.location])
        .then(({ geometry, distanceMeters, durationSeconds }) => ({
          stopCodes: onRoute.map((stop) => stop.code),
          distanceMeters,
          durationSeconds,
          geometry,
        }))
        .catch(() => null); // The stops are still useful without the route.
      return {
        simulated: true,
        stops: stops.map(({ code, name, location }) => ({ code, name, location })),
        sampleRoute,
      };
    },
  };
}
