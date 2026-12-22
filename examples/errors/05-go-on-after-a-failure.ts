/**
 * catchError — go on after a failure
 *
 * A step that throws ends the run. With `catchError({ into })` it does not: the
 * error is kept in state under `into`, and the next step runs. To take another
 * path, let that next step be a decider that reads the key.
 *
 * There is no second kind of arrow for errors. The error is a value on the
 * record, so a walk back from what the chart did about it ends at the step that
 * failed.
 *
 *   - `retry` comes first. The error is kept when no attempt is left.
 *   - A later pass that does not fail takes the step's own error away.
 *   - On a sub-flow it keeps a failure of any step inside.
 *   - A cancelled run, a run out of time and a pause are never kept.
 *
 * Run: npx tsx examples/errors/05-go-on-after-a-failure.ts
 */

import { type CaughtError, flowChart, FlowChartExecutor } from 'footprintjs';
import { formatSlice, keysReadFromExecutionTree, sliceForKey } from 'foottrace';

interface OrderState {
  total: number;
  receipt?: string;
  chargeError?: CaughtError;
  mail?: string;
  [key: string]: unknown;
}

const buildChart = (bankIsUp: boolean) =>
  flowChart<OrderState>(
    'Take order',
    (scope) => {
      scope.total = 42;
    },
    'take-order',
  )
    .addFunction(
      'Charge card',
      (scope) => {
        if (!bankIsUp) throw Object.assign(new Error('the bank does not answer'), { code: 'BANK_DOWN' });
        scope.receipt = `paid ${scope.total}`;
      },
      'charge-card',
    )
    .retry({ attempts: 2 })
    .catchError({ into: 'chargeError' })
    .addDeciderFunction('Charged?', (scope) => (scope.chargeError ? 'hold' : 'ship'), 'charged')
    .addFunctionBranch('hold', 'Hold order', (scope) => {
      scope.mail = `We could not charge you (${scope.chargeError?.code}). We try again tomorrow.`;
    })
    .addFunctionBranch('ship', 'Ship order', (scope) => {
      scope.mail = `On its way. ${scope.receipt}.`;
    })
    .end()
    .build();

(async () => {
  for (const bankIsUp of [true, false]) {
    const executor = new FlowChartExecutor(buildChart(bankIsUp));
    executor.enableNarrative();
    await executor.run(); // does not throw: the chart answers the failure

    const state = executor.getSnapshot().sharedState as unknown as OrderState;
    console.log(`\nbank is up: ${bankIsUp}`);
    console.log('  mail:', state.mail);
    console.log('  chargeError:', state.chargeError);
    for (const { type, text } of executor.getNarrativeEntries()) if (type === 'error') console.log(' ', text);
  }

  // Why did the customer get that mail? Walk back from it, over the record alone.
  const executor = new FlowChartExecutor(buildChart(false));
  await executor.run();
  const { commitLog, executionTree } = executor.getSnapshot();
  console.log('\nwhy this mail?');
  console.log(formatSlice(sliceForKey(commitLog, 'mail', keysReadFromExecutionTree(executionTree))));
})();
