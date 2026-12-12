import { RecordFrame, SharedMemory } from 'foottrace/write';
import { expect, it } from 'vitest';

import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { FlowchartTraverser } from '../../../src/lib/engine/traversal/FlowchartTraverser.js';
import { nativeMountPort } from '../../../src/lib/memory/nativeMountPort.js';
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
  takeSuccessor: (context: Parameters<NonNullable<typeof nativeMountPort.takeSuccessor>>[0]) =>
    nativeMountPort.takeSuccessor?.(context),
};

it.each(fixture.modes)('qualifies mounted dispatch with %s', async (mode: string) => {
  fixture.assertDispatch(await fixture.dispatch(api, mode, { synthesizeWriter: true }));
});

it.each(['function-at-hop', 'target-at-hop'])(
  'exposes a %s replacement if the handoff guard alone is removed',
  async (mode) => {
    const row = await fixture.dispatch(api, mode, { synthesizeWriter: true, removeHandoff: true });
    expect(row.error).toBeUndefined();
    expect(row.counts).toMatchObject({ producedHop: 1, other: 1, successor: 0 });
  },
);
