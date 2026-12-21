import { describe, expect, it } from 'vitest';
import { conditionOf, createWeatherService, readForecast } from '../../src/services/weatherService.js';

const city = { name: 'Coimbatore', center: [76.9558, 11.0168] };
const T0 = Date.parse('2026-12-21T05:00:00Z');
const body = (seconds = T0 / 1000) => ({
  current: { time: seconds, temperature_2m: 27.4, precipitation: 0.2, rain: 0.2, weather_code: 61 },
  hourly: {
    time: [seconds - 7200, seconds, seconds + 3600],
    temperature_2m: [25, 27, 28],
    precipitation: [0, 0.2, 1.1],
    precipitation_probability: [5, 40, 70],
    weather_code: [1, 61, 63],
  },
});

function world({ fail = false } = {}) {
  const state = { now: T0, calls: [], fail };
  const service = createWeatherService({
    city,
    now: () => state.now,
    fetchJson: async (service, url) => {
      state.calls.push(url);
      await Promise.resolve();
      if (state.fail) throw new Error('down');
      return body(Math.floor(state.now / 1000));
    },
  });
  return { state, service };
}

describe('Weather from Open-Meteo', () => {
  it('reads the current weather and the next hours, with the source to show', async () => {
    const { service, state } = world();
    const answer = await service.current();
    expect(answer).toMatchObject({
      available: true,
      source: 'Open-Meteo',
      attribution: 'Weather data by Open-Meteo.com',
      licence: 'CC BY 4.0',
      place: { name: 'Coimbatore', latitude: 11.0168, longitude: 76.9558 },
      temperatureC: 27.4,
      rainMm: 0.2,
      condition: 'Slight rain',
      stale: false,
      observedAt: '2026-12-21T05:00:00.000Z',
    });
    // Older hours are left out.
    expect(answer.nextHours.map((hour) => hour.condition)).toEqual(['Slight rain', 'Moderate rain']);
    // Only the city's centre is sent.
    expect(state.calls[0]).toContain('latitude=11.0168&longitude=76.9558');
    expect(state.calls[0]).not.toMatch(/name|email|student/i);
  });

  it('asks once per 15 minutes, also for many screens at the same moment', async () => {
    const { service, state } = world();
    await Promise.all([service.current(), service.current(), service.current()]);
    state.now += 14 * 60_000;
    await service.current();
    expect(state.calls).toHaveLength(1);
    state.now += 2 * 60_000;
    await service.current();
    expect(state.calls).toHaveLength(2);
  });

  it('shows the last reading as old when Open-Meteo is down, and waits before asking again', async () => {
    const { service, state } = world();
    await service.current();
    state.fail = true;
    state.now += 20 * 60_000;
    const old = await service.current();
    expect(old).toMatchObject({ available: true, stale: true, problem: 'Open-Meteo did not answer', temperatureC: 27.4 });
    state.now += 60_000;
    await service.current();
    expect(state.calls).toHaveLength(2);
  });

  it('says it is not available, without failing, when there was never a reading', async () => {
    const { service } = world({ fail: true });
    expect(await service.current()).toMatchObject({ available: false, reason: 'Open-Meteo did not answer' });
  });

  it('can be switched off, and then asks nothing', async () => {
    const calls = [];
    const service = createWeatherService({ city, enabled: false, fetchJson: async () => calls.push(1) });
    expect(await service.current()).toMatchObject({ available: false });
    expect(calls).toEqual([]);
  });

  it('names weather codes as Open-Meteo documents them, and refuses an answer without current weather', () => {
    expect([0, 3, 65, 95, 42].map(conditionOf)).toEqual(['Clear sky', 'Overcast', 'Heavy rain', 'Thunderstorm', 'Code 42']);
    expect(() => readForecast({}, T0)).toThrow(/without current weather/);
  });
});
