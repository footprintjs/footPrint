import { memorySink, RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { type TypedScope, derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';

interface State {
  wait: number;
  limit: number;
  late: boolean | null;
}

const settings = { readSources: true, writeProvenance: 'reads-prefix' as const };
const supported = typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived === 'function';
const seed = () =>
  flowChart<State>(
    'Seed',
    (s) => {
      s.wait = 805;
      s.limit = 750;
    },
    'seed',
  );
const compare = (s: TypedScope<State>) => derive(s, 'late', { wait: { gt: ref('limit') } });
const pause = { execute: () => ({}), resume: () => {} };

describe.runIf(supported)('computation privacy through commit and resume', () => {
  it('retains the first native computation after a pause without inventing ordinary derivations', async () => {
    for (const useRule of [true, false]) {
      const run = new FlowChartExecutor(
        seed()
          .addPausableFunction('Wait', pause, 'pause')
          .addFunction(
            'Compare',
            (s) => {
              if (useRule) compare(s);
              else s.late = s.wait > s.limit;
            },
            'compare',
          )
          .build(),
        settings,
      );
      await run.run();
      const checkpoint = run.getCheckpoint();
      if (!checkpoint) throw new Error('Expected a pause');
      await run.resume(checkpoint, true);
      const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
      expect(saved.readSources.status).toBe('unknown');
      if (!useRule) {
        expect(saved).not.toHaveProperty('derivationSources');
        expect(saved.executionTree.next.next.next).not.toHaveProperty('readSourceCounts');
        continue;
      }
      expect(saved.derivationSources).toHaveLength(2);
      expect(saved.derivationSources[1].record.occurrences).toMatchObject([
        { key: 'wait', source: { kind: 'committed', commitIdx: 0 } },
        { key: 'limit', source: { kind: 'committed', commitIdx: 0 } },
      ]);
      expect(saved.commitLog.at(-1).trace[0].derivation).toMatchObject({
        left: { segment: 2, ordinal: 1 },
        right: { segment: 2, ordinal: 2 },
      });
    }
  });

  it('does not invent an ordinal after the native occurrence limit', async () => {
    const run = new FlowChartExecutor(seed().addFunction('Compare', compare, 'compare').build(), {
      ...settings,
      readSources: { limits: { maxOccurrences: 1 } },
    });
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(saved.readSources.status).toBe('partial');
    expect(saved.readSources.record.occurrences).toHaveLength(1);
    expect(saved.commitLog[1].trace[0].derivation.left).toEqual({ key: 'wait', ordinal: 1, segment: 1, value: 805 });
    expect(saved.commitLog[1].trace[0].derivation.right).toEqual({ key: 'limit', value: 750 });
  });

  it('applies the threshold policy even when the protected read is unrelated', async () => {
    const chart = seed()
      .addFunction(
        'Compare',
        (s) => {
          s.$setValue('private', 99115, true);
          s.$getValue('private');
          compare(s);
        },
        'compare',
      )
      .build();
    const run = new FlowChartExecutor(chart, settings);
    run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    expect(run.getSnapshot().sharedState.late).toBe(true);
    const shared = run.getSnapshot({ redact: true });
    expect(shared.sharedState.late).toBe('REDACTED');
    expect(JSON.stringify(shared)).not.toContain('99115');
    expect(run.getSnapshot().commitLog[1].trace.some((row) => Object.hasOwn(row, 'derivation'))).toBe(false);
  });

  it('does not hide a surviving ordinary write when the derived one was overwritten', async () => {
    const chart = seed()
      .addFunction(
        'Compare',
        (s) => {
          compare(s);
          s.late = false;
          s.$setValue('limit', 1, true);
        },
        'compare',
      )
      .build();
    const run = new FlowChartExecutor(chart, settings);
    run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    const shared = run.getSnapshot({ redact: true });
    expect(shared.sharedState.late).toBe(false);
    expect(shared.executionTree.next?.stageWrites?.late).toBe(false);
  });

  it('refuses an unprotected child in shared snapshots on both sides of a pause', async () => {
    const chart = flowChart('Root', () => {}, 'root')
      .addSubFlowChartNext('checkout', seed().addFunction('Compare', compare, 'compare').build(), 'Checkout')
      .addPausableFunction('Wait', pause, 'pause')
      .addFunction('Done', () => {}, 'done')
      .build();
    const run = new FlowChartExecutor(chart, settings);
    await run.run();
    expect(() => run.getSnapshot({ redact: true })).toThrow(/mirror/);
    const checkpoint = run.getCheckpoint();
    if (!checkpoint) throw new Error('Expected a pause');
    await run.resume(checkpoint, true);
    expect(run.getSnapshot()).toHaveProperty('subflowResults.checkout');
    expect(() => run.getSnapshot({ redact: true })).toThrow(/mirror/);
  });

  it.each([false, true])('refuses an incompatible policy on resume (previous mirror %s)', async (priorMirror) => {
    const chart = seed()
      .addFunction('Compare', compare, 'compare')
      .addPausableFunction('Wait', pause, 'pause')
      .addFunction('Again', compare, 'again')
      .build();
    const run = new FlowChartExecutor(chart, settings);
    if (priorMirror) run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    const checkpoint = run.getCheckpoint();
    if (!checkpoint) throw new Error('Expected a pause');
    run.setRedactionPolicy({ keys: ['limit'] });
    await run.resume(checkpoint, true);
    expect(run.getSnapshot().sharedState.late).toBe(true);
    expect(run.getSnapshot()).not.toHaveProperty('derivationSources');
    expect(() => run.getSnapshot({ redact: true })).toThrow(/mirror/);
  });

  it.each([
    ['wait', true],
    ['limit', true],
    ['wait', false],
    ['limit', false],
  ] as const)('hides derived output after a same-frame mark of %s (provenance %s)', async (key, provenance) => {
    const sink = memorySink();
    const chart = seed()
      .addFunction(
        'Compare',
        (s) => {
          compare(s);
          s.$setValue(key, 1, true);
        },
        'compare',
      )
      .build();
    const run = new FlowChartExecutor(chart, { ...(provenance ? settings : {}), sink });
    run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    expect(run.getSnapshot().sharedState.late).toBe(true);
    const shared = run.getSnapshot({ redact: true });
    expect(shared.sharedState.late).toBe('REDACTED');
    expect(shared.executionTree.next?.stageWrites?.late).toBe('[REDACTED]');
    const commits = sink.entries.filter((entry) => entry.kind === 'commit');
    expect(commits.at(-1)).toHaveProperty('bundle.overwrite.late', 'REDACTED');
    expect(JSON.stringify(sink.entries)).not.toContain('"derivation"');
  });
});
