import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { flowChart, FlowChartExecutor } from '../../../index.js';
import { workerRecorder, listenForRecorderEvents } from '../../../worker-recorders.js';

function pair() {
  const worker = new EventEmitter();
  const receiver = new EventEmitter();
  const events = [],
    replies = [];
  worker.postMessage = (m) => {
    events.push(m);
    receiver.emit('message', structuredClone(m));
  };
  receiver.postMessage = (m) => {
    replies.push(m);
    worker.emit('message', structuredClone(m));
  };
  return { worker, receiver, events, replies };
}
function setup(options = {}, n = 1) {
  const pairOfPorts = pair();
  const recorder = workerRecorder({ id: 'chosen', hooks: ['onEmit'], worker: pairOfPorts.worker, ...options });
  const executor = new FlowChartExecutor(
    flowChart(
      'Save',
      (s) => {
        for (let i = 0; i < n; i++) s.$emit('item', i);
        s.saved = true;
      },
      'save',
    ).build(),
  );
  executor.attachCombinedRecorder(recorder);
  return { ...pairOfPorts, recorder, executor };
}
afterEach(() => vi.useRealTimers());

it('limits outstanding deliveries across runs and ignores unrelated, malformed, crossed and duplicate replies', async () => {
  const { worker, executor, events, recorder } = setup({ maxPending: 1 }, 4);
  await executor.run();
  expect(events).toHaveLength(1);
  expect(recorder.stats()).toEqual({ sent: 1, pending: 1, done: 0, failed: 0, refused: 3, closed: false });
  const reply = { type: 'footprint:worker:ack:1', id: events[0].id, ok: true };
  for (const bad of [
    null,
    'noise',
    { ...reply, id: -1 },
    { ...reply, id: 2 },
    { ...reply, type: 'other' },
    { ...reply, ok: 1 },
    Object.create(reply),
  ])
    worker.emit('message', bad);
  expect(recorder.stats().pending).toBe(1);
  worker.emit('message', reply);
  await executor.drainObservers();
  await executor.run();
  worker.emit('message', reply);
  expect(recorder.stats()).toMatchObject({ sent: 2, pending: 1, done: 1, refused: 6 });
  worker.emit('message', { ...reply, id: events[1].id, ok: false });
  await executor.drainObservers();
  expect(recorder.stats()).toMatchObject({ done: 1, pending: 0, failed: 1 });
  recorder.close();
});

it('handles worker failures without copying raw exceptions or losing order across awaits', async () => {
  const { receiver, executor, replies, recorder } = setup({}, 3);
  const gate = Promise.withResolvers();
  const entered = [];
  const stop = listenForRecorderEvents(receiver, async (e) => {
    entered.push(e.payload.payload);
    if (e.seq === 0) {
      await gate.promise;
      throw Error('private detail');
    }
  });
  await executor.run();
  expect(entered).toEqual([0]);
  const drain = executor.drainObservers();
  gate.resolve();
  expect(await drain).toEqual({ done: 2, failed: 1, pending: 0 });
  expect(entered).toEqual([0, 1, 2]);
  expect(executor.getSnapshot().sharedState.saved).toBe(true);
  expect(replies.map((a) => a.ok)).toEqual([false, true, true]);
  expect(JSON.stringify(replies)).not.toContain('private detail');
  stop();
  stop();
  recorder.close();
});

it.each(['error', 'exit', 'close', 'messageerror'])(
  'a worker %s fails all pending events without replay or chart failure',
  async (name) => {
    const { worker, executor, events, recorder } = setup({}, 2);
    await executor.run();
    const draining = executor.drainObservers();
    worker.emit(name, new Error('do not export'));
    expect(await draining).toEqual({ done: 0, failed: 2, pending: 0 });
    expect(worker.eventNames()).toEqual([]);
    await executor.run();
    expect(executor.getSnapshot().sharedState.saved).toBe(true);
    expect(events).toHaveLength(2);
    expect(recorder.stats()).toEqual({ sent: 2, failed: 2, refused: 2, done: 0, closed: true, pending: 0 });
    expect(() => executor.attachCombinedRecorder(recorder)).toThrow(/fresh/);
    recorder.close();
  },
);

it('a short drain leaves work running, the transport deadline closes admission and late replies have no effect', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { executor, worker, events, recorder } = setup({ timeoutMs: 50 }, 2);
  await executor.run();
  expect((await executor.drainObservers({ timeoutMs: 0 })).pending).toBe(2);
  const draining = executor.drainObservers();
  await vi.advanceTimersByTimeAsync(50);
  expect(await draining).toEqual({ done: 0, failed: 2, pending: 0 });
  worker.emit('message', { type: 'footprint:worker:ack:1', id: events[0].id, ok: true });
  expect(recorder.stats()).toMatchObject({ failed: 2, done: 0, closed: true });
  expect(vi.getTimerCount()).toBe(0);
});

it('a post failure is accounted once without resending or inline fallback', async () => {
  const { worker, executor, recorder } = setup();
  worker.postMessage = () => {
    throw Error('message refused');
  };
  await executor.run();
  expect(recorder.stats()).toMatchObject({ sent: 0, done: 0, failed: 0, refused: 1, pending: 0 });
  expect(executor.getSnapshot().sharedState.saved).toBe(true);
  recorder.close();
});

it('refuses bad options without claiming the port and prevents two senders or receivers', () => {
  const { worker, receiver } = pair();
  const factory = (opts) => workerRecorder({ id: 'rec', worker, hooks: ['onWrite'], ...opts });
  for (const opts of [
    { id: ' ' },
    { hooks: [] },
    { hooks: ['clear'] },
    { hooks: ['__proto__'] },
    { timeoutMs: Infinity },
    { maxPending: 0 },
    { maxPending: 1.5 },
    { worker: null },
  ])
    expect(() => factory(opts)).toThrow();
  const recorder = factory();
  expect(() => factory()).toThrow(/fresh/);
  const stop = listenForRecorderEvents(receiver, () => {});
  expect(() => listenForRecorderEvents(receiver, () => {})).toThrow(/one/);
  expect(() => listenForRecorderEvents(null, () => {})).toThrow(/port/i);
  expect(() => listenForRecorderEvents(worker, null)).toThrow(/handler/);
  stop();
  recorder.close();
  expect(() => factory()).toThrow(/fresh/);
});

it('refuses malformed envelopes and allows no work after listener removal', async () => {
  const { receiver, replies } = pair();
  const hook = vi.fn();
  const stop = listenForRecorderEvents(receiver, hook);
  const message = {
    type: 'footprint:worker:event:1',
    id: 1,
    event: { seq: 0, method: 'onWrite', channel: 'flow', runId: 'r', runtimeStageId: 's', capturedAt: 2, payload: {} },
  };
  for (const m of [null, { type: 'noise' }, message, { ...message, id: 2, event: null }]) receiver.emit('message', m);
  stop();
  receiver.emit('message', { ...message, id: 3 });
  await new Promise((r) => setImmediate(r));
  expect(replies.map((r) => r.ok)).toEqual([false, false]);
  expect(hook).not.toHaveBeenCalled();
});

it('disposal cannot admit a competing listener while a handler has work outstanding', async () => {
  const { receiver, executor, recorder } = setup();
  const gate = Promise.withResolvers();
  const stop = listenForRecorderEvents(receiver, () => gate.promise);
  await executor.run();
  stop();
  try {
    expect(() => listenForRecorderEvents(receiver, () => {})).toThrow(/one/);
  } finally {
    gate.resolve();
    await executor.drainObservers();
  }
  recorder.close();
});

it('keeps the owner’s worker error handler after transport shutdown', () => {
  const { worker, recorder } = setup();
  const owner = vi.fn();
  worker.on('error', owner);
  recorder.close();
  worker.emit('error', new Error('late'));
  expect(owner).toHaveBeenCalledTimes(1);
});
