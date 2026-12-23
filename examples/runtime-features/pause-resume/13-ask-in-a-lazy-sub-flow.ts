/**
 * Pause/Resume — a question inside a lazy sub-flow
 *
 * The refund chart is loaded only when a run needs it. It asks for an
 * approval. The answer comes later, to a new executor, which has not loaded
 * the refund chart yet: `resume()` loads it again first, then goes on.
 *
 *     Read ─► Route ─┬─► refund (LAZY): Check ─► Approve (PAUSE) ─► Send ─┬─► Close
 *                    └─► reply                                            ┘
 *
 * ## If the chart cannot be loaded
 *
 * `resume()` rejects with the loader's error before it touches anything, so
 * the question stays open: answer the same checkpoint again.
 *
 * Run: npx tsx examples/runtime-features/pause-resume/13-ask-in-a-lazy-sub-flow.ts
 */

import type { FlowChart, FlowchartCheckpoint } from 'footprintjs';
import { flowChart, FlowChartExecutor } from 'footprintjs';

interface RefundState {
  amount?: number;
  approvedBy?: string;
  sent?: string;
  [key: string]: unknown;
}

interface TicketState {
  kind: string;
  refund?: string;
  closed?: boolean;
  [key: string]: unknown;
}

const buildRefundChart = (): FlowChart =>
  flowChart<RefundState>(
    'Check',
    (scope) => {
      scope.amount = 4200;
    },
    'check',
  )
    .addPausableFunction(
      'Approve',
      {
        execute: (scope) => ({ reason: `Refund ${scope.amount}?` }),
        resume: (scope, answer) => {
          scope.approvedBy = (answer as { by: string }).by;
        },
      },
      'approve',
    )
    .addFunction(
      'Send',
      (scope) => {
        scope.sent = `${scope.amount}, approved by ${scope.approvedBy}`;
      },
      'send',
    )
    .build();

const loads: string[] = [];
let offline = false;

/** In an app: `() => import('./refund.js').then((m) => m.refundChart)`. */
async function loadRefundChart(): Promise<FlowChart> {
  loads.push(offline ? 'failed' : 'loaded');
  if (offline) throw new Error('no network');
  return buildRefundChart();
}

const chart = flowChart<TicketState>(
  'Read',
  (scope) => {
    scope.kind = 'refund';
  },
  'read',
)
  .addDeciderFunction('Route', (scope) => scope.kind, 'route')
  .addLazySubFlowChartBranch('refund', loadRefundChart, 'Refund', {
    outputMapper: (sf: RefundState) => ({ refund: sf.sent }),
  })
  .addFunctionBranch('reply', 'Reply', () => undefined)
  .end()
  .addFunction(
    'Close',
    (scope) => {
      scope.closed = true;
    },
    'close',
  )
  .build();

(async () => {
  const first = new FlowChartExecutor(chart);
  await first.run();
  const stored = JSON.stringify(first.getCheckpoint());

  const answer = async (): Promise<FlowChartExecutor> => {
    const executor = new FlowChartExecutor(chart);
    await executor.resume(JSON.parse(stored) as FlowchartCheckpoint, { by: 'maya' });
    return executor;
  };

  offline = true;
  const problem = await answer().then(
    () => 'none',
    (error: Error) => error.message,
  );
  offline = false;
  const state = (await answer()).getSnapshot().sharedState as unknown as TicketState;

  console.log(`the first answer: ${problem}`);
  console.log(`the second answer: ${state.refund}, closed: ${state.closed}`);

  // The run this example promises — checked, so running it is a test.
  const ok =
    problem === 'no network' &&
    state.refund === '4200, approved by maya' &&
    state.closed === true &&
    loads.join() === 'loaded,failed,loaded';
  if (!ok) throw new Error(`unexpected run: ${JSON.stringify({ problem, state, loads })}`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
