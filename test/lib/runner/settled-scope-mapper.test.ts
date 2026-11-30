import { RecordFrame } from 'foottrace/write';
import { it } from 'vitest';

import { disableDevMode, enableDevMode, flowChart, FlowChartExecutor, isDevMode } from '../../../src/index.js';
import { settledMount } from '../../../src/mount-settlement.js';
import committedSource from '../../fixtures/settled-mount/committed-mapper-source.cjs';
import fixture from '../../fixtures/settled-mount/settled-scope-mapper.cjs';

const api = { disableDevMode, enableDevMode, flowChart, FlowChartExecutor, isDevMode, RecordFrame, settledMount };

it.each(fixture.modes)('renders the native mapper constraint for %s', async (mode) => {
  const row = await fixture.trial(api, mode, true);
  fixture.assertTrial(row, true);
});

it.each(committedSource.modes)('qualifies the live committed mapper source for %s', async (mode) => {
  const row = await committedSource.run(api, mode, true);
  committedSource.assertCommitted(row);
});
