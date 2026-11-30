import { RecordFrame, SharedMemory } from 'foottrace/write';
import { expect, it } from 'vitest';

import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { FlowchartTraverser } from '../../../src/lib/engine/traversal/FlowchartTraverser.js';
import { settledMount } from '../../../src/mount-settlement.js';
import fixture from '../../fixtures/settled-mount/dispatch.cjs';

const api = {
  createRunLifecycle,
  flowChart,
  FlowChartExecutor,
  FlowchartTraverser,
  RecordFrame,
  SharedMemory,
  settledMount,
};

it.each(fixture.modes)('qualifies mounted dispatch with %s', async (mode: string) => {
  fixture.assertDispatch(await fixture.dispatch(api, mode, { synthesizeWriter: true }));
});

it('reaches the replacement if the test strips the handoff guard alone', async () => {
  const row = await fixture.dispatch(api, 'function-at-hop', { synthesizeWriter: true, removeHandoff: true });
  expect(row.error).toBeUndefined();
  expect(row.counts).toMatchObject({ producedHop: 1, other: 1, successor: 0 });
});
