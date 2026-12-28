// #region code
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { narrative } from 'footprintjs/recorders';

const chart = flowChart<{ card: string; paid: string }>('Take the card', (scope) => {
  scope.card = '4242 4242 4242 4242';
}, 'take')
  .addFunction('Charge it', (scope) => {
    scope.paid = scope.card.startsWith('4242') ? 'yes' : 'no'; // the real number
  }, 'charge')
  .build();

const story = narrative();
const executor = new FlowChartExecutor(chart);
executor.attachCombinedRecorder(story);
executor.setRedactionPolicy({ keys: ['card'] });
await executor.run();
// #endregion

export const answer = { title: 'What the story says', lines: story.getEntries().map(({ text }) => text.trim()) };
/** For the picture: the real number, as the step itself had it. */
export const reads = (executor.getSnapshot().sharedState as { card: string }).card;
export { story };
