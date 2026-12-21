import { expect, it, vi } from 'vitest';
import { decide, flowChart, FlowChartExecutor, select } from '../../index.js';
import { compareDelivery } from '../../testing.js';
import { chart } from '../scenario/fixture.mjs';
import { eventLog, OBSERVER_ID } from './events.ts';

const fixture = (create = () => chart('direct')) => ({
  fresh: () => ({ executor: new FlowChartExecutor(create()) }),
  observe: (snapshot) => snapshot.sharedState,
  assertEqual: (actual, expected) => expect(actual).toEqual(expected),
});

it.each([2, 20])('compares every occurrence, rule hit, default and loop in %i passes', async (rounds) => {
  const input = fixture(() => chart('direct', rounds));
  const { inline, deferred, controller } = await compareDelivery(input);
  expect(inline.events).toEqual(deferred.events);
  expect(deferred.drain).toMatchObject({ pending: 0, failed: 0 });
  expect(inline.snapshot.observerStats).toBeUndefined();
  expect(deferred.snapshot.observerStats).toMatchObject({ depth: 0, drops: 0, terminalStranded: 0 });
  expect(deferred.events.filter((e) => e.hook === 'loop')).toHaveLength(rounds - 1);
  expect(inline.events.filter((e) => e.hook === 'decision').map((e) => e.rule)).toEqual([
    ...Array(rounds - 1).fill(0),
    'default',
  ]);
  expect(controller.getSnapshot().commitLog).toHaveLength(3);
  const limit = inline.events.length;
  await expect(compareDelivery({ ...input, maxEvents: limit })).resolves.toBeDefined();
  await expect(compareDelivery({ ...input, maxEvents: limit - 1 })).rejects.toMatchObject({
    reason: 'delivery-event-limit',
  });
});

it('does not infer a rule from a plain branch choice', async () => {
  const { inline } = await compareDelivery(
    fixture(() =>
      flowChart('Seed', () => {}, 'seed')
        .addDeciderFunction('Route', () => 'a', 'route')
        .addFunctionBranch('a', 'A', () => {})
        .end()
        .build(),
    ),
  );
  expect(inline.events.find((e) => e.hook === 'decision')).toMatchObject({ rule: 'unknown' });
});

it.each([
  ['a matched rule', [{ when: () => true, then: 'aa' }]],
  ['the default of decide()', []],
])('credits no rule when the id of %s names no branch', async (_name, rules) => {
  const { inline, deferred } = await compareDelivery(
    fixture(() =>
      flowChart('Seed', () => {}, 'seed')
        .addDeciderFunction('Route', (scope) => decide(scope, rules, 'bb'), 'route')
        .addFunctionBranch('a', 'A', () => {})
        .setDefault('a')
        .end()
        .build(),
    ),
  );
  for (const { events } of [inline, deferred])
    expect(events.find((e) => e.hook === 'decision')).toMatchObject({ chosen: 'A', rule: 'none' });
});

it.each([0, 1, 2])('preserves native selection evidence for %i matches', async (count) => {
  const { deferred } = await compareDelivery(
    fixture(() =>
      flowChart(
        'Seed',
        (s) => {
          s.count = count;
        },
        'seed',
      )
        .addSelectorFunction(
          'Pick',
          (s) =>
            select(s, [
              { when: { count: { gte: 1 } }, then: 'a' },
              { when: { count: { gte: 2 } }, then: 'b' },
            ]),
          'pick',
        )
        .addFunctionBranch('a', 'A', () => {})
        .addFunctionBranch('b', 'B', () => {})
        .end()
        .build(),
    ),
  );
  expect(deferred.events.find((e) => e.hook === 'selection')).toMatchObject({ rules: [0, 1].slice(0, count) });
});

it('rejects changed event order or identity even with an identical final observation', async () => {
  let n = 0;
  await expect(compareDelivery(fixture(() => flowChart('Work', () => {}, 'work-' + n++).build()))).rejects.toThrow(
    'control events differ',
  );
});

it('keeps the original failure and detaches its own listener', async () => {
  const original = Error('chart failed');
  const executor = new FlowChartExecutor(
    flowChart(
      'Work',
      () => {
        throw original;
      },
      'work',
    ).build(),
  );
  await expect(compareDelivery({ ...fixture(), fresh: () => ({ executor }) })).rejects.toBe(original);
  expect(executor.getFlowRecorders().map((r) => r.id)).not.toContain(OBSERVER_ID);
});

it('refuses an interrupted run, a reused executor, a conflicting listener and a deferred dispatcher', async () => {
  await expect(compareDelivery(fixture(() => chart('pause')))).rejects.toMatchObject({ reason: 'delivery-arm-paused' });
  const arm = fixture().fresh();
  const input = { ...fixture(), fresh: () => arm };
  await expect(compareDelivery(input)).rejects.toMatchObject({ reason: 'factory-reused-executor' });
  arm.executor.attachFlowRecorder({ id: OBSERVER_ID, onStageExecuted() {} });
  await expect(compareDelivery(input)).rejects.toMatchObject({ reason: 'delivery-recorder-conflict' });
  const scope = fixture().fresh();
  scope.executor.attachScopeRecorder({ id: OBSERVER_ID, onRead() {} });
  await expect(compareDelivery({ ...input, fresh: () => scope })).rejects.toMatchObject({
    reason: 'delivery-recorder-conflict',
  });
  const other = fixture().fresh();
  other.executor.attachFlowRecorder(
    { id: 'earlier', onStageExecuted() {} },
    { delivery: 'deferred', capture: 'summary' },
  );
  await expect(compareDelivery({ ...input, fresh: () => other })).rejects.toMatchObject({
    reason: 'delivery-recorder-conflict',
  });
});

it('reports failed drains or an unconfirmed tier before testing business observations', async () => {
  const assertEqual = vi.fn();
  for (const drain of [
    { pending: 1, failed: 0 },
    { pending: 0, failed: 1 },
  ]) {
    const arm = fixture().fresh();
    vi.spyOn(arm.executor, 'drainObservers').mockResolvedValue({ ...drain, done: 0 });
    await expect(compareDelivery({ ...fixture(), fresh: () => arm, assertEqual })).rejects.toMatchObject({
      reason: 'delivery-incomplete',
    });
  }
  const fresh = () => {
    const arm = fixture().fresh();
    const attach = arm.executor.attachFlowRecorder.bind(arm.executor);
    arm.executor.attachFlowRecorder = (recorder) => attach(recorder);
    return arm;
  };
  await expect(compareDelivery({ ...fixture(), fresh, assertEqual })).rejects.toMatchObject({
    reason: 'delivery-tier-unconfirmed',
  });
  expect(assertEqual).not.toHaveBeenCalled();
});

it('retains original observation errors and refuses booleans or invalid bounds', async () => {
  const original = Error('not the same value');
  await expect(
    compareDelivery({
      ...fixture(),
      assertEqual: async () => {
        throw original;
      },
    }),
  ).rejects.toBe(original);
  await expect(compareDelivery({ ...fixture(), assertEqual: () => true })).rejects.toMatchObject({
    reason: 'boolean-comparator-is-not-an-assertion',
  });
  await expect(compareDelivery({ ...fixture(), maxEvents: Infinity })).rejects.toMatchObject({
    reason: 'invalid-delivery-limit',
  });
});

it('withholds an empty or degraded projection even after another valid stage', () => {
  const log = eventLog(5);
  expect(log.read).toThrow('delivery-not-witnessed');
  log.recorder.onStageExecuted({});
  log.recorder.onStageExecuted({ traversalContext: { runtimeStageId: 'later#1' } });
  expect(log.read).toThrow('delivery-event-unavailable');
});
