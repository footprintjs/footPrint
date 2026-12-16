import { memorySink } from 'foottrace/write';
import { expect, it } from 'vitest';
import { FlowChartExecutor, interrupt } from '../index.js';
import { compareDelivery, comparePauseResume, runScenario, savedReadback } from '../testing.js';
import { chart, scenario } from './scenario/fixture.mjs';

const signal = () => {
  try {
    interrupt({}, { reason: 'Confirm the comparison' });
  } catch (error) {
    return error;
  }
  throw Error('missing test interrupt');
};

it.each(['same', 'cross'])('does not accept an interrupted answer in a %s arm', async (mode) => {
  const original = signal();
  const stop = async () => {
    throw original;
  };
  const observe = () => 1;
  const test = scenario({ mode, answer: stop, observe });
  await expect(comparePauseResume(test)).rejects.toBe(original);
  await expect(runScenario({ ...test, fresh: () => test.fresh('pause') })).rejects.toBe(original);
  await expect(comparePauseResume(scenario({ mode, resumeOptions: stop }))).rejects.toBe(original);
});

it('an interrupted assertion never certifies a comparison or a saved read', async () => {
  const original = signal();
  const assertEqual = () => {
    throw original;
  };
  const options = scenario({ assertEqual });
  await expect(comparePauseResume(options)).rejects.toBe(original);
  await expect(compareDelivery({ ...options, fresh: () => options.fresh('direct') })).rejects.toBe(original);
  const sink = memorySink();
  const executor = new FlowChartExecutor(chart('direct'), { sink });
  await executor.run();
  const live = executor.getSnapshot();
  await expect(
    savedReadback({
      live,
      entries: sink.entries,
      rootId: live.logAddress.logRunId,
      queries: [{ name: 'state', kind: 'state' }],
      assertEqual,
    }),
  ).rejects.toBe(original);
});
