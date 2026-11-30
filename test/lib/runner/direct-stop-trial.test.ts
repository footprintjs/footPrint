import { expect, it } from 'vitest';

import { createRunLifecycle, flowChart } from '../../../src/index.js';
import { watchDirectStop } from '../../../src/lib/runner/directStopTrial.js';

function mountedStop(mode: 'normal' | 'retry-first' | 'retry-second' | 'local') {
  const nativeError = new Error('first attempt');
  let attempts = 0;
  const builder = flowChart(
    'Stop',
    (_scope, stop) => {
      attempts++;
      if (mode === 'retry-second' && attempts === 1) throw nativeError;
      stop();
      stop('display reason');
      if (mode === 'retry-first' && attempts === 1) throw nativeError;
    },
    'stop',
  );
  if (mode.startsWith('retry')) builder.retry({ attempts: 2 });
  const child = builder.build();
  const chart = flowChart('Seed', () => undefined, 'seed')
    .addSubFlowChartNext('pass', child, 'Pass', { propagateBreak: mode !== 'local' })
    .addFunction('After pass', () => 'continued', 'after')
    .build();
  const owner = createRunLifecycle(chart, { runnerId: 'direct-stop-native' });
  const mount = chart.root.next;
  if (!mount) throw new Error('Expected an authored mount');
  return { chart, child, mount, owner, attempts: () => attempts };
}

it('takes the native mounted stop before owned cleanup and preserves the selected error', async () => {
  const { chart, child, mount, owner } = mountedStop('normal');
  const disposition = new Error('chosen body failure');
  const cleanup = new Error('secondary cleanup failure');
  const order: string[] = [];
  const promise = owner.withRun(async (run) => {
    const watch = watchDirectStop(run, chart.root, mount, child.root);
    expect(() => watchDirectStop(run, chart.root, mount, child.root)).toThrow(TypeError);
    run.onFinalize((end) => {
      order.push(end.kind);
    });
    run.onFinalize(() => {
      throw cleanup;
    });
    await run.execute({ kind: 'run' });
    expect(watch.take({ ...run })).toBeUndefined();
    expect(watch.take(run)).toEqual({ attempt: 1, stageOccurrence: 'pass/stop#2', mountOccurrence: 'pass#1' });
    expect(watch.take(run)).toBeUndefined();
    order.push('chosen');
    throw disposition;
  });
  await expect(promise).rejects.toBe(disposition);
  expect(order).toEqual(['chosen', 'failed']);
});

it.each([
  ['retry-first', undefined, 2],
  ['retry-second', 2, 2],
  ['local', undefined, 1],
] as const)('qualifies %s by original attempt and native propagation', async (mode, attempt, attempts) => {
  const fixture = mountedStop(mode);
  const { chart, child, mount, owner } = fixture;
  await owner.withRun(async (run) => {
    const watch = watchDirectStop(run, chart.root, mount, child.root);
    await run.execute({ kind: 'run' });
    expect(watch.take(run)?.attempt).toBe(attempt);
  });
  expect(fixture.attempts()).toBe(attempts);
});

it('refuses a revoked, finished, foreign or late request', async () => {
  const { chart, child, mount, owner } = mountedStop('normal');
  const signal = new AbortController();
  await owner.withRun(async (run) => {
    expect(() => watchDirectStop({ ...run }, chart.root, mount, child.root)).toThrow(TypeError);
    const watch = watchDirectStop(run, chart.root, mount, child.root);
    const execution = run.execute({ kind: 'run', options: { env: { signal: signal.signal } } });
    expect(() => watchDirectStop(run, chart.root, mount, child.root)).toThrow(TypeError);
    await execution;
    signal.abort(new Error('before private take'));
    expect(watch.take(run)).toBeUndefined();
  });
  await owner.withRun(async (run) => {
    const watch = watchDirectStop(run, chart.root, mount, child.root);
    await run.execute({ kind: 'run' });
    await run.finish();
    expect(watch.take(run)).toBeUndefined();
  });
});
