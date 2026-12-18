import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createRecordGraph, explain, recordScopesFromSnapshot } from 'foottrace/cause';
import { FlowChartExecutor, decide, flowChart } from '../../dist/esm/index.js';
import { controlDepRecorder } from '../../dist/esm/trace.js';

const command = fileURLToPath(new URL('why.mjs', import.meta.url));
const value = 'private-recorded-answer';

async function reopen(context, snapshot, key) {
  const directory = await mkdtemp(join(tmpdir(), 'footprint-why-native-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const location = join(directory, 'snapshot.json');
  await writeFile(location, JSON.stringify(snapshot));
  const outcome = spawnSync(process.execPath, [command, location, key], { encoding: 'utf8' });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.doesNotMatch(outcome.stdout, /private-|\b(?:805|750)\b|actualSummary|threshold|ruleLabel|"result"/);
  return { snapshot: JSON.parse(await readFile(location, 'utf8')), report: JSON.parse(outcome.stdout) };
}

const start = () =>
  flowChart(
    'Set answer',
    (scope) => {
      scope.answer = value;
    },
    'set-answer',
  );

for (const commitValues of ['full', 'delta']) {
  test(`reports a deleted key separately from its removal stage in a native ${commitValues} record`, async (context) => {
    async function savedReport(chart) {
      const executor = new FlowChartExecutor(chart, { commitValues });
      await executor.run();
      return reopen(context, executor.getSnapshot(), 'answer');
    }

    const deletion = start()
      .addFunction('Remove answer', (scope) => scope.$delete('answer'), 'remove-answer')
      .build();
    const { snapshot, report } = await savedReport(deletion);
    const remover = snapshot.commitLog.find(({ stageId }) => stageId === 'remove-answer');
    assert.ok(remover);
    assert.deepEqual(report.writer, {
      runtimeStageId: remover.runtimeStageId,
      commitIdx: snapshot.commitLog.indexOf(remover),
    });
    assert.ok(report.walk);
    assert.deepEqual(report.valueBasis, ['deleted']);

    const control = await savedReport(start().build());
    assert.ok(control.report.writer);
    assert.deepEqual(control.report.valueBasis, []);
  });
}

const filter = (op) => (scope) =>
  decide(scope, [{ when: { queuedMs: { [op]: 750 } }, then: 'late', label: 'private-rule' }], 'within');

async function saveCheckout(context, decider, { redact = false, initialWait = 805, record = true } = {}) {
  const chart = flowChart('Observe', (scope) => { scope.queuedMs = initialWait; }, 'observe')
    .addDeciderFunction('Check wait', decider, 'check')
    .addFunctionBranch('late', 'Pause', (scope) => { scope.status = 'private-paused'; })
    .addFunctionBranch('within', 'Continue', (scope) => { scope.status = 'private-within'; })
    .setDefault('within')
    .end()
    .build();
  const executor = new FlowChartExecutor(chart);
  executor.setReadTracking('full');
  if (redact) executor.setRedactionPolicy({ keys: ['queuedMs'] });
  if (record) executor.attachCombinedRecorder(controlDepRecorder());
  await executor.run();
  return reopen(context, executor.getSnapshot({ redact }), 'status');
}

test('a missing decision recorder leaves a gap instead of guessing why the checkout paused', async (context) => {
  const { snapshot, report } = await saveCheckout(context, filter('gt'), { record: false });
  assert.equal(snapshot.recorders, undefined);
  assert.match(report.writer.runtimeStageId, /^late#/);
  assert.deepEqual(report.walk.edges, []);
  assert.equal(report.walk.confidence, 'incomplete');
  assert.ok(report.walk.gaps.some(({ code }) => code === 'not-collected'));
});

async function checkout(context, decider, options) {
  const { snapshot, report } = await saveCheckout(context, decider, options);
  const { edges } = report.walk;
  assert.equal(edges.length, 2);
  const [control, input] = edges;
  // Use the same saved bytes for a detailed read. Never inject recorder data.
  const { scopes } = recordScopesFromSnapshot(snapshot);
  const graph = createRecordGraph(scopes, { includeComparisonValues: true });
  const node = (commitIdx, key) =>
    graph.nodeId(snapshot.logAddress, { runtimeStageId: snapshot.commitLog[commitIdx].runtimeStageId, commitIdx, key });
  assert.equal(control.classification, 'control');
  assert.equal(control.from, node(2, 'status'));
  assert.equal(control.to, node(1));
  assert.equal(control.to, input.from);
  assert.equal(input.to, node(0, 'queuedMs'));
  return { snapshot, report, input, graph };
}

test('a saved checkout cannot distinguish a plain comparison from an ignored read', async (context) => {
  const used = await checkout(context, (scope) => scope.queuedMs > 750 ? 'late' : 'within');
  const ignored = await checkout(context, (scope) => { void scope.queuedMs; return 'late'; });
  const normalized = ({ snapshot, report }) => JSON.stringify(report.walk).replaceAll(snapshot.runId, 'RUN');
  assert.match(used.report.writer.runtimeStageId, /^late#/);
  assert.equal(normalized(used), normalized(ignored));
  assert.equal(used.input.classification, 'read');
  assert.ok(!Object.hasOwn(used.input, 'comparisons'));
});

test('a decider that replaces the wait cannot credit the old writer with its comparison', async (context) => {
  const { input } = await checkout(context, (scope) => {
    scope.queuedMs = 805;
    return filter('gt')(scope);
  }, { initialWait: 20 });
  assert.equal(input.classification, 'read');
  assert.ok(!Object.hasOwn(input, 'comparisons'));
});

test('an unknown operator produces no comparison even with a recorded false result', async (context) => {
  const { report, input } = await checkout(context, filter('gle'));
  assert.match(report.writer.runtimeStageId, /^within#/);
  assert.equal(input.classification, 'read');
  assert.ok(!Object.hasOwn(input, 'comparisons'));
});

for (const redact of [false, true]) {
  test(`saved checkout comparison details stay out of Why (redaction ${redact})`, async (context) => {
    const { graph, report, input } = await checkout(context, filter('gt'), { redact });
    assert.match(report.writer.runtimeStageId, /^late#/);
    assert.equal(input.classification, 'compared');
    assert.deepEqual(input.comparisons, [{ op: 'gt', ruleIndex: 0, conditionIndex: 0 }]);

    const { backward } = await explain(graph, report.walk.edges[0].from, { includeBackward: true });
    const edge = backward.edges.find(({ from, to }) => from === input.from && to === input.to);
    assert.equal(edge.comparisons.length, 1);
    const [condition] = edge.comparisons;
    assert.equal(condition.op, 'gt');
    assert.equal(condition.actualSummary, redact ? '[REDACTED]' : '805');
    assert.equal(condition.threshold, redact ? '[REDACTED]' : 750);
    assert.equal(condition.result, true);
  });
}
