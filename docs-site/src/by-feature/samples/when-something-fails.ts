// #region code
import { flowChart, FlowChartExecutor } from 'footprintjs';

const chart = flowChart<{ amount: number; mail: object }>('Add up', (scope) => {
  scope.amount = 149;
}, 'add')
  .addFunction('Send a mail', () => {
    throw new Error('no such address');
  }, 'mail')
  .catchError({ into: 'mail' }) // keep this one, and go on
  .addFunction('Charge the card', () => {
    throw new Error('the bank said no');
  }, 'charge')
  .build();

const executor = new FlowChartExecutor(chart);
let thrown: unknown;
try {
  await executor.run();
} catch (error) {
  thrown = error; // the error of the step itself
}
const failure = executor.getFailureContext(); // the step that ended the run
const { sharedState } = executor.getSnapshot(); // all that was written before
// #endregion
import { asCode } from './as-code.ts';

const { mail, ...rest } = sharedState as { mail: { message: string; stageId: string } };
export const answer = {
  title: 'What you know afterwards',
  lines: [`thrown       ${String(thrown)}`, `failure      ${asCode({ category: failure?.category, stage: { runtimeStageId: failure?.stage?.runtimeStageId } })}`, `sharedState  ${asCode({ ...rest, mail: { message: mail.message, stageId: mail.stageId } })}`],
};
/** For the picture. */
export { failure, sharedState, thrown };
