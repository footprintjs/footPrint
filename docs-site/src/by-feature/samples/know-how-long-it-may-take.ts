// #region code
import { flowChart } from 'footprintjs';

const chart = flowChart('Take the order', () => {}, 'order')
  .retry({ attempts: 1, timeoutMs: 100 })
  .addFunction('Charge the card', () => {}, 'charge')
  .retry({ attempts: 3, timeoutMs: 1000, backoffMs: 200 })
  .addFunction('Send it', () => {}, 'send')
  .retry({ attempts: 1, timeoutMs: 500 })
  .build();

const budget = chart.timeBudget({ budgetMs: 5000 });
// #endregion

const ms = (value: number | null | undefined) => `${value!.toLocaleString('en-US')} ms`;
export const answer = {
  title: 'The slowest way through',
  lines: [
    ...budget.criticalPath.map(({ stageId, attempts, timeoutMs, backoffMs, worstMs }) => `${stageId.padEnd(7)} ${ms(worstMs).padStart(8)}${attempts > 1 ? `  ${attempts} tries of ${ms(timeoutMs)}, ${ms(backoffMs)} waiting` : ''}`),
    `${'in all'.padEnd(7)} ${ms(budget.worstCaseMs).padStart(8)}  ${budget.over ? 'more than' : 'fits into'} the ${ms(budget.budgetMs)} you have`,
  ],
};
/** For the picture. */
export { budget };
