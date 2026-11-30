import { RecordFrame } from 'foottrace/write';
import { it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import {
  buildStageBound,
  checkedTerminalMount,
  settledMount,
  stageCompilerChart,
} from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/compiler-stage-binding.cjs';

const api = {
  flowChart,
  FlowChartExecutor,
  RecordFrame,
  buildStageBound,
  checkedTerminalMount,
  settledMount,
  stageCompilerChart,
};

it.each(fixture.modes)('compiles stage binding with %s', async (mode) => {
  fixture.assertCompiler(await fixture.runCompiler(api, mode, { synthesizeWriter: true }));
});
