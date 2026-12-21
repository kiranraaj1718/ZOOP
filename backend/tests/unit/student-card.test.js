import { describe, expect, it } from 'vitest';
import { cardCode, readCardCode } from '../../src/services/studentCard.js';

const SECRET = 'x'.repeat(40);
const ID = '6b24c785870851c61d222869';

describe('student card codes', () => {
  it('reads back the student of a valid code only', () => {
    const code = cardCode(SECRET, 'live', ID);
    expect(readCardCode(SECRET, 'live', code)).toBe(ID);
    expect(readCardCode(SECRET, 'live', ` ${code} `)).toBe(ID);
    expect(readCardCode(SECRET, 'simulation', code)).toBeNull();
    expect(readCardCode('y'.repeat(40), 'live', code)).toBeNull();
    expect(readCardCode(SECRET, 'live', code.replace(ID, '6b24c785870851c61d222868'))).toBeNull();
    expect(readCardCode(SECRET, 'live', `${code}.more`)).toBeNull();
    for (const bad of [null, '', 'BELL1', `BELL1.${ID}`, `BELL2.${ID}.abc`]) expect(readCardCode(SECRET, 'live', bad)).toBeNull();
  });
});
