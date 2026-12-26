import { describe, expect, it } from 'vitest';
import { trackingWords } from '../../src/services/safetyService.js';

const trip = { routeName: 'R1', direction: 'morning' };
const sentences = (text) => text.split(/(?<=\.)\s+/).filter(Boolean).length;

describe('the escalation of tracking that stays unreliable', () => {
  it.each(['untrusted', 'gps_lost', 'offline'])('%s: the Tamil text says as much as the English one', (reason) => {
    const words = trackingWords(trip, { reason, seconds: 360 });
    expect(words.text).toContain('6 min');
    expect(words.ta.text).toContain('6 நிமிடங்களாக');
    expect(sentences(words.ta.text)).toBe(sentences(words.text));
  });

  it('gps_lost tells the office, in both languages, what families see', () => {
    const words = trackingWords(trip, { reason: 'gps_lost', seconds: 600 });
    expect(words.text).toBe(
      'R1 (morning): no GPS position for 10 min. Families see the last position with its time. Call the driver.',
    );
    expect(words.ta.text).toBe(
      'R1 (morning): 10 நிமிடங்களாக GPS இருப்பிடம் இல்லை. குடும்பங்கள் கடைசி இருப்பிடத்தை அதன் நேரத்துடன் பார்க்கிறார்கள். ஓட்டுநரை அழைக்கவும்.',
    );
  });
});
