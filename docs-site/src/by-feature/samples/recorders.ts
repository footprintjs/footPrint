// #region code
import { flowChart, FlowChartExecutor, type CombinedRecorder } from 'footprintjs';
import { metrics, narrative } from 'footprintjs/recorders';

const chart = flowChart<{ total: number; tier: string }>('Add up', (scope) => {
  scope.total = 149;
}, 'add')
  .addFunction('Set tier', (scope) => {
    scope.tier = scope.total > 100 ? 'premium' : 'standard';
  }, 'tier')
  .build();

const story = narrative();
const counts = metrics();
const written: string[] = [];
const mine: CombinedRecorder = { id: 'mine', onWrite: ({ key }) => { written.push(key); } };

const executor = new FlowChartExecutor(chart);
for (const recorder of [story, counts, mine]) executor.attachCombinedRecorder(recorder);
await executor.run();
// #endregion

export const answer = {
  title: 'What each one wrote down',
  lines: ['narrative()', ...story.getEntries().map(({ text }) => `  ${text.trim()}`), 'metrics()', `  reads: ${counts.reads()}, writes: ${counts.writes()}`, 'mine', `  ${written.join(', ')}`],
};
/** For the picture. */
export { counts, story, written };
