import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { readStoredRecord } from 'foottrace';
import { describe, expect, it } from 'vitest';

import { historyDigest, historyEvidence } from '../../../src/lib/capture/historyData.js';
import { readStoredCaptureStage } from '../../../src/lib/runner/readStoredCaptureStage.js';
import * as trace from '../../../src/trace.js';
import { savedFixture } from '../../helpers/storedCapture.js';

const { readStoredCapture } = trace;

function historical(scenario: 'plain' | 'absent' = 'plain') {
  const file = new URL(`../../fixtures/stored-v1-list/${scenario}.jsonl`, import.meta.url);
  const bytes = readFileSync(file);
  const entries = bytes
    .toString()
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  const data = (name: string) => {
    const found = entries.find((entry) => entry.note === name);
    assert(found);
    return found.data as Record<string, unknown>;
  };
  const receipt = data('capture-receipt');
  const evidence = data('capture-history');
  const target = evidence.target as Record<string, unknown>;
  const tree = evidence.executionTree as Record<string, unknown>[];
  const options = { runId: receipt.runId as string, runtimeStageId: 'choose#1' };
  const [first, chosen] = tree;
  assert(first && chosen);
  return { file, bytes, entries, evidence, target, receipt, tree, first, chosen, options };
}

/** Deliberately synthetic shape cases only. The pinned original files are never changed. */
async function bindTestMutation(fixture: ReturnType<typeof historical>) {
  const log = readStoredRecord(fixture.entries).root(fixture.options.runId);
  assert(log);
  const basis = {
    commitLog: log.commitLog,
    ...(log.initialState !== undefined && { initialState: log.initialState }),
  };
  const digest = await historyDigest({ evidence: historyEvidence(fixture.evidence), record: basis });
  fixture.target.digest = digest;
  fixture.receipt.digest = digest;
}

const missing = { status: 'unknown', reason: 'evidence-missing' };

describe('private plain v1 root lists', () => {
  it('serves only the exact stage and original receipt after acquiring the iterable once', async () => {
    const fixture = historical();
    let reads = 0;
    const once = {
      [Symbol.iterator]() {
        expect(++reads).toBe(1);
        return fixture.entries[Symbol.iterator]();
      },
    };
    const selected = await readStoredCaptureStage(once, fixture.options);
    expect(selected).toEqual({
      status: 'acknowledged',
      stage: {
        ...fixture.options,
        capture: fixture.evidence.capture,
        stageReads: { quote: 4 },
        stageWrites: { decision: 4 },
        receipt: fixture.receipt,
      },
    });
    if (selected.status !== 'acknowledged') throw new Error('Expected the exact selected stage');
    expect(Object.isFrozen(selected.stage.stageReads)).toBe(true);
    expect(await readStoredCapture(fixture.entries, fixture.options)).toEqual(missing);
    expect(trace).not.toHaveProperty('readStoredCaptureStage');
    expect(createHash('sha256').update(fixture.bytes).digest('hex')).toBe(
      '7f7f8501b7b4db15e3c993df3f25de7b30ebb35867990f85d6043e68d9030364',
    );
    expect(readFileSync(fixture.file)).toEqual(fixture.bytes);

    const first = await readStoredCaptureStage(fixture.entries, { ...fixture.options, runtimeStageId: 'quote#0' });
    if (first.status !== 'acknowledged') throw new Error('Expected the exact first stage');
    expect(first.stage).not.toHaveProperty('stageReads');
  });

  it('retains ordinary linked history through the public reader', async () => {
    const fixture = await savedFixture();
    const ordinary = await readStoredCapture(fixture.entries, { runId: fixture.runId });
    expect(ordinary.status).toBe('acknowledged');
    if (ordinary.status !== 'acknowledged') throw new Error('Expected existing linked history');
    expect(ordinary.history.executionTree).toEqual(fixture.executor.getSnapshot().executionTree);
    expect(await readStoredCaptureStage(fixture.entries, { runId: fixture.runId, runtimeStageId: 'read#1' })).toEqual(
      missing,
    );
  });

  it('refuses the original list with absence evidence on another stage', async () => {
    const fixture = historical('absent');
    const refusal = { status: 'unknown', reason: 'absent-evidence-refused' };
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual(refusal);
    expect(await readStoredCapture(fixture.entries, fixture.options)).toEqual(refusal);
    expect(readFileSync(fixture.file)).toEqual(fixture.bytes);
  });

  it.each(['choose', 'choose#0', 'choose#999'])(
    'requires the exact recorded ID instead of %s',
    async (runtimeStageId) => {
      const fixture = historical();
      expect(await readStoredCaptureStage(fixture.entries, { ...fixture.options, runtimeStageId })).toEqual({
        status: 'unknown',
        reason: 'occurrence-missing',
      });
    },
  );

  it('matches the full occurrence even when another stage has the same display name', async () => {
    const fixture = historical();
    fixture.first.name = fixture.chosen.name;
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toMatchObject({
      status: 'acknowledged',
      stage: { stageReads: { quote: 4 }, stageWrites: { decision: 4 } },
    });
  });

  it('checks a later duplicate with the complete requested ID before returning facts', async () => {
    const fixture = historical();
    fixture.tree.push(structuredClone(fixture.chosen));
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual({
      status: 'unknown',
      reason: 'ambiguous-occurrence',
    });
  });

  it.each(['branches', 'children', 'next', 'subflowId'])('withholds facts when a later stage has %s', async (field) => {
    const fixture = historical();
    fixture.tree.push({ runtimeStageId: 'later#2', [field]: [] });
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual(missing);
  });

  it('refuses a non-record selected map before publication', async () => {
    const fixture = historical();
    fixture.chosen.stageReads = [];
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual(missing);
  });

  it('checks a later stage with a malformed evidence map before returning an earlier match', async () => {
    const fixture = historical();
    fixture.tree.push({ runtimeStageId: 'later#2', stageWrites: [] });
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual(missing);
  });

  it('checks recorder evidence privately and preserves the public shape-first gap', async () => {
    const fixture = historical();
    delete fixture.evidence.recorders;
    await bindTestMutation(fixture);
    expect(await readStoredCaptureStage(fixture.entries, fixture.options)).toEqual({
      status: 'unknown',
      reason: 'recorder-evidence-missing',
    });
    expect(await readStoredCapture(fixture.entries, fixture.options)).toEqual(missing);
  });

  it('keeps the wrong-root, missing or foreign receipt and tampered evidence refusals', async () => {
    const fixture = historical();
    const { entries, options, receipt } = fixture;
    expect(await readStoredCaptureStage(entries, { ...options, runId: 'another-root' })).toEqual({
      status: 'unknown',
      reason: 'root-missing',
    });
    expect(
      await readStoredCaptureStage(
        entries.filter((entry) => entry.data !== receipt),
        options,
      ),
    ).toEqual({
      status: 'unknown',
      reason: 'receipt-missing',
    });
    const digest = receipt.digest;
    receipt.digest = 'f'.repeat(64);
    expect(await readStoredCaptureStage(entries, options)).toEqual({ status: 'unknown', reason: 'receipt-refused' });
    receipt.digest = digest;
    fixture.chosen.stageWrites = { decision: 400 };
    expect(await readStoredCaptureStage(entries, options)).toEqual({ status: 'unknown', reason: 'evidence-mismatch' });
  });

  it('shares the existing preparation limits and rejects malformed data before projection', async () => {
    const fixture = historical();
    const { entries, options } = fixture;
    for (const limits of [{ maxBytes: 100 }, { limits: { entries: 2 } }]) {
      const ordinary = await readStoredCapture(entries, { ...options, ...limits });
      expect(ordinary.status).toBe('unknown');
      expect(await readStoredCaptureStage(entries, { ...options, ...limits })).toEqual(ordinary);
    }
    delete fixture.tree[0];
    expect(await readStoredCaptureStage(entries, options)).toEqual({ status: 'unknown', reason: 'history-refused' });
  });
});
