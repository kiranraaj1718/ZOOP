import { expect, it } from 'vitest';
import { COLUMNS as serverColumns } from '../../../backend/src/services/importFile.js';
import { COLUMNS } from '../../src/utils/importColumns.js';

it('the help for an import file names the same columns as the server', () => expect(COLUMNS).toEqual(serverColumns));
