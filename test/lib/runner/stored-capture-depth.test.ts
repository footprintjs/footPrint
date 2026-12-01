import { causalChain, flattenCausalDAG, keysReadFromExecutionTree, readStoredRecord } from 'foottrace';
import { memorySink } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { controlDepRecorder, readStoredCapture } from '../../../src/trace.js';

async function capture(stageCount: number, readSources: boolean, commitValues: 'full' | 'delta') {
  const chart = flowChart<{ anchor: number; filler: number; answer: number }>(
    'Seed',
    (scope) => {
      scope.anchor = 7;
    },
    'seed',
  );
  for (let index = 0; index < stageCount - 2; index++) {
    chart.addFunction(
      'Filler',
      (scope) => {
        scope.filler = index;
      },
      `filler-${index}`,
    );
  }
  chart.addFunction(
    'Answer',
    (scope) => {
      scope.answer = scope.anchor;
    },
    'answer',
  );
  const adapter = memorySink();
  let acknowledgements = 0;
  const executor = new FlowChartExecutor(chart.build(), {
    captureCoverage: true,
    readTracking: 'full',
    writeTracking: 'full',
    writeProvenance: 'reads-prefix',
    commitValues,
    readSources,
    sink: {
      adapter,
      capture: {
        acknowledge: async (target) => {
          acknowledgements++;
          return { ...target, durability: 'durable' };
        },
      },
    },
  });
  executor.attachFlowRecorder(controlDepRecorder({ captureCoverage: true }));
  await executor.run();
  const snapshot = executor.getSnapshot();
  const entries = JSON.parse(JSON.stringify(adapter.entries)) as typeof adapter.entries;
  return { snapshot, entries, acknowledgements };
}

describe.each(['full', 'delta'] as const)('saved capture depth with %s commits', (commitValues) => {
  it.each([false, true])('reopens an acknowledged boundary file with readSources=%s', async (readSources) => {
    const stageCount = readSources ? 253 : 254;
    const { snapshot, entries, acknowledgements } = await capture(stageCount, readSources, commitValues);
    const { runId } = snapshot;
    const record = readStoredRecord(entries).root(runId);
    expect(record?.complete).toBe(true);
    expect(record?.gaps).toEqual([]);
    expect(acknowledgements).toBe(1);
    expect(snapshot.sink?.capture).toEqual({ status: 'acknowledged' });
    const original = JSON.stringify(entries);
    const result = await readStoredCapture(entries, { runId });
    expect(result.status).toBe('acknowledged');
    if (!result.history) throw new Error('Expected receipt-bearing history');
    const { history } = result;
    const captured = entries.find((entry) => entry.kind === 'note' && entry.note === 'capture-history');
    if (captured?.kind !== 'note') throw new Error('Expected the original history note');
    expect(captured.data).toMatchObject({
      target: { digest: history.receipt.digest },
      executionTree: history.executionTree,
    });
    expect(history.readSources).toEqual(snapshot.readSources);
    expect(JSON.stringify(entries)).toBe(original);
    const reads = keysReadFromExecutionTree(history.executionTree);
    const answer = `answer#${stageCount - 1}`;
    expect(reads.lookup(answer)).toEqual(['anchor']);
    const cause = causalChain(history.commitLog, answer, (id) => reads.lookup(id) ?? []);
    expect(cause && flattenCausalDAG(cause).map((node) => node.runtimeStageId)).toEqual([answer, 'seed#0']);
    const noReceipt = entries.filter((entry) => entry.kind !== 'note' || entry.note !== 'capture-receipt');
    expect(await readStoredCapture(noReceipt, { runId })).toEqual({ status: 'unknown', reason: 'receipt-missing' });

    const foreignReceipt = entries.map((entry) =>
      entry.kind === 'note' && entry.note === 'capture-receipt'
        ? { ...entry, data: { ...entry.data, digest: '0'.repeat(64) } }
        : entry,
    );
    expect(await readStoredCapture(foreignReceipt, { runId })).toEqual({
      status: 'unknown',
      reason: 'receipt-refused',
    });
    const changedEvidence = entries.map((entry) =>
      entry === captured ? { ...captured, data: { ...captured.data, recorders: [] } } : entry,
    );
    expect(await readStoredCapture(changedEvidence, { runId })).toEqual({
      status: 'unknown',
      reason: 'evidence-mismatch',
    });
  });

  it.each([false, true])('keeps the adjacent writer refusal with readSources=%s', async (readSources) => {
    const { snapshot, entries, acknowledgements } = await capture(readSources ? 254 : 255, readSources, commitValues);
    expect(acknowledgements).toBe(0);
    expect(snapshot.sink?.capture).toEqual({ status: 'unknown', reason: 'evidence-refused' });
    expect(await readStoredCapture(entries, { runId: snapshot.runId })).toEqual({
      status: 'unknown',
      reason: 'receipt-missing',
    });
  });
});

function nested(levels: number): unknown {
  let value: unknown = null;
  for (let depth = 0; depth < levels; depth++) value = { inner: value };
  return value;
}

const historyNote = (data: unknown) => ({ kind: 'note', note: 'capture-history', data });

it.each([
  { ...historyNote(nested(256)), kind: 'opened' },
  { ...historyNote(nested(256)), note: 'other-note' },
  { extra: historyNote(nested(256)) },
  historyNote(nested(257)),
  historyNote({ data: nested(256) }),
  { ...historyNote(null), extra: nested(256) },
])('applies the ordinary depth bound outside the root evidence data edge', async (entry) => {
  expect(await readStoredCapture([entry], { runId: 'fixture' })).toEqual({
    status: 'unknown',
    reason: 'history-refused',
  });
});

it.each(['kind', 'note', 'data'] as const)('does not invoke an accessor at the wrapper’s %s', async (key) => {
  const entry = historyNote(null);
  let calls = 0;
  Object.defineProperty(entry, key, {
    enumerable: true,
    get() {
      calls++;
      throw new Error('unexpected getter');
    },
  });
  expect(await readStoredCapture([entry], { runId: 'fixture' })).toEqual({
    status: 'unknown',
    reason: 'history-refused',
  });
  expect(calls).toBe(0);
});

it('spends one node and byte budget across the stored wrapper and evidence', async () => {
  const values = Array<null>(51_000).fill(null);
  const nodes = { ...historyNote(values), additional: values };
  const bytes = { ...historyNote('x'.repeat(300)), additional: 'x'.repeat(300) };
  expect(await readStoredCapture([nodes], { runId: 'fixture' })).toEqual({
    status: 'unknown',
    reason: 'history-refused',
  });
  expect(await readStoredCapture([bytes], { runId: 'fixture', maxBytes: 128 })).toEqual({
    status: 'unknown',
    reason: 'history-too-large',
  });
});
