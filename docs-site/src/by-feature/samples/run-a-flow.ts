// #region code
import { flowChart, FlowChartExecutor } from 'footprintjs';

const chart = flowChart<{ total: number; tier: string }>('Add up', (scope) => {
  const { prices } = scope.$getArgs<{ prices: number[] }>();
  scope.total = prices.reduce((sum, price) => sum + price, 0);
}, 'add')
  .addFunction('Set tier', (scope) => {
    scope.tier = scope.total > 100 ? 'premium' : 'standard';
  }, 'tier')
  .build();

const executor = new FlowChartExecutor(chart);
await executor.run({ input: { prices: [99, 50] }, timeoutMs: 10_000 });

const { sharedState, commitLog } = executor.getSnapshot();
// #endregion
import { asCode } from './as-code.ts';

export const answer = {
  title: 'What you get',
  lines: [`sharedState  ${asCode(sharedState)}`, 'commitLog', ...commitLog.map(({ stage, stageId, overwrite }) => `  ${stage ?? stageId}: ${asCode(overwrite)}`)],
};
/** For the picture. */
export { commitLog, sharedState };
