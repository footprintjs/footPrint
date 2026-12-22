/** The question of the home page as code. What is between the marks is what the page shows, and it runs while the site is built. */
import { FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import { formatSlice, keysReadFromExecutionTree, sliceForKey } from 'foottrace';
import { order } from './order.ts';

/** Runs the order, asks why it arrives on that day, and gives back what the library prints. */
export async function ask(prices: number[]): Promise<string> {
  let printed = '';
  const console = { log: (text: string) => { printed = text; } };
  // #region ask
  const executor = new FlowChartExecutor(order);
  const decisions = controlDepRecorder(); // keeps the reason for each turn
  executor.attachCombinedRecorder(decisions);
  await executor.run({ input: { prices } });

  const { commitLog, executionTree } = executor.getSnapshot();
  const reads = keysReadFromExecutionTree(executionTree).lookup;
  const why = sliceForKey(commitLog, 'arrives', reads, { controlDeps: decisions.asLookup() });
  console.log(formatSlice(why!));
  // #endregion
  return printed;
}
