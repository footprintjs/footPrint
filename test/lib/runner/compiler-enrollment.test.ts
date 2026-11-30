import { it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { authorStageSource, bindStagePrelude, buildStageBound } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-enrollment.cjs';

const api = { flowChart, FlowChartExecutor, authorStageSource, bindStagePrelude, buildStageBound };

it.each(fixture.cases)('guards %s enrollment in %s order', async (door, order) => {
  fixture.assertEnrollment(await fixture.runEnrollment(api, door, order));
});
