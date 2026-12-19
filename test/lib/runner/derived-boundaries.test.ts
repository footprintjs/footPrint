import { classifyEdge, createRecordGraph, explain, recordScopesFromSnapshot } from 'foottrace/cause';
import { RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';

interface State {
  wait: number;
  limit: number;
  late: boolean | null;
}
const options = { readSources: true, writeProvenance: 'reads-prefix' as const, captureCoverage: true };
const compare = (s: Parameters<typeof derive<State>>[0]) => derive(s, 'late', { wait: { gt: ref('limit') } });
async function parents(saved: unknown, depth: number, commitIdx: number) {
  const { scopes } = recordScopesFromSnapshot(saved);
  const graph = createRecordGraph(scopes, { includeComparisonValues: true });
  const scope = scopes.find((item) => item.address.drillPath.length === depth)!;
  const { runtimeStageId } = scope.commitLog[commitIdx] as { runtimeStageId: string };
  const id = graph.nodeId(scope.address, { runtimeStageId, commitIdx, key: 'late' });
  const result = await explain(graph, id, { includeBackward: true });
  return result.backward!.edges.filter((e) => classifyEdge(e) === 'compared').map((e) => JSON.parse(e.to.slice(7)));
}
describe.runIf(typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived === 'function')(
  'saved computation source boundaries',
  () => {
    it('keeps child-local sources in their own mount even with parent lookalikes', async () => {
      const child = flowChart<State>(
        'Measure',
        (s) => {
          s.wait = 805;
        },
        'measure',
      )
        .addFunction(
          'Policy',
          (s) => {
            s.limit = 750;
          },
          'policy',
        )
        .addFunction('Compare', compare, 'compare')
        .build();
      const chart = flowChart<State>(
        'Parent',
        (s) => {
          s.wait = 805;
          s.limit = 750;
        },
        'parent',
      )
        .addSubFlowChartNext('checkout', child, 'Checkout')
        .build();
      const run = new FlowChartExecutor(chart, options);
      await run.run();
      const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
      const path = saved.subflowResults.checkout.treeContext.logAddress.drillPath;
      expect(path).toHaveLength(1);
      expect(await parents(saved, 1, 2)).toMatchObject([
        { key: 'wait', address: { drillPath: path }, commitIdx: 0 },
        { key: 'limit', address: { drillPath: path }, commitIdx: 1 },
      ]);
      const shared = structuredClone(saved);
      shared.capture.limitations.push('redacted-export');
      expect(await parents(shared, 1, 2)).toEqual([]);
      const crossed = structuredClone(saved);
      crossed.commitLog[1].runtimeStageId = 'cross#1';
      expect(await parents(crossed, 1, 2)).toEqual([]);
      // The graph reads the execution-specific mount, never its convenience alias.
      saved.subflowResults.checkout.treeContext.readSources.ownership.logAddress.drillPath = ['alias#1'];
      expect(await parents(saved, 1, 2)).toHaveLength(2);
      saved.subflowResults[path[0]].treeContext.readSources.ownership.logAddress.drillPath = ['other#1'];
      expect(await parents(saved, 1, 2)).toHaveLength(0);
    });
    it('links the same-executor resume to its own cut, rejects a crossed or missing continuation', async () => {
      const chart = flowChart<State>(
        'Seed',
        (s) => {
          s.wait = 805;
          s.limit = 750;
        },
        'seed',
      )
        .addFunction('Compare', compare, 'compare')
        .addPausableFunction(
          'Change limit',
          {
            execute: () => ({}),
            resume: (s) => {
              s.limit = 850;
            },
          },
          'pause',
        )
        .addFunction('Again', compare, 'again')
        .build();
      const run = new FlowChartExecutor(chart, options);
      await run.run();
      await run.resume(run.getCheckpoint()!, true);
      const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
      expect(await parents(saved, 0, 1)).toMatchObject([
        { key: 'wait', commitIdx: 0 },
        { key: 'limit', commitIdx: 0 },
      ]);
      expect(await parents(saved, 0, 4)).toMatchObject([
        { key: 'wait', commitIdx: 0 },
        { key: 'limit', commitIdx: 3 },
      ]);
      const shared = structuredClone(saved);
      shared.capture.limitations.push('redacted-export');
      expect(await parents(shared, 0, 4)).toEqual([]);
      for (const corrupt of [
        'from',
        'run',
        'order',
        'absent',
        'ownership',
        'segment',
        'failed',
        'retired',
        'replaced',
      ]) {
        const copy = structuredClone(saved);
        const tail = copy.derivationSources[1];
        if (corrupt === 'segment') copy.derivationSources[0].record.segment = 7;
        if (corrupt === 'failed') copy.derivationSources[0].record.status = 'failed';
        if (corrupt === 'retired') tail.record.status = 'retired';
        if (corrupt === 'replaced') copy.readSources.limitations = ['other'];
        if (corrupt === 'from') tail.commits.from--;
        if (corrupt === 'run') tail.runId = 'unrelated';
        if (corrupt === 'order') copy.derivationSources.reverse();
        if (corrupt === 'absent') delete copy.derivationSources;
        if (corrupt === 'ownership') tail.ownership.executions[0].firstCommit = 0;
        expect(await parents(copy, 0, 4)).toEqual([]);
      }
    });
  },
);
