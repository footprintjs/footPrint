/**
 * A step that fails is told to `onError` before the logger is called.
 *
 * The logger is the app's own code. One that throws (a `JSON.stringify` of an error that holds itself) used to take the
 * event, and the narrative's error line, with it: for a decider, a selector and a per-item step.
 */
import { describe, expect, it } from 'vitest';

import type { FlowChart } from '../../../../src/index.js';
import { flowChart, FlowChartExecutor } from '../../../../src/index.js';

const circular = Object.assign(new Error('upstream failed'), { self: undefined as unknown });
circular.self = circular;
const fail = (): never => {
  throw circular;
};
const start = () => flowChart<{ list?: string[] }>('A', () => {}, 'a');
const item = flowChart('One', () => {}, 'one').build();

const steps: Record<string, () => FlowChart> = {
  'a plain step': () => start().addFunction('Call', fail, 'call').build(),
  'a decider': () =>
    start()
      .addDeciderFunction('Call', fail, 'call')
      .addFunctionBranch('x', 'X', () => {})
      .end()
      .build(),
  'a selector': () =>
    start()
      .addSelectorFunction('Call', fail, 'call')
      .addFunctionBranch('x', 'X', () => {})
      .end()
      .build(),
  'a per-item step': () =>
    start()
      .addParallelForEach('Call', 'call', { items: fail, branch: () => item, maxBranches: 2, into: 'list' })
      .build(),
  'a lazy mount': () => start().addLazySubFlowChartNext('call', fail, 'Call').build(),
};

/** Runs a chart with a logger whose `error` does `log`, and gives the order in which the failure was told. */
async function toldBy(chart: FlowChart, log: (context: unknown) => unknown) {
  const told: string[] = [];
  const quiet = () => {};
  const executor = new FlowChartExecutor({
    ...chart,
    logger: {
      info: quiet,
      log: quiet,
      debug: quiet,
      warn: quiet,
      error: (_message: unknown, context: unknown) => {
        told.push('logger');
        log(context);
      },
    },
  } as FlowChart);
  executor.enableNarrative();
  executor.attachFlowRecorder({ id: 'told', onError: () => told.push('onError') });
  const rejected: unknown = await executor.run().then(
    () => undefined,
    (error: unknown) => error,
  );
  const lines = executor.getNarrativeEntries().filter((entry) => entry.text.includes('upstream failed'));
  return { told, rejected, lines: lines.length };
}

describe.each(Object.entries(steps))('%s that fails', (_name, build) => {
  it('tells the event, then the logger', async () => {
    const { told, rejected, lines } = await toldBy(build(), () => {});
    expect(told.slice(0, 2)).toEqual(['onError', 'logger']);
    expect(rejected).toBe(circular);
    expect(lines).toBe(1);
  });

  it('keeps its event and its line in the story when the logger throws', async () => {
    const { told, lines, rejected } = await toldBy(build(), (context) => JSON.stringify([context, circular]));
    expect(told.slice(0, 2)).toEqual(['onError', 'logger']);
    expect(lines).toBe(1);
    expect(rejected, "the run ends with the step's error, not the logger's").toBe(circular);
  });
});
