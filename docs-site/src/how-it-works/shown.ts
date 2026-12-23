/** What the page shows of one run of the order: an entry of the log, what the fork kept, and the state after a step. */
import { FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import { flattenCausalDAG, keysReadFromExecutionTree, sliceForKey, timeTravel } from 'foottrace';
import { sure } from '../kinds/tape.ts';
import { frames, shows, type Label } from '../model/places.ts';
import { order } from '../order/order.ts';
import { PRICES, story } from '../order/story.ts';

/** A value as a person would write it in code. */
export const code = (value: unknown) => JSON.stringify(value, null, 2).replace(/"(\w+)":/g, '$1:').replaceAll('"', "'");

/** The state after a step, as the library rebuilds it from the log. */
async function stand(): Promise<object> {
  const executor = new FlowChartExecutor(order);
  await executor.run({ input: { prices: PRICES } });
  // #region stand
  const time = timeTravel(executor.getSnapshot());
  time.jumpTo('tier#1');
  const { state } = time.stateAt();
  // #endregion
  return state as object;
}

async function look() {
  const { before, labels } = await story();
  const [executor, decisions] = [new FlowChartExecutor(order), controlDepRecorder()];
  executor.attachCombinedRecorder(decisions);
  await executor.run({ input: { prices: PRICES } });
  const entry = executor.getSnapshot().commitLog[1]!;
  const { evidence } = decisions.getDecisions()[0]!;
  const step = before.steps[1]!;
  const { fork } = before;
  const state = await stand();
  sure('How it works', entry.runtimeStageId === step.id && !fork.matched && JSON.stringify(state) === '{"total":100,"tier":"standard"}');

  // without the recorder, the walk back ends at the step after the fork
  const { commitLog, executionTree } = executor.getSnapshot();
  const { root } = sliceForKey(commitLog, 'arrives', keysReadFromExecutionTree(executionTree).lookup);
  const [, after, ...more] = flattenCausalDAG(root!);
  sure('How it works', after?.stageId === 'standard' && !more.length);

  // the small picture of the fork has the steps around it, the same as in the whole order
  shows('default', { tier: 1, pick: 1, standard: 1 });
  shows('one', { tier: 1 });
  const around: Label[] = Object.keys(frames('default')).map((at) => {
    const { name, says, quiet } = labels.run.find((label) => label.at === at)!;
    return { at, name, quiet, side: at === 'tier' ? 'above' : at === 'pick' ? 'corner' : 'below', ...(!quiet && { says }) };
  });
  return { step, fork, after: after!.stageName, entry: code(entry), kept: code(evidence!.rules), state: code(state), around };
}

let once: ReturnType<typeof look> | undefined;
export const shown = () => (once ??= look());
