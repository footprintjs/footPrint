import { commitValueAtWithBasis, readStoredRecord, stateAt } from 'foottrace';
import { memorySink } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { takeClearMarks } from './clear-mark-law.js';

describe('clear marks in live and saved records', () => {
  it('accepts only evidence backed by the exact own field, including nested paths', () => {
    const path = 'obj\u001fy';
    const row = { path, verb: 'set', cleared: true };
    const trace = [{ ...row }];
    takeClearMarks({ overwrite: { obj: { y: undefined } }, trace });
    expect(trace).toStrictEqual([{ path, verb: 'set' }]);
    for (const obj of [
      {},
      { y: null },
      { y: 4 },
      Object.create({ y: undefined }),
      {
        get y() {
          return undefined;
        },
      },
    ]) {
      expect(() => takeClearMarks({ overwrite: { obj }, trace: [{ ...row }] })).toThrow('Unproved clear');
    }
    for (const invalid of [
      { ...row, verb: 'delete' },
      { ...row, cleared: false },
    ]) {
      expect(() => takeClearMarks({ overwrite: { obj: { y: undefined } }, trace: [invalid] })).toThrow(
        'Unproved clear',
      );
    }
  });

  for (const commitValues of ['full', 'delta'] as const) {
    it(commitValues + ' preserves a clear, null, superseding write, deletion and sibling through JSON', async () => {
      const sink = memorySink();
      const chart = flowChart<Record<string, unknown>>(
        'Seed',
        (s) => {
          s.keep = 1;
          s.drop = 2;
          s.voidValue = 3;
          s.replaced = 4;
        },
        'seed',
      )
        .addFunction(
          'Clear',
          (s) => {
            s.$setValue('keep', undefined);
            s.$setValue('voidValue', null);
            s.$setValue('replaced', undefined);
            s.$setValue('replaced', 7);
            delete s.drop;
            s.total = 1;
          },
          'clear',
        )
        .build();
      const ex = new FlowChartExecutor(chart, { commitValues, sink });
      await ex.run();
      const live = ex.getSnapshot();
      const saved = JSON.parse(JSON.stringify(sink.entries));
      const expected = commitValues === 'full' ? ['keep', 'drop'] : ['keep'];
      for (const rows of [live.commitLog[1].trace, saved[2].bundle.trace]) {
        expect(
          rows.filter((row: any) => Object.hasOwn(row, 'cleared')).map((row: any) => [row.path, row.verb, row.cleared]),
        ).toStrictEqual(expected.map((path) => [path, 'set', true]));
      }
      const id = saved[0].address.logRunId;
      const record = readStoredRecord(saved).root(id);
      expect(record.gaps).toEqual([]);
      const state = {
        keep: undefined,
        voidValue: null,
        replaced: 7,
        total: 1,
        ...(commitValues === 'full' ? { drop: undefined } : {}),
      };
      expect(stateAt(record, 1).state).toStrictEqual(state);
      expect(stateAt(live, 1).state).toStrictEqual(state);
      // Same wire data, but no evidence: still incomplete. Never infer a clear.
      delete saved[2].bundle.trace[0].cleared;
      const damaged = readStoredRecord(saved).root(id);
      expect(damaged.gaps).toHaveLength(1);
      expect(stateAt(damaged, 1).state).toStrictEqual({ keep: 1, drop: 2, voidValue: 3, replaced: 4 });
      expect(
        commitValueAtWithBasis(damaged.commitLog, 1, 'total', { initialState: damaged.initialState }).basis,
      ).toContain('log-gap');
    });
  }
});
