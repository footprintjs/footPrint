import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRecordGraph } from 'foottrace/cause';
import { describeDecision } from './decision.mjs';
import { inspectSnapshotKey } from './inspect.mjs';

function commit(runtimeStageId, idx, overwrite) {
  return {
    idx,
    runtimeStageId,
    stageId: runtimeStageId,
    stage: runtimeStageId,
    overwrite,
    updates: {},
    trace: Object.keys(overwrite).map((path) => ({ path, verb: 'set' })),
    redactedPaths: [],
  };
}

function fixture() {
  const row = {
    kind: 'source-link',
    version: 1,
    consumer: 'prepare',
    linkBasis: 'citation',
    namedBy: 'model',
    check: 'value-found',
    input: { key: 'history', element: 0 },
    output: { key: 'answer', checkedIn: 'written' },
  };
  const snapshot = {
    runId: 'run',
    logAddress: { logRunId: 'run', drillPath: [] },
    initialState: { history: ['input-only-value'] },
    commitLog: [
      commit('prepare', 0, {
        served: [{ kind: 'served', version: 1, consumer: 'prepare', served: [{ key: 'history', elements: [[0, 1]] }] }],
        prepared: true,
      }),
      commit('answer', 1, { answer: 'output-only-value', evidence: [row] }),
      commit('reassert', 2, {}),
    ],
    executionTree: {
      id: 'prepare',
      runtimeStageId: 'prepare',
      stageReads: { history: ['input-only-value'] },
      next: {
        id: 'answer',
        runtimeStageId: 'answer',
        stageReads: { prepared: true },
        next: {
          id: 'reassert',
          runtimeStageId: 'reassert',
          stageWrites: { answer: 'output-only-value' },
        },
      },
    },
    controlDeps: {},
  };
  const sourceLinks = {
    version: 1,
    status: 'captured',
    limitations: [],
    links: [
      {
        consumer: { runtimeStageId: 'prepare' },
        linkBasis: row.linkBasis,
        namedBy: row.namedBy,
        check: row.check,
        input: row.input,
        output: { ...row.output, runtimeStageId: 'answer', commitIdx: 1 },
        served: { key: 'served' },
        witness: { key: 'evidence', element: 0, runtimeStageId: 'answer', commitIdx: 1 },
      },
    ],
  };
  return { snapshot, sourceLinks };
}

test('reports the writer, its data dependency, and the later same-value write', async () => {
  const { snapshot } = fixture();
  const report = await inspectSnapshotKey(snapshot, 'answer');
  assert.deepEqual(report.writer, { runtimeStageId: 'answer', commitIdx: 1 });
  const prepared = report.walk.edges.find((edge) => edge.kind === 'data' && edge.to.includes('"key":"prepared"'));
  assert.equal(prepared?.classification, 'read', JSON.stringify(report.walk));
  assert.ok(!Object.hasOwn(prepared, 'comparisons'));
  assert.deepEqual(
    report.unchangedWrites.writes.map((write) => write.runtimeStageId),
    ['reassert'],
  );
  assert.deepEqual(report.sourceLinks, { status: 'not-collected' });
  assert.doesNotMatch(JSON.stringify(report), /input-only-value|output-only-value/);
});

test('a retained source link does not change the causal walk', async () => {
  const { snapshot, sourceLinks } = fixture();
  const report = await inspectSnapshotKey(snapshot, 'answer', sourceLinks);
  const baseline = await inspectSnapshotKey(snapshot, 'answer');
  assert.deepEqual(report.walk, baseline.walk);
  assert.equal(report.sourceLinks.links[0]?.standing, 'witnessed', JSON.stringify(report.sourceLinks));
  assert.doesNotMatch(JSON.stringify(report), /input-only-value|output-only-value/);
});

test('surfaces missing identity and distinguishes a key without a visible writer', async () => {
  const { snapshot } = fixture();
  const missingKey = await inspectSnapshotKey(snapshot, 'unwritten');
  assert.deepEqual(missingKey.writerBasis, ['never-written']);
  assert.equal(missingKey.walk, null);
  assert.equal(missingKey.sourceLinks.status, 'not-queried');
  const missingAddress = await inspectSnapshotKey({ ...snapshot, logAddress: undefined }, 'answer');
  assert.deepEqual(missingAddress.projectionGaps, [{ code: 'not-collected' }]);
  assert.equal(missingAddress.writer, null);
});

test('a saved decision claim cannot opt itself in or supply a missing root', async () => {
  const { snapshot } = fixture();
  const policy = { logRunId: 'run', runtimeStageId: 'prepare', key: 'history', trueRuleIndex: 0 };
  const baseline = await inspectSnapshotKey(snapshot, 'answer');
  snapshot.decisionPolicy = policy;
  snapshot.decisionMatch = { status: 'matched', label: 'private-label' };
  assert.deepEqual(await inspectSnapshotKey(snapshot, 'answer'), baseline);
  assert.ok(!Object.hasOwn(baseline, 'decisionMatch'));
  delete snapshot.logAddress;
  const report = await inspectSnapshotKey(snapshot, 'answer', undefined, policy);
  assert.deepEqual(report.decisionMatch, { status: 'unknown' });
  assert.equal(report.walk, null);
});

test('a reader match must join one root entry, decision and comparison on the selected walk', () => {
  const address = { logRunId: 'run', drillPath: [] };
  const policy = { logRunId: 'run', runtimeStageId: 'route#1', key: 'flag', trueRuleIndex: 1 };
  const root = {
    address,
    commitLog: [commit('check#0', 0, { flag: true }), commit('route#1', 1, {}), commit('go#2', 2, { answer: 'ok' })],
  };
  const graph = createRecordGraph([root]);
  const match = {
    status: 'matched',
    deciderId: 'route#1',
    deciderCommitIdx: 1,
    entryId: 'go#2',
    entryCommitIdx: 2,
    sourceId: 'check#0',
    sourceCommitIdx: 0,
    key: 'flag',
    ruleIndex: 1,
    conditionIndex: 0,
  };
  const node = (commitIdx, key, drillPath = []) =>
    graph.nodeId(
      { ...address, drillPath },
      {
        runtimeStageId: root.commitLog[commitIdx].runtimeStageId,
        commitIdx,
        key,
      },
    );
  const entry = node(2, 'answer');
  const control = { from: entry, to: node(1), kind: 'control', attribution: 'recorded-control' };
  const condition = { key: 'flag', op: 'eq', ruleIndex: 1, conditionIndex: 0 };
  const read = {
    from: node(1),
    to: node(0, 'flag'),
    kind: 'data',
    attribution: 'recorded-read',
    comparisons: [condition],
  };
  const project = (edges, start = entry) => {
    const nodes = [...new Set(edges.flatMap(({ from, to }) => [from, to]))];
    const detail = { ...match, actualSummary: 'private', result: true, label: 'private', threshold: true };
    return describeDecision(detail, policy, root, graph, start, { nodes, edges });
  };
  assert.deepEqual(project([control, read]), match);
  const unknown = { status: 'unknown' };
  const child = node(2, 'answer', ['child']);
  assert.deepEqual(project([{ ...control, from: child }, read], child), unknown);
  assert.deepEqual(project([control, read], node(0, 'flag')), unknown);
  for (const edges of [
    [control, control, read],
    [control, read, read],
    [control, { ...read, to: node(0, 'flag', ['child']) }],
    [control, { ...read, from: node(1, undefined, ['child']) }],
    [control, { ...read, attribution: 'stage' }],
    [control, { ...read, comparisons: [{ ...condition, ruleIndex: 0 }] }],
    [control, { ...read, comparisons: [{ ...condition, op: 'ne' }] }],
  ]) {
    assert.deepEqual(project(edges), unknown);
  }
});

test('the command reads saved JSON, accepts a bound inventory, and rejects malformed input', async (context) => {
  const { snapshot, sourceLinks } = fixture();
  const directory = await mkdtemp(join(tmpdir(), 'footprint-why-test-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const snapshotPath = join(directory, 'snapshot.json');
  const sourceLinksPath = join(directory, 'source-links.json');
  await writeFile(snapshotPath, JSON.stringify(snapshot));
  await writeFile(sourceLinksPath, JSON.stringify(sourceLinks));

  const command = fileURLToPath(new URL('why.mjs', import.meta.url));
  const run = (...options) =>
    spawnSync(process.execPath, [command, snapshotPath, 'answer', '--source-links', sourceLinksPath, ...options], {
      encoding: 'utf8',
    });
  const completed = run();
  assert.equal(completed.status, 0, completed.stderr);
  assert.deepEqual(JSON.parse(completed.stdout), await inspectSnapshotKey(snapshot, 'answer', sourceLinks));

  const short = run('--text');
  assert.equal(short.status, 0, short.stderr);
  assert.match(short.stdout, /^answer: last written by answer \(commit 1\)\nassigned the same value: reassert\n/);
  assert.match(short.stdout, /\n {4}<- prepare prepared \(read\)\n/);
  assert.match(short.stdout, /\nsource links: 1/);
  assert.doesNotMatch(short.stdout, /input-only-value|output-only-value/);
  assert.ok(short.stdout.length * 5 < completed.stdout.length);

  const policyPath = join(directory, 'decision-policy.json');
  await writeFile(policyPath, JSON.stringify({ logRunId: 'private-other-run' }));
  const optedIn = run('--decision-policy', policyPath);
  assert.equal(optedIn.status, 0, optedIn.stderr);
  assert.deepEqual(JSON.parse(optedIn.stdout), {
    ...JSON.parse(completed.stdout),
    decisionMatch: { status: 'unknown' },
  });
  await writeFile(policyPath, '{"private-value":');
  const invalid = run('--decision-policy', policyPath);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /not valid JSON/);
  assert.doesNotMatch(invalid.stderr, /private-value/);
  assert.equal(invalid.stdout, '');

  await writeFile(snapshotPath, '{');
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not valid JSON/);
  assert.equal(refused.stdout, '');
});
