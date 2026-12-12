import { once } from 'node:events';
import { Worker } from 'node:worker_threads';

import { expect, it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { type WorkerRecorderEvent, workerRecorder } from '../../../../src/worker-recorders.js';

function start() {
  return new Worker(new URL('./worker.fixture.mjs', import.meta.url), { execArgv: [] });
}

it('sends only selected, served events to another thread in order, including a shared channel', async () => {
  const worker = start();
  const events: { threadId: number; event: WorkerRecorderEvent }[] = [];
  const rec = workerRecorder({ id: 'visible', worker, hooks: ['onWrite', 'onEmit', 'onRunEnd'] });
  try {
    const ready = once(worker, 'message');
    worker.on('message', (m) => {
      if (m?.event) events.push(m);
    });
    const executor = new FlowChartExecutor(
      flowChart(
        'First',
        (s) => {
          s.$setValue('private', 'PRIVATE-SENTINEL');
          s.$emit('secret.note', { value: 'PRIVATE-SENTINEL' });
          s.$emit('public.note', { value: 42 });
          s.$getValue('private');
        },
        'first',
      ).build(),
    );
    executor.setRedactionPolicy({ keys: ['private'], emitPatterns: [/^secret/] });
    const seen: string[] = [];
    executor.attachScopeRecorder(
      {
        id: 'local',
        onRead: (e) => {
          if (e.key) seen.push(e.key);
        },
      },
      { delivery: 'deferred' },
    );
    executor.attachCombinedRecorder(rec, { delivery: 'worker' });
    executor.attachCombinedRecorder(rec);
    expect(await ready).toEqual(['ready']);
    await executor.run();
    expect((await executor.drainObservers({ timeoutMs: 3000 })).pending).toBe(0);
    expect(seen).toContain('private');
    expect(events.map((x) => x.event.method)).toEqual(['onWrite', 'onEmit', 'onEmit', 'onRunEnd']);
    expect(events.every((x) => x.threadId === worker.threadId && x.threadId > 0)).toBe(true);
    expect(events[0].event.runtimeStageId).toBe('first#0');
    expect(events[0].event.runId).toBe(''); // Unnamed root scope. Never infer the flow ID.
    expect(events[3].event.runId).toBe(executor.getSnapshot().runId);
    expect(events[2].event.payload).toMatchObject({ name: 'public.note', payload: { value: 42 } });
    const ids = events.map((x) => x.event.seq);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
    expect(JSON.stringify(events)).not.toContain('PRIVATE-SENTINEL');
    expect(rec.stats()).toMatchObject({ done: 4, failed: 0, refused: 0 });
    executor.detachScopeRecorder('visible');
    executor.detachFlowRecorder('visible');
    await executor.run();
    expect(rec.stats().sent).toBe(4);
  } finally {
    rec.close();
    await worker.terminate();
  }
});

it('worker exit after post never causes an inline retry or changes the saved result', async () => {
  const worker = start();
  const rec = workerRecorder({ id: 'visible', worker, hooks: ['onEmit'] });
  try {
    await once(worker, 'message');
    const seen = once(worker, 'message');
    const executor = new FlowChartExecutor(
      flowChart(
        'Save',
        (s) => {
          s.$emit('hold', true);
          s.$setValue('saved', true);
        },
        'save',
      ).build(),
    );
    executor.attachCombinedRecorder(rec);
    await executor.run();
    expect((await seen)[0].event.payload.name).toBe('hold');
    expect((await executor.drainObservers({ timeoutMs: 0 })).pending).toBe(1);
    const drain = executor.drainObservers({ timeoutMs: 3000 });
    await worker.terminate();
    expect(await drain).toEqual({ done: 0, failed: 1, pending: 0 });
    expect(rec.stats()).toMatchObject({ sent: 1, failed: 1, closed: true });
    expect(executor.getSnapshot().sharedState.saved).toBe(true);
  } finally {
    rec.close();
    await worker.terminate();
  }
});
