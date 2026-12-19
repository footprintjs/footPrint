import { classifyEdge, createRecordGraph, recordScopesFromSnapshot } from 'foottrace/cause';
import { RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';

type State = { wait: number; limit?: number; late: boolean | null };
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

describe.runIf(supported)('winning native computation', () => {
  it('retains only the winning retry, even if every input and output matched', async () => {
    let attempts = 0;
    const run = new FlowChartExecutor(
      seed()
        .addFunction(
          'Retry check',
          (s) => {
            derive(s, 'late', { wait: { gt: ref('limit') } });
            if (++attempts === 1) throw new Error('retry the same comparison');
          },
          'retry',
        )
        .retry({ attempts: 2 })
        .build(),
      settings,
    );
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(attempts).toBe(2);
    const [first, second, left, right] = saved.readSources.record.occurrences;
    expect([first.disposition, second.disposition]).toEqual(['discarded', 'discarded']);
    expect([left.disposition, right.disposition]).toEqual(['released', 'released']);
    expect(left.attemptId).not.toBe(first.attemptId);
    expect(left.attemptId).toBe(right.attemptId);
    expect(saved.commitLog[1].trace).toMatchObject([
      {
        path: 'late',
        derivation: { left: { ordinal: left.ordinal }, right: { ordinal: right.ordinal } },
      },
    ]);
  });

  it.each(['full', 'delta'] as const)('retains the last eligible set in %s', async (commitValues) => {
    const run = new FlowChartExecutor(
      seed()
        .addFunction(
          'Same answer',
          (s) => {
            derive(s, 'late', { wait: { gte: 750 } });
            derive(s, 'late', { wait: { gt: ref('limit') } });
          },
          'compare',
        )
        .addFunction(
          'Plain replacement',
          (s) => {
            derive(s, 'late', { wait: { lt: ref('limit') } });
            s.late = false;
          },
          'replace',
        )
        .build(),
      { ...settings, commitValues },
    );
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    const writes = saved.commitLog[1].trace;
    expect(writes.at(-1).derivation).toMatchObject({ op: 'gt', left: { ordinal: 2 }, right: { ordinal: 3 } });
    expect(writes.slice(0, -1).every((row: object) => !Object.hasOwn(row, 'derivation'))).toBe(true);
    expect(saved.commitLog[2].trace.at(-1)).not.toHaveProperty('derivation');
  });

  it('does not turn a net-zero delta into a write', async () => {
    const run = new FlowChartExecutor(
      seed()
        .addFunction(
          'Same',
          (s) => {
            derive(s, 'late', { wait: { gt: ref('limit') } });
          },
          'same',
        )
        .build(),
      { ...settings, commitValues: 'delta', initialContext: { late: true } },
    );
    await run.run();
    expect(run.getSnapshot().commitLog.at(-1)?.trace).toEqual([]);
  });

  it('replaces a previous answer with null on a later loop pass', async () => {
    let pass = 0;
    const run = new FlowChartExecutor(
      seed()
        .addFunction(
          'Check',
          (s) => {
            ++pass;
            derive(s, 'late', { wait: { gt: ref('limit') } });
          },
          'check',
        )
        .addDeciderFunction('Repeat', () => (pass === 1 ? 'again' : 'done'), 'repeat')
        .addFunctionBranch(
          'again',
          'Lose setting',
          (s) => {
            delete s.limit;
          },
          undefined,
          { loopTo: 'check' },
        )
        .addFunctionBranch('done', 'Finish', () => {})
        .end()
        .build(),
      settings,
    );
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    const [first, second] = saved.commitLog.filter((row: { stageId: string }) => row.stageId === 'check');
    expect(first.runtimeStageId).not.toBe(second.runtimeStageId);
    expect(first.trace[0].derivation).toMatchObject({ outcome: 'evaluated', left: { ordinal: 1 } });
    expect(second.trace[0].derivation).toMatchObject({ outcome: 'unknown', reason: 'missing', left: { ordinal: 3 } });
    expect(saved.sharedState.late).toBeNull();
  });

  it('keeps both operands on their own branch when parallel children finish in reverse', async () => {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const order: number[] = [];
    const run = new FlowChartExecutor(
      flowChart('Start', () => {}, 'start')
        .addParallelForEach('Compare each', 'timing', {
          items: () => [805, 705],
          branch: (wait: number) =>
            flowChart<State>(
              'Seed',
              async (s) => {
                if (wait === 805) await next;
                s.wait = wait;
                s.limit = 750;
              },
              'seed',
            )
              .addFunction(
                'Check',
                (s) => {
                  derive(s, 'late', { wait: { gt: ref('limit') } });
                  order.push(wait);
                  if (wait === 705) release();
                },
                'check',
              )
              .build(),
          maxBranches: 2,
          into: 'out',
        })
        .build(),
      settings,
    );
    await run.run();
    expect(order).toEqual([705, 805]);
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    const projection = recordScopesFromSnapshot(saved);
    const graph = createRecordGraph(projection.scopes);
    const ctx = { signal: new AbortController().signal };
    for (const [index, wait] of [805, 705].entries()) {
      const mount = 'timing~' + index;
      const child = saved.subflowResults[mount].treeContext;
      const write = child.history.at(-1);
      expect(write.runtimeStageId).toContain(mount + '/check#');
      expect(child.readSources.record.address.drillPath[0]).toContain(mount);
      expect(write.trace[0].derivation).toMatchObject({
        left: { value: wait, ordinal: 1 },
        right: { value: 750, ordinal: 2 },
      });
      const address = child.readSources.record.address;
      const output = graph.nodeId(address, {
        runtimeStageId: write.runtimeStageId,
        commitIdx: child.history.length - 1,
        key: 'late',
      });
      const rule = await graph.parents(output, ctx);
      expect(rule.edges.map(classifyEdge)).toContain('derived');
      const parents = await graph.parents(rule.edges[0].nodeId, ctx);
      expect(parents.edges.map(classifyEdge)).toEqual(['compared', 'compared']);
      expect(parents.edges.map((e) => e.nodeId)).toEqual(
        ['wait', 'limit'].map((key) =>
          graph.nodeId(address, { runtimeStageId: child.history[1].runtimeStageId, commitIdx: 1, key }),
        ),
      );
      for (const read of child.readSources.record.occurrences) {
        expect(read.runtimeStageId).toBe(write.runtimeStageId);
        expect(child.history[read.source.commitIdx].runtimeStageId).toContain(mount + '/seed#');
      }
    }
    expect(saved.readSources.record.occurrences).toHaveLength(0);
  });
});
