import { expect } from 'vitest';
import { memorySink } from 'foottrace/write';
import { FlowChartExecutor, flowChart } from '../../index.js';
export async function recording(commitValues = 'full', hidden = 'one') {
  const sink = memorySink();
  const chart = flowChart(
    'Seed',
    (s) => {
      s.present = 1;
      s.deleted = 'before';
      s.secret = hidden;
    },
    'seed',
  )
    .addFunction(
      'Update',
      (s) => {
        s.present = 2;
        delete s.deleted;
      },
      'update',
    )
    .build();
  const executor = new FlowChartExecutor(chart, { sink, commitValues });
  executor.setRedactionPolicy({ keys: ['secret'] });
  await executor.run();
  const live = executor.getSnapshot({ redact: true });
  return {
    live,
    entries: JSON.parse(JSON.stringify(sink.entries)),
    rootId: live.runId,
    queries: [
      { name: 'current', kind: 'value', key: 'present' },
      { name: 'deleted', kind: 'value', key: 'deleted' },
      { name: 'never', kind: 'value', key: 'never-written' },
      { name: 'hidden', kind: 'value', key: 'secret' },
      { name: 'fold', kind: 'state' },
    ],
    assertEqual: (actual, expected) => expect(actual).toEqual(expected),
  };
}
