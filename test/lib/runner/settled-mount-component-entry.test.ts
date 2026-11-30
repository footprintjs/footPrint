import { expect, it } from 'vitest';

import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { mountSettlementClaim } from '../../../src/lib/memory/nativeMountPort.js';

it('refuses an unowned mount claim before opening a registered child and still runs the ordinary twin', async () => {
  const calls = { setup: 0, cleanup: 0, mapper: 0, child: 0, successor: 0 };
  const child = flowChart(
    'Child',
    () => {
      calls.child++;
      return { passes: 2 };
    },
    'child',
  ).build();
  createRunLifecycle(child, {
    runnerId: 'mounted-entry',
    componentSetup(component) {
      calls.setup++;
      component.onFinalize(() => {
        calls.cleanup++;
      });
      return {};
    },
  }).slot('component');
  const mapper = {
    outputMapper: () => {
      calls.mapper++;
      return { passes: 2 };
    },
  };
  const parent = (options: typeof mapper) =>
    flowChart(
      'Prior',
      (scope) => {
        scope.passes = 1;
      },
      'prior',
    )
      .addSubFlowChartNext('selected', child, 'Selected', options)
      .addFunction(
        'Next',
        () => {
          calls.successor++;
        },
        'next',
      )
      .build();
  const foreign = { ...mapper, [mountSettlementClaim]: true };
  const refused = new FlowChartExecutor(parent(foreign));
  await expect(refused.run()).rejects.toThrow('declaration unavailable');
  expect(calls).toEqual({ setup: 0, cleanup: 0, mapper: 0, child: 0, successor: 0 });
  expect(refused.getSnapshot().sharedState.passes).toBe(1);
  const ordinary = new FlowChartExecutor(parent(mapper));
  await ordinary.run();
  expect(calls).toEqual({ setup: 1, cleanup: 1, mapper: 1, child: 1, successor: 1 });
  expect(ordinary.getSnapshot().sharedState.passes).toBe(2);
});
