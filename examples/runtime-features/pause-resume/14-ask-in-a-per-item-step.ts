/**
 * Pause/Resume — a question for some items of a list
 *
 * Every invoice gets its own chart. A small one is paid at once. A large one
 * asks first. The answers come later, one by one, each to a new executor.
 *
 *     Read ─► Pay each (addParallelForEach) ─► Report
 *                 └─ per invoice: Check ─► Approve (PAUSE if large) ─► Pay
 *
 * ## What the checkpoint holds
 *
 * The invoices that still wait, and what the finished ones gave. So a paid
 * invoice is never paid again, also when the list has changed in the meantime.
 * `branch(item, index)` is called again for each invoice that waits, with the
 * item from the checkpoint: let it depend on nothing else.
 *
 * Run: npx tsx examples/runtime-features/pause-resume/14-ask-in-a-per-item-step.ts
 */

import type { FlowChart, FlowchartCheckpoint } from 'footprintjs';
import { flowChart, FlowChartExecutor } from 'footprintjs';

interface Invoice {
  id: string;
  amount: number;
}

interface PaymentState {
  item: Invoice;
  approvedBy?: string;
  [key: string]: unknown;
}

interface BillingState {
  invoices: Invoice[];
  outcomes: string[];
  report?: string;
  [key: string]: unknown;
}

const paid: string[] = [];

const paymentChart = (invoice: Invoice): FlowChart =>
  flowChart<PaymentState>('Check', () => undefined, 'check')
    .addPausableFunction(
      'Approve',
      {
        execute: () => (invoice.amount > 1000 ? { question: `Pay ${invoice.amount} for ${invoice.id}?` } : undefined),
        resume: (scope, answer) => {
          scope.approvedBy = (answer as { by: string }).by;
        },
      },
      'approve',
    )
    .addFunction(
      'Pay',
      (scope) => {
        paid.push(invoice.id);
        return `${invoice.id}: ${scope.approvedBy ?? 'no approval needed'}`;
      },
      'pay',
    )
    .build();

const chart = flowChart<BillingState>(
  'Read',
  (scope) => {
    scope.invoices = [
      { id: 'A', amount: 4200 },
      { id: 'B', amount: 90 },
      { id: 'C', amount: 7000 },
    ];
  },
  'read',
)
  .addParallelForEach('Pay each', 'pay-each', {
    items: (scope) => scope.invoices,
    maxBranches: 10,
    branch: paymentChart,
    into: 'outcomes',
  })
  .addFunction(
    'Report',
    (scope) => {
      scope.report = scope.outcomes.join(' | ');
    },
    'report',
  )
  .build();

(async () => {
  const first = new FlowChartExecutor(chart);
  await first.run();
  const questions: string[] = [];
  let checkpoint = first.getCheckpoint();
  let last = first;

  for (const by of ['maya', 'liam']) {
    questions.push((checkpoint!.pauseData as { question: string }).question);
    const stored = JSON.stringify(checkpoint);
    last = new FlowChartExecutor(chart);
    await last.resume(JSON.parse(stored) as FlowchartCheckpoint, { by });
    checkpoint = last.getCheckpoint();
  }
  const { report } = last.getSnapshot().sharedState as unknown as BillingState;

  questions.forEach((question) => console.log(question));
  console.log(report);
  console.log(`paid in this order: ${paid.join(', ')}`);

  // The run this example promises — checked, so running it is a test.
  const ok =
    questions.join() === 'Pay 4200 for A?,Pay 7000 for C?' &&
    report === 'A: maya | B: no approval needed | C: liam' &&
    paid.join() === 'B,A,C';
  if (!ok) throw new Error(`unexpected run: ${JSON.stringify({ questions, report, paid })}`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
