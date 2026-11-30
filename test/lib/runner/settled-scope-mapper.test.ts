import { RecordFrame } from 'foottrace/write';
import { it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { settledMount } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/settled-scope-mapper.cjs';

const api = { flowChart, FlowChartExecutor, RecordFrame, settledMount };

it.each(fixture.modes)('renders the native mapper constraint for %s', async (mode) => {
  const row = await fixture.trial(api, mode, true);
  fixture.assertTrial(row, true);
});
