import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { CompositeRecorder, flowChart, FlowChartExecutor } from '../../../index.js';
import { listenForRecorderEvents, workerRecorder } from '../../../worker-recorders.js';

function channel() {
  const host = new EventEmitter();
  const port = new EventEmitter();
  const posted = [];
  host.postMessage = (message) => {
    posted.push(structuredClone(message));
    port.emit('message', structuredClone(message));
  };
  port.postMessage = (message) => host.emit('message', structuredClone(message));
  return { host, port, posted };
}
const create = (worker, opts = {}) => workerRecorder({ id: 'sink', worker, hooks: ['onEmit'], ...opts });
const run = () =>
  new FlowChartExecutor(
    flowChart(
      'Save',
      (s) => {
        s.$emit('event', { n: 1 });
        s.saved = true;
      },
      'save',
    ).build(),
  );

describe('worker recorder delivery', () => {
  it('leaves the caller in control of waiting for the acknowledgement', async () => {
    const { host, port } = channel();
    const held = Promise.withResolvers();
    const seen = [];
    const stop = listenForRecorderEvents(port, async (event) => {
      seen.push(event);
      await held.promise;
    });
    const observer = create(host);
    const executor = run();
    executor.attachCombinedRecorder(observer);
    await executor.run();
    expect(executor.getSnapshot().sharedState.saved).toBe(true);
    expect((await executor.drainObservers({ timeoutMs: 0 })).pending).toBe(1);
    expect(seen).toMatchObject([{ method: 'onEmit', channel: 'emit', seq: 0, payload: { name: 'event' } }]);
    held.resolve();
    expect(await executor.drainObservers()).toEqual({ done: 1, failed: 0, pending: 0 });
    expect(observer.stats()).toMatchObject({ sent: 1, done: 1, pending: 0, failed: 0, refused: 0 });
    stop();
    observer.close();
    expect(host.listenerCount('message') + port.listenerCount('message')).toBe(0);
  });
  it.each(['inline', 'worker'])('refuses a %s override before disturbing an existing recorder', async (delivery) => {
    const { host } = channel();
    const observer = create(host);
    const executor = run();
    const seen = [];
    executor.attachEmitRecorder({ id: 'sink', onEmit: (e) => seen.push(e.name) });
    expect(() => executor.attachCombinedRecorder(observer, { delivery })).toThrow(/worker/i);
    await executor.run();
    expect(seen).toEqual(['event']);
    observer.close();
  });
  it('refuses copied transports before queue creation and keeps the original usable', async () => {
    const { host, port } = channel();
    const observer = create(host);
    const executor = run();
    const seen = [];
    const stop = listenForRecorderEvents(port, (event) => seen.push(event.method));
    try {
      expect(() => executor.attachCombinedRecorder({ ...observer })).toThrow(/workerRecorder/);
      expect(() => executor.attachEmitRecorder({ ...observer }, { delivery: 'deferred' })).toThrow(/workerRecorder/);
      expect(executor.getSnapshot().observerStats).toBeUndefined();
      expect(observer.delivery).toBe('deferred');
      executor.attachCombinedRecorder(observer, { delivery: 'deferred' });
      await executor.run();
      await executor.drainObservers();
      expect(seen).toEqual(['onEmit']);
      expect(observer.stats()).toMatchObject({ sent: 1, done: 1, pending: 0 });
    } finally {
      stop();
      observer.close();
    }
  });
  it('refuses to be wrapped in a composite, which could not reach its worker', () => {
    const { host } = channel();
    const observer = create(host);
    expect(() => new CompositeRecorder('bundle', [{ id: 'plain', onEmit: () => undefined }, observer])).toThrow(
      /workerRecorder/,
    );
    expect(() => new CompositeRecorder('bundle', [{ ...observer }])).toThrow(/workerRecorder/);
    observer.close();
  });
  it('reads a computed child once and keeps the recorder it checked', () => {
    const worker = create(channel().host);
    const plain = { id: 'plain' };
    let reads = 0;
    const children = [plain];
    Object.defineProperty(children, 0, { get: () => (++reads === 1 ? plain : worker) });
    try {
      const composite = new CompositeRecorder('bundle', children);
      expect(composite.getChildren()[0]).toBe(plain);
      expect(reads).toBe(1);
    } finally {
      worker.close();
    }
  });
  it('rejects a worker supplied by the child iterator even when the indexed child is ordinary', () => {
    const worker = create(channel().host);
    const children = [{ id: 'plain' }];
    children[Symbol.iterator] = () => [worker].values();
    try {
      expect(() => new CompositeRecorder('bundle', children)).toThrow(/workerRecorder/);
    } finally {
      worker.close();
    }
  });
  it('protects composite membership while leaving the input array and child state mutable', async () => {
    const worker = create(channel().host);
    const child = {
      id: 'counter',
      count: 0,
      onEmit() {
        this.count++;
      },
    };
    const input = [child];
    const composite = new CompositeRecorder('bundle', input);
    try {
      input.pop();
      expect(() => composite.getChildren().push(worker)).toThrow(TypeError);
      expect(() => composite.getChildren().splice(0, 1, worker)).toThrow(TypeError);
      expect(composite.getChildren()).toEqual([child]);
      const executor = run();
      executor.attachScopeRecorder(composite);
      await executor.run();
      expect(child.count).toBe(1);
    } finally {
      worker.close();
    }
  });
  it('requires the worker factory for worker delivery', () => {
    expect(() => run().attachFlowRecorder({ id: 'fake', onRunEnd: () => undefined }, { delivery: 'worker' })).toThrow(
      /workerRecorder/,
    );
  });
});

it.each([{ capture: 'ref' }, { overflow: 'block' }])(
  'refuses unsafe queue settings at either attach position %j',
  async (unsafe) => {
    const { host } = channel();
    const observer = create(host);
    const executor = run();
    expect(() => executor.attachCombinedRecorder(observer, unsafe)).toThrow(/Worker/);
    expect(executor.getSnapshot().observerStats).toBeUndefined();
    executor.attachFlowRecorder({ id: 'first', onRunEnd: () => undefined }, { delivery: 'deferred', ...unsafe });
    expect(() => executor.attachCombinedRecorder(observer)).toThrow(/Worker/);
    expect(executor.getScopeRecorders()).toEqual([]);
    observer.close();
  },
);

it('honors summary capture and refuses an incompatible worker with the same id or conflicting capture', async () => {
  const { host, port } = channel();
  const observer = create(host);
  const executor = run();
  const seen = [];
  const stop = listenForRecorderEvents(port, (e) => {
    seen.push(e);
  });
  executor.attachCombinedRecorder(observer, { capture: 'summary' });
  const other = create(channel().host);
  expect(() => executor.attachCombinedRecorder(other)).toThrow(/unique/);
  expect(() => executor.attachCombinedRecorder(observer, { capture: 'clone' })).toThrow(/match/);
  expect(() =>
    executor.attachFlowRecorder({ id: 'sink', onRunEnd: () => undefined }, { delivery: 'deferred' }),
  ).toThrow(/unique/);
  await executor.run();
  await executor.drainObservers();
  expect(seen).toMatchObject([{ payload: { __payloadSummary: true } }]);
  stop();
  observer.close();
  other.close();
});

it('keeps filtered hooks, queue eviction and worker refusal distinct', async () => {
  const { host, port } = channel();
  const observer = create(host);
  const executor = new FlowChartExecutor(
    flowChart(
      'Many',
      (s) => {
        for (let i = 0; i < 6; i++) s.$emit('record', i);
      },
      'many',
    ).build(),
  );
  const seen = [];
  const stop = listenForRecorderEvents(port, (event) => {
    seen.push(event.seq);
  });
  executor.attachEmitRecorder(observer, { delivery: 'deferred', maxQueue: 2 });
  await executor.run();
  await executor.drainObservers();
  expect(seen).toEqual([4, 5]);
  expect(executor.getSnapshot().observerStats.drops).toBe(4);
  expect(observer.stats()).toMatchObject({ done: 2, refused: 0 });
  stop();
  observer.close();
});

it('keeps raw recorder exceptions local even if the worker subscribes to flow errors', async () => {
  const { host, port, posted } = channel();
  const observer = create(host, { hooks: ['onWrite', 'onError'] });
  const executor = run();
  executor.setRedactionPolicy({ keys: ['private'] });
  // A plain thrown object would pass the transport's data checks if the routing guard leaked it.
  const diagnostic = { private: 'PRIVATE_SENTINEL' };
  executor.attachScopeRecorder({
    id: 'sibling',
    onWrite() {
      throw diagnostic;
    },
  });
  const stop = listenForRecorderEvents(port, () => undefined);
  executor.attachCombinedRecorder(observer);
  await executor.run();
  await executor.drainObservers();
  expect(posted.map((m) => m.event.method)).toEqual(['onWrite']);
  expect(JSON.stringify(posted)).not.toContain('PRIVATE_SENTINEL');
  observer.close();
  stop();
});

it('refuses shared buffers and nested shared views before posting and keeps plain data usable', async () => {
  const { host, port, posted } = channel();
  const observer = create(host);
  const shared = new SharedArrayBuffer(8);
  const cyclic = {};
  cyclic.self = cyclic;
  const executor = new FlowChartExecutor(
    flowChart(
      'Emit',
      (s) => {
        s.$emit('shared', shared);
        s.$emit('view', { items: [new Uint8Array(shared)] });
        s.$emit('partial', new Uint8Array([99, 7]).subarray(1));
        s.$emit('map', new Map([['secret', shared]]));
        s.$emit('cycle', cyclic);
        s.$emit('ok', { items: [null, 1] });
      },
      'emit',
    ).build(),
  );
  const stop = listenForRecorderEvents(port, () => undefined);
  executor.attachCombinedRecorder(observer);
  await executor.run();
  await executor.drainObservers();
  expect(posted.map((m) => m.event.payload.name)).toEqual(['cycle', 'ok']);
  expect(observer.stats()).toMatchObject({ refused: 4, sent: 2, done: 2 });
  observer.close();
  stop();
});

it('preserves posting order when an earlier sibling asks to drain during the first event', async () => {
  const { host, port, posted } = channel();
  const observer = create(host);
  const executor = new FlowChartExecutor(
    flowChart(
      'Emit',
      (s) => {
        s.$emit('one', 1);
        s.$emit('two', 2);
      },
      'emit',
    ).build(),
  );
  let nested;
  executor.attachEmitRecorder(
    {
      id: 'earlier',
      onEmit(event) {
        if (event.name === 'one') nested = executor.drainObservers({ timeoutMs: 0 });
      },
    },
    { delivery: 'deferred' },
  );
  const stop = listenForRecorderEvents(port, () => undefined);
  executor.attachCombinedRecorder(observer);
  await executor.run();
  await executor.drainObservers();
  expect(posted.map((m) => m.event.payload.name)).toEqual(['one', 'two']);
  expect((await nested).pending).toBeGreaterThan(0);
  expect(observer.stats().done).toBe(2);
  observer.close();
  stop();
});

it.each([false, true])('reserves scope diagnostics for real local subscribers (local %j)', async (local) => {
  const { host, port, posted } = channel();
  const observer = create(host, { hooks: ['onEmit', 'onError'] });
  const executor = run();
  const diagnostics = [];
  executor.attachScopeRecorder({
    id: 'throws',
    onWrite() {
      throw new Error('private');
    },
  });
  executor.attachCombinedRecorder(observer, { maxQueue: local ? 2 : 1 });
  if (local)
    executor.attachScopeRecorder(
      {
        id: 'diagnostics',
        onError(e) {
          diagnostics.push(e.operation);
        },
      },
      { delivery: 'deferred' },
    );
  const stop = listenForRecorderEvents(port, () => undefined);
  try {
    await executor.run();
    await executor.drainObservers();
    expect(executor.getSnapshot().observerStats.drops).toBe(0);
    expect(posted.map((m) => m.event.method)).toEqual(['onEmit']);
    expect(diagnostics.length).toEqual(local ? 1 : 0);
  } finally {
    observer.close();
    stop();
  }
});
