import { RecordFrame } from 'foottrace/write';
import { it } from 'vitest';

import { ArrayMergeMode, FlowchartTraverser } from '../../../src/advanced.js';
import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { checkedTerminalMount, settledMount } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/terminal-mount.cjs';

const api = {
  ArrayMergeMode,
  createRunLifecycle,
  flowChart,
  FlowChartExecutor,
  FlowchartTraverser,
  RecordFrame,
  checkedTerminalMount,
  settledMount,
};

it.each(fixture.modes)('runs the native terminal mount with %s', async (mode) => {
  fixture.assertTerminal(await fixture.runTerminal(api, mode, { synthesizeWriter: true }));
});
