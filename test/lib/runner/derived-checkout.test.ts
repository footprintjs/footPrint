import { classifyEdge, createRecordGraph, explain, recordScopesFromSnapshot } from 'foottrace/cause';
import { RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { decide, derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';
import { controlDepRecorder } from '../../../src/trace.js';

type Checkout = { queuedMs?: number; waitLimitMs?: number; timedOut?: boolean | null; status?: string };

const supported = typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived === 'function';
async function saved(queuedMs?: number, waitLimitMs?: number, commitValues: 'full' | 'delta' = 'full', record = true) {
  const chart = flowChart<Checkout>(
    'Measure wait',
    (s) => {
      if (queuedMs !== undefined) s.queuedMs = queuedMs;
    },
    'measure',
  )
    .addFunction(
      'Read store policy',
      (s) => {
        if (waitLimitMs !== undefined) s.waitLimitMs = waitLimitMs;
      },
      'policy',
    )
    .addFunction(
      'Check wait',
      (s) => {
        derive(s, 'timedOut', { queuedMs: { gt: ref('waitLimitMs') } });
      },
      'compare',
    )
    .addDeciderFunction(
      'Next step',
      (s) =>
        decide(
          s,
          [
            { when: { timedOut: { eq: true } }, then: 'late' },
            { when: { timedOut: { eq: false } }, then: 'within' },
          ],
          'investigate',
        ),
      'route',
    )
    .addFunctionBranch('late', 'Pause', (s) => {
      s.status = 'paused';
    })
    .addFunctionBranch('within', 'Continue', (s) => {
      s.status = 'within limit';
    })
    .addFunctionBranch('investigate', 'Check policy', (s) => {
      s.status = 'unknown';
    })
    .setDefault('investigate')
    .end()
    .build();
  const run = new FlowChartExecutor(chart, {
    readTracking: 'full',
    writeProvenance: 'reads-prefix',
    readSources: true,
    captureCoverage: true,
    commitValues,
  });
  if (record) run.attachCombinedRecorder(controlDepRecorder());
  await run.run();
  const snapshot = JSON.parse(JSON.stringify(run.getSnapshot()));
  const { scopes } = recordScopesFromSnapshot(snapshot);
  const graph = createRecordGraph(scopes, { includeComparisonValues: true });
  const node = (commitIdx: number, key: string) =>
    graph.nodeId(scopes[0].address, { commitIdx, key, runtimeStageId: snapshot.commitLog[commitIdx].runtimeStageId });
  const status = node(4, 'status');
  const walk = (await explain(graph, status, { includeBackward: true })).backward!;
  return { snapshot, graph, walk, node, status };
}
it.runIf(!supported)('refuses recorded computation on a peer without the native writer', async () => {
  await expect(saved(805, 750)).rejects.toThrow(/foottrace/);
});
describe.runIf(supported)('saved checkout and the computation-capable peer', () => {
  it.each(['full', 'delta'] as const)('reopens %s to both exact writers, with forward impact', async (mode) => {
    const { walk, node, graph, snapshot, status } = await saved(805, 750, mode);
    expect(snapshot.sharedState.timedOut).toBe(true);
    expect(walk.edges.map(classifyEdge)).toEqual(['control', 'compared', 'derived', 'compared', 'compared']);
    const inputs = [node(0, 'queuedMs'), node(1, 'waitLimitMs')];
    expect(walk.edges.slice(-2).map((e) => e.to)).toEqual(inputs);
    expect(walk.edges.at(-1)?.comparisons?.[0]).toMatchObject({
      op: 'gt',
      actualSummary: '805',
      threshold: 750,
      result: true,
    });
    for (const source of inputs) {
      const rule = (await graph.children(source, { signal: new AbortController().signal })).edges[0];
      expect(rule.nodeId).toBe(walk.edges[2].to);
      expect(classifyEdge(rule)).toBe('compared');
      const result = await explain(graph, source);
      expect(result.impact.nodes).toContain(node(2, 'timedOut'));
      expect(
        result.impact.nodes.some(
          (id) => JSON.parse(id.slice(7)).runtimeStageId === JSON.parse(status.slice(7)).runtimeStageId,
        ),
      ).toBe(true);
    }
  });
  it.each([
    [805, undefined],
    [undefined, 750],
    [undefined, undefined],
  ])('leaves a missing input unknown (%s, %s)', async (wait, limit) => {
    const { snapshot, walk } = await saved(wait, limit);
    expect(snapshot.sharedState).toMatchObject({ timedOut: null, status: 'unknown' });
    expect(walk.edges.map(classifyEdge)).not.toContain('derived');
    expect(walk.edges.flatMap((e) => e.comparisons ?? []).some((c) => c.op === 'gt')).toBe(false);
    expect(walk.confidence).toBe('incomplete');
  });
  it('does not infer a branch with a missing decision recorder', async () => {
    const { walk } = await saved(805, 750, 'full', false);
    expect(walk.edges).toEqual([]);
    expect(walk.confidence).toBe('incomplete');
  });
});
