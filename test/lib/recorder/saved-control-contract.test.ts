import { expect, it } from 'vitest';

import { CompositeRecorder, decide, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { controlDepRecorder } from '../../../src/trace.js';

// A reader reopening JSON cannot consult the live recorder. Pin the wire names
// and the join across decision, branch and commit, even if the live API changes.
it.each(['direct', 'composite'])('keeps a %s control recording readable after JSON round-trip', async (mode) => {
  const chart = flowChart<{ queuedMs: number }>(
    'Observe',
    (scope) => {
      scope.queuedMs = 805;
    },
    'observe',
  )
    .addDeciderFunction(
      'Check wait',
      (scope) => decide(scope, [{ when: { queuedMs: { gt: 750 } }, then: 'late', label: 'Over limit' }], 'within'),
      'check',
    )
    .addFunctionBranch('late', 'Pause', () => undefined)
    .addFunctionBranch('within', 'Continue', () => undefined)
    .setDefault('within')
    .end()
    .build();
  const executor = new FlowChartExecutor(chart);
  executor.setReadTracking('full');
  const recorder = controlDepRecorder({ id: 'checkout' });
  executor.attachCombinedRecorder(mode === 'direct' ? recorder : new CompositeRecorder('outer', [recorder]));
  await executor.run();

  const saved = JSON.parse(JSON.stringify(executor.getSnapshot()));
  const [, check, late] = saved.commitLog;
  expect(check.stageId).toBe('check');
  expect(late.stageId).toBe('late');
  const row = {
    id: 'checkout',
    name: 'control-dependencies',
    data: {
      decisions: [
        {
          deciderRuntimeStageId: check.runtimeStageId,
          chosen: 'Pause',
          evidence: {
            chosen: 'late',
            rules: [
              {
                type: 'filter',
                ruleIndex: 0,
                matched: true,
                conditions: [{ key: 'queuedMs', op: 'gt', actualSummary: '805', threshold: 750, result: true }],
              },
            ],
          },
        },
      ],
      controlDeps: { [late.runtimeStageId]: { deciderId: check.runtimeStageId, label: 'Over limit' } },
    },
  };
  expect(saved.recorders).toMatchObject([mode === 'direct' ? row : { name: 'Composite', data: { children: [row] } }]);
});
