import { it } from 'vitest';

import { flowChart, FlowChartBuilder, FlowChartExecutor } from '../../../src/index.js';
import { authorStageSource, bindStagePrelude, buildStageBound } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-owner.cjs';

const api = { flowChart, FlowChartBuilder, FlowChartExecutor, authorStageSource, bindStagePrelude, buildStageBound };

it.each(fixture.cases)('checks the native owner for %s enrollment with a %s', async (door, mode) => {
  fixture.assertOwner(await fixture.probeOwner(api, door, mode));
});
