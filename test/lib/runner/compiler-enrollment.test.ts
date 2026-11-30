import { it } from 'vitest';

import { flowChart, FlowChartBuilder, FlowChartExecutor } from '../../../src/index.js';
import { buildStageBound, stageCompilerChart } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-enrollment.cjs';

const api = { flowChart, FlowChartBuilder, FlowChartExecutor, stageCompilerChart, buildStageBound };

it.each(fixture.cases)('creates the native %s builder with %s', async (mode, name) => {
  await fixture.runEnrollment(api, mode, name);
});
