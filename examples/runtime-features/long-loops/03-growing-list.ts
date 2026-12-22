/**
 * Long Loops — A List That Grows Every Turn
 *
 * A conversation reads the whole list each turn, to send it to a model, and
 * adds one message. By default the run keeps a copy of what every turn read and
 * wrote, so the saved record grows with the SQUARE of the turns:
 *
 *   - `scope.messages.push(m)` writes the whole list again.
 *   - `scope.$update('messages', [m])` records only the new message, but the
 *     read still keeps a copy of the list.
 *   - Three options keep both small: the log stores what changed, and a stage's
 *     own reads and writes of the list are kept as a type and a size. The full
 *     value at any step is still there: `commitValueAt` folds the log.
 *
 * Pipeline: Seed → Turn (reads the list, adds one 2 KB message, loop)
 *
 * Run: npx tsx examples/runtime-features/long-loops/03-growing-list.ts
 */

import { flowChart, FlowChartExecutor, type FlowChartExecutorOptions, stringifySnapshot } from 'footprintjs';
import { commitValueAt } from 'foottrace';

interface Conversation {
  turn: number;
  messages: Array<{ role: string; content: string }>;
}

type Append = 'push' | '$update';

const longRun: FlowChartExecutorOptions = {
  commitValues: 'delta',
  readTracking: 'summary',
  writeTracking: 'summary',
};

function conversation(turns: number, append: Append) {
  return flowChart<Conversation>(
    'Seed',
    (scope) => {
      scope.turn = 0;
      scope.messages = [];
    },
    'seed',
  )
    .addFunction(
      'Turn',
      (scope) => {
        scope.turn = scope.turn + 1;
        const sent = JSON.stringify(scope.messages).length;
        const message = { role: 'user', content: `${scope.turn}, after ${sent}:`.padEnd(2000, 'm') };
        if (append === 'push') scope.messages.push(message);
        else scope.$update('messages', [message]);
        if (scope.turn >= turns) scope.$break();
      },
      'turn',
    )
    .loopTo('turn')
    .build();
}

async function record(turns: number, append: Append, options: FlowChartExecutorOptions = {}) {
  const executor = new FlowChartExecutor(conversation(turns, append), options);
  await executor.run();
  const snapshot = executor.getSnapshot();
  return { snapshot, megabytes: stringifySnapshot(snapshot).length / 1e6 };
}

(async () => {
  const sizes: Record<string, number[]> = {};
  for (const turns of [50, 100, 200]) {
    for (const [name, append, options] of [
      ['push', 'push', {}],
      ['$update', '$update', {}],
      ['push, long-run options', 'push', longRun],
      ['$update, long-run options', '$update', longRun],
    ] as const) {
      const { snapshot, megabytes } = await record(turns, append, options);
      (sizes[name] ??= []).push(megabytes);

      // Nothing is lost: every earlier list can still be read back.
      const middle = commitValueAt(snapshot.commitLog, turns / 2, 'messages') as Conversation['messages'];
      if (middle.length !== turns / 2) throw new Error(`${name}: read back ${middle.length} messages`);
    }
  }
  for (const [name, row] of Object.entries(sizes))
    console.log(name.padEnd(28), row.map((size) => `${size.toFixed(2)} MB`.padStart(10)).join(''));

  if (sizes['push'][2] < 50 * sizes['push, long-run options'][2]) throw new Error('expected a far smaller record');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
