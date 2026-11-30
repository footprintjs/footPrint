import { RecordFrame } from 'foottrace/write';
import { it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import {
  authorStageSource,
  bindStagePrelude,
  buildStageBound,
  checkedTerminalMount,
  settledMount,
} from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-stage-binding.cjs';

const api = {
  flowChart,
  FlowChartExecutor,
  RecordFrame,
  authorStageSource,
  bindStagePrelude,
  buildStageBound,
  checkedTerminalMount,
  settledMount,
};

it.each(fixture.modes)('compiles stage binding with %s', async (mode) => {
  fixture.assertCompiler(await fixture.runCompiler(api, mode, { synthesizeWriter: true }));
});
