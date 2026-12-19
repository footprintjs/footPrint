import { decide, derive, flowChart, FlowChartExecutor, ref } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import { RecordFrame } from 'foottrace/write';

type Checkout = {
  queuedMs?: number;
  waitLimitMs?: number;
  timedOut?: boolean | null;
  status?: string;
};

async function main() {
  if (typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived !== 'function') {
    console.log('This example requires a Foottrace writer with recorded computations.');
    return;
  }
  const chart = flowChart<Checkout>(
    'Measure wait',
    (s) => {
      s.queuedMs = 805;
    },
    'measure',
  )
    .addFunction(
      'Read store policy',
      (s) => {
        s.waitLimitMs = 750;
      },
      'policy',
    )
    .addFunction(
      'Check wait',
      (s) => {
        derive(s, 'timedOut', { queuedMs: { gt: ref('waitLimitMs') } });
      },
      'compare',
    )
    .addDeciderFunction(
      'Choose next step',
      (s) =>
        decide(
          s,
          [
            { when: { timedOut: { eq: true } }, then: 'late' },
            { when: { timedOut: { eq: false } }, then: 'within' },
          ],
          'investigate',
        ),
      'route',
    )
    .addFunctionBranch('late', 'Pause', (s) => {
      s.status = 'paused';
    })
    .addFunctionBranch('within', 'Continue', (s) => {
      s.status = 'within limit';
    })
    .addFunctionBranch('investigate', 'Check policy', (s) => {
      s.status = 'unknown';
    })
    .setDefault('investigate')
    .end()
    .build();

  const run = new FlowChartExecutor(chart, {
    readTracking: 'full',
    writeProvenance: 'reads-prefix',
    readSources: true,
    captureCoverage: true,
  });
  run.attachCombinedRecorder(controlDepRecorder());
  await run.run();
  // Private synthetic replay only. A default snapshot includes live state.
  const saved = JSON.stringify(run.getSnapshot());
  const reopened = JSON.parse(saved);
  console.log(reopened.sharedState.status);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
