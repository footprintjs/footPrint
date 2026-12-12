import * as baseline from 'footprintjs-baseline';
import { it } from 'vitest';

import { flowChart, FlowChartBuilder, FlowChartExecutor } from '../../../src/index.js';
import { buildStageBound, stageCompilerChart } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-owner.cjs';

const api = { flowChart, FlowChartBuilder, FlowChartExecutor, stageCompilerChart, buildStageBound };

it.each(fixture.doors)('preserves ordinary direct and transparent receivers for %s', async (door) => {
  await fixture.runOrdinary(api, door, false);
  await fixture.runOrdinary(api, door, true);
});

it.each(fixture.doors)('keeps checked %s on its actual receiver', async (door) => {
  fixture.rejectReceiver(api, api, door, 'transparent');
  fixture.rejectReceiver(api, api, door, 'lying');
  await fixture.runBound(api, door);
});

it('refuses an ordinary chart from the published baseline as a compiler-owned child before any callback', () => {
  fixture.rejectOlderSource(api, baseline);
});
