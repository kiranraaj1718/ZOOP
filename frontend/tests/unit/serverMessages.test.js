import { afterEach, describe, expect, it, vi } from 'vitest';
import { language } from '../../src/i18n/index.svelte.js';
import { serverText } from '../../src/i18n/serverMessages.js';
import { ApiError, api } from '../../src/services/api.js';

afterEach(() => {
  language.current = 'en';
  vi.unstubAllGlobals();
});

describe('messages from the server in Tamil', () => {
  it('leaves every message as sent while English is chosen', () => {
    expect(serverText('This trip was not found.', 'NOT_FOUND')).toBe('This trip was not found.');
  });

  it('translates a fixed sentence through the dictionary', () => {
    language.current = 'ta';
    expect(serverText('This trip was not found.', 'NOT_FOUND')).toBe('இந்தப் பயணம் கிடைக்கவில்லை.');
  });

  it('translates a sentence with values, keeping names and numbers, and the server words inside it', () => {
    language.current = 'ta';
    expect(serverText('A trip that is in progress cannot be cancelled.', 'WRONG_STATUS')).toBe(
      'நடைபெறும் நிலையில் உள்ள பயணத்தை ரத்து செய்ய முடியாது.',
    );
    expect(serverText('Too many attempts. Please try again in 15 minutes.', 'TOO_MANY_ATTEMPTS')).toBe(
      'அதிகமான முயற்சிகள். 15 நிமிடங்களில் மீண்டும் முயலவும்.',
    );
    // Values in another order in Tamil.
    expect(serverText('Route 7 is not in force on 2026-12-26.', 'ROUTE_NOT_IN_FORCE')).toBe(
      '2026-12-26 அன்று Route 7 நடைமுறையில் இல்லை.',
    );
    // A list of bus problems is translated part by part.
    expect(serverText('This trip cannot run: The bus is in maintenance; No driver is assigned.', 'CANNOT_RUN')).toBe(
      'இந்தப் பயணம் இயங்க முடியாது: பேருந்து பராமரிப்பில் உள்ளது; ஓட்டுநர் ஒதுக்கப்படவில்லை.',
    );
  });

  it('never changes a name, even one that contains a server word', () => {
    language.current = 'ta';
    expect(serverText('Gandhi and Nehru Road is not published.', 'ROUTE_NOT_PUBLISHED')).toBe(
      'Gandhi and Nehru Road வெளியிடப்படவில்லை.',
    );
  });

  it('keeps an unknown message, or a known one with another code, in English', () => {
    language.current = 'ta';
    expect(serverText('Something new from the server.', 'NEW_CODE')).toBe('Something new from the server.');
    expect(serverText('Too many attempts. Please try again in 15 minutes.', 'OTHER_CODE')).toBe(
      'Too many attempts. Please try again in 15 minutes.',
    );
  });

  it('shows an error of the API in the language chosen when it is read, and keeps the English', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'This bus was not found.' } }), { status: 404 }),
    );
    const error = await api.city().catch((reason) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe('This bus was not found.');
    language.current = 'ta';
    expect(error.message).toBe('இந்தப் பேருந்து கிடைக்கவில்லை.');
    expect(error.english).toBe('This bus was not found.');
  });
});
