/** GuardedLogger: what the app's logger throws stays with the logger. Test type: unit, boundary. */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { disableDevMode, enableDevMode, flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { GuardedLogger } from '../../../../src/lib/engine/guardedLogger.js';
import type { ILogger } from '../../../../src/lib/engine/types.js';

const LEVELS = ['info', 'log', 'debug', 'error', 'warn'] as const;
const all = (fn: (...line: unknown[]) => unknown) =>
  Object.fromEntries(LEVELS.map((level) => [level, fn])) as unknown as ILogger;

afterEach(() => {
  disableDevMode();
  vi.restoreAllMocks();
});

describe.each(LEVELS)('GuardedLogger · %s', (level) => {
  it('hands the line on as it is, with the logger as `this`, and gives back what the logger gives', () => {
    const seen: unknown[] = [];
    const answer = Promise.resolve();
    const logger = all(function (this: unknown, ...line: unknown[]) {
      seen.push(this, ...line);
      return answer;
    });
    const context = { error: new Error('x') };
    expect(new GuardedLogger(logger)[level]('message', context)).toBe(answer);
    expect(seen[0]).toBe(logger);
    expect(seen.slice(1)).toEqual(['message', context]);
    expect(seen[2]).toBe(context);
  });

  it('keeps a throw to itself, whatever is thrown, and dev mode says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const thrown of [new Error('the log stream is closed'), null, Object.create(null)]) {
      const guarded = new GuardedLogger(
        all(() => {
          throw thrown;
        }),
      );
      expect(() => guarded[level]('message')).not.toThrow();
    }
    expect(warn).not.toHaveBeenCalled();

    enableDevMode();
    new GuardedLogger(
      all(() => {
        throw new Error('the log stream is closed');
      }),
    )[level]('message');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe(
      `[footprint] the chart's logger threw in ${level}: Error: the log stream is closed`,
    );
  });
});

it('a step keeps its error with catchError when the logger throws', async () => {
  const chart = flowChart<{ failure?: unknown; after?: boolean }>('A', () => undefined, 'a')
    .setLogger(
      all(() => {
        throw new Error('the log stream is closed');
      }),
    )
    .addFunction(
      'Call',
      () => {
        throw new Error('upstream failed');
      },
      'call',
    )
    .catchError({ into: 'failure' })
    .addFunction(
      'After',
      (s) => {
        s.after = true;
      },
      'after',
    )
    .build();
  const executor = new FlowChartExecutor(chart);
  await executor.run();
  expect(executor.getSnapshot().sharedState).toMatchObject({ after: true, failure: { message: 'upstream failed' } });
});
