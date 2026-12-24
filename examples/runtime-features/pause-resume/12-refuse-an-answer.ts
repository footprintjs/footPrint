/**
 * Pause/Resume — refuse an answer
 *
 * Two people must sign off a payment, in parallel. Each question takes an
 * answer from one named person only. An answer from anybody else is refused:
 * `resume()` rejects, nothing is paid, and the same question can be answered
 * again.
 *
 *     Prepare ─┬─► [ Finance: Ask (PAUSE) ] ─┬─► Pay
 *              └─► [ Legal:   Ask (PAUSE) ] ─┘
 *
 * ## Why not just throw
 *
 * A step that throws inside a branch is a FAILED BRANCH: the fork keeps the
 * failure there and the run goes on. That is right for work that failed. For
 * an answer that was not accepted it would close the question, and Pay would
 * run without that sign-off. `refuseAnswer(scope, error)` ends the resume instead,
 * wherever the step is.
 *
 * Run: npx tsx examples/runtime-features/pause-resume/12-refuse-an-answer.ts
 */

import type { FlowChart, FlowchartCheckpoint } from 'footprintjs';
import { flowChart, FlowChartExecutor, refuseAnswer } from 'footprintjs';

interface SignOff {
  by: string;
}

interface AskScope {
  signedBy?: string;
  [key: string]: unknown;
}

interface PaymentState {
  amount: number;
  finance?: string;
  legal?: string;
  paid?: string;
  [key: string]: unknown;
}

/** Asks for a sign-off that only `person` can give. */
function signOff(person: string): FlowChart {
  return flowChart<AskScope>(
    'Ask',
    {
      execute: () => ({ reason: `${person}, do you sign off?` }),
      resume: (scope, answer) => {
        const { by } = answer as SignOff;
        if (by !== person) refuseAnswer(scope, new Error(`${by} cannot sign off for ${person}`));
        scope.signedBy = by;
      },
    },
    'ask',
  ).build();
}

const chart = flowChart<PaymentState>(
  'Prepare',
  (scope) => {
    scope.amount = 4200;
  },
  'prepare',
)
  .addSubFlowChart('finance', signOff('maya'), 'Finance', {
    outputMapper: (sf: AskScope) => ({ finance: sf.signedBy }),
  })
  .addSubFlowChart('legal', signOff('noor'), 'Legal', {
    outputMapper: (sf: AskScope) => ({ legal: sf.signedBy }),
  })
  .addFunction(
    'Pay',
    (scope) => {
      scope.paid = `${scope.amount}, signed by ${scope.finance} and ${scope.legal}`;
    },
    'pay',
  )
  .build();

(async () => {
  const refused: string[] = [];
  const first = new FlowChartExecutor(chart);
  await first.run();
  let stored = JSON.stringify(first.getCheckpoint());

  /** One answer, on a new executor, from the stored question. A refused answer leaves the stored question as it is. */
  const answer = async (by: string): Promise<FlowChartExecutor> => {
    const executor = new FlowChartExecutor(chart);
    try {
      await executor.resume(JSON.parse(stored) as FlowchartCheckpoint, { by });
      if (executor.isPaused()) stored = JSON.stringify(executor.getCheckpoint());
    } catch (error) {
      refused.push((error as Error).message);
    }
    return executor;
  };

  await answer('eve'); // refused: the first question waits for maya
  await answer('maya'); // accepted: the second question is asked
  await answer('maya'); // refused: that one waits for noor
  const state = (await answer('noor')).getSnapshot().sharedState as unknown as PaymentState;

  console.log(`refused: ${refused.join('; ')}`);
  console.log(`paid: ${state.paid}`);

  // The run this example promises — checked, so running it is a test.
  const ok =
    JSON.stringify(refused) === JSON.stringify(['eve cannot sign off for maya', 'maya cannot sign off for noor']) &&
    state.paid === '4200, signed by maya and noor';
  if (!ok) throw new Error(`unexpected run: ${JSON.stringify({ refused, state })}`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
