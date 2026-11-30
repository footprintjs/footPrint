import { RecordFrame, SharedMemory } from 'foottrace/write';
import { it } from 'vitest';

import { ArrayMergeMode } from '../../../src/advanced.js';
import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { declareCheckedFunctionBranches } from '../../../src/lib/memory/nativeMountSettlement.js';
import { settledMount } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/enclosing-loop.cjs';

const api = {
  ArrayMergeMode,
  createRunLifecycle,
  declareCheckedFunctionBranches,
  flowChart,
  FlowChartExecutor,
  RecordFrame,
  settledMount,
  SharedMemory,
};

it.each([
  { enclosing: false, withdrawal: false },
  { enclosing: true, withdrawal: false },
  { enclosing: false, withdrawal: true },
  { enclosing: true, withdrawal: true },
])('routes the checked loop with enclosing=$enclosing and withdrawal=$withdrawal', async (options) => {
  fixture.assertLoop(await fixture.runLoop(api, { ...options, synthesizeWriter: true }));
});
