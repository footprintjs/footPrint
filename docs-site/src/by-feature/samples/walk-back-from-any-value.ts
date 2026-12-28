// #region code
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import { causalChain, findLastWriter, flattenCausalDAG, keysReadFromExecutionTree } from 'foottrace';

const chart = flowChart<{ total: number; mail: string; ship: string }>('Add up', (scope) => {
  scope.total = 149;
}, 'add')
  .addFunction('Send a mail', (scope) => { scope.mail = 'sent'; }, 'mail')
  .addDeciderFunction('Pick shipping', (scope) => decide(scope, [
    { when: { total: { gt: 100 } }, then: 'air', label: 'Big order' },
  ], 'road'), 'pick')
    .addFunctionBranch('air', 'By air', (scope) => { scope.ship = 'by air'; })
    .addFunctionBranch('road', 'By road', (scope) => { scope.ship = 'by road'; })
    .end()
  .build();

const executor = new FlowChartExecutor(chart);
const rules = controlDepRecorder(); // keeps why the way was taken
executor.attachCombinedRecorder(rules);
await executor.run();

const { commitLog, executionTree } = executor.getSnapshot();
const last = findLastWriter(commitLog, 'ship')!; // who wrote `ship`?
const reads = keysReadFromExecutionTree(executionTree).lookup;
const chain = causalChain(commitLog, last.runtimeStageId, reads, { controlDeps: rules.asLookup() })!;
const steps = flattenCausalDAG(chain);
// #endregion

const why = new Map(steps.flatMap(({ parentEdges = [] }) => parentEdges.map(({ parent, kind, key }) => [parent.stageId, kind === 'control' ? 'it picked the way' : `it wrote ${key}`] as const)));
if (steps.some(({ stageId }) => stageId === 'mail')) throw new Error('The mail is on the way back, and the page says that it is not.');
export const answer = { title: 'Why is ship “by air”?', lines: [...steps.map(({ stageId, stageName }) => `${stageName}${why.has(stageId) ? `: ${why.get(stageId)}` : ''}`), '', 'The mail had nothing to do with it, so it is not here.'] };
/** For the picture. */
export { commitLog, steps, why };
