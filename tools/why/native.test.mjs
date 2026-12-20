import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createRecordGraph, explain, recordScopesFromSnapshot } from 'foottrace/cause';
import { RecordFrame } from 'foottrace/write';
import { FlowChartExecutor, decide, derive, flowChart, ref } from '../../dist/esm/index.js';
import { controlDepRecorder } from '../../dist/esm/trace.js';

const command = fileURLToPath(new URL('why.mjs', import.meta.url));
const value = 'private-recorded-answer';

async function reopen(context, snapshot, key, decisionPolicy) {
  const directory = await mkdtemp(join(tmpdir(), 'footprint-why-native-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const location = join(directory, 'snapshot.json');
  await writeFile(location, JSON.stringify(snapshot));
  const args = [command, location, key];
  if (decisionPolicy !== undefined) {
    const policy = join(directory, 'decision-policy.json');
    await writeFile(policy, JSON.stringify(decisionPolicy));
    args.push('--decision-policy', policy);
  }
  const outcome = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.doesNotMatch(
    outcome.stdout,
    /private-|\b(?:805|750)\b|actualSummary|threshold|ruleLabel|"result"|decisionPolicy|trueRuleIndex/,
  );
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
  const chart = flowChart(
    'Observe',
    (scope) => {
      scope.queuedMs = initialWait;
    },
    'observe',
  )
    .addDeciderFunction('Check wait', decider, 'check')
    .addFunctionBranch('late', 'Pause', (scope) => {
      scope.status = 'private-paused';
    })
    .addFunctionBranch('within', 'Continue', (scope) => {
      scope.status = 'private-within';
    })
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
  const used = await checkout(context, (scope) => (scope.queuedMs > 750 ? 'late' : 'within'));
  const ignored = await checkout(context, (scope) => {
    void scope.queuedMs;
    return 'late';
  });
  const normalized = ({ snapshot, report }) => JSON.stringify(report.walk).replaceAll(snapshot.runId, 'RUN');
  assert.match(used.report.writer.runtimeStageId, /^late#/);
  assert.equal(normalized(used), normalized(ignored));
  assert.equal(used.input.classification, 'read');
  assert.ok(!Object.hasOwn(used.input, 'comparisons'));
});

test('a decider that replaces the wait cannot credit the old writer with its comparison', async (context) => {
  const { input } = await checkout(
    context,
    (scope) => {
      scope.queuedMs = 805;
      return filter('gt')(scope);
    },
    { initialWait: 20 },
  );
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

async function computed(wait, limit, trueRuleIndex = 0, { fallback = 'investigate', repeatFirst = false } = {}) {
  const rules = [
    { when: { timedOut: { eq: true } }, then: 'late', label: 'private-late-rule' },
    { when: { timedOut: { eq: false } }, then: 'within', label: 'private-within-rule' },
  ];
  if (trueRuleIndex === 1) rules.reverse();
  if (repeatFirst) rules[1].when = rules[0].when;
  const chart = flowChart(
    'Wait',
    (s) => {
      if (wait !== undefined) s.queuedMs = wait;
    },
    'measure',
  )
    .addFunction(
      'Policy',
      (s) => {
        if (limit !== undefined) s.waitLimitMs = limit;
      },
      'policy',
    )
    .addFunction(
      'Check',
      (s) => {
        derive(s, 'timedOut', { queuedMs: { gt: ref('waitLimitMs') } });
      },
      'check',
    )
    .addDeciderFunction('Route', (s) => decide(s, rules, fallback), 'route')
    .addFunctionBranch('late', 'Pause', (s) => {
      s.status = 'private-paused';
    })
    .addFunctionBranch('within', 'Continue', (s) => {
      s.status = 'private-within';
    })
    .addFunctionBranch('investigate', 'Investigate', (s) => {
      s.status = 'private-unknown';
    })
    .setDefault(fallback)
    .end()
    .build();
  const run = new FlowChartExecutor(chart, {
    readSources: true,
    writeProvenance: 'reads-prefix',
    captureCoverage: true,
  });
  run.attachCombinedRecorder(controlDepRecorder());
  await run.run();
  return run.getSnapshot();
}

function checkoutPolicy(snapshot, trueRuleIndex) {
  return {
    logRunId: snapshot.logAddress.logRunId,
    runtimeStageId: snapshot.commitLog[3].runtimeStageId,
    key: 'timedOut',
    trueRuleIndex,
  };
}

for (const trueRuleIndex of [0, 1]) {
  test(`Why needs a separate policy to identify a checkout rule (true at ${trueRuleIndex})`, async (context) => {
    const required = process.env.FOOTPRINT_TEST_DECISION_MATCH === 'required';
    if (!required && typeof RecordFrame.prototype.writeDerived !== 'function') return;
    for (const [wait, branch, ruleIndex] of [
      [805, 'late', trueRuleIndex],
      [750, 'within', 1 - trueRuleIndex],
    ]) {
      const saved = await reopen(context, await computed(wait, 750, trueRuleIndex), 'status');
      const { snapshot, report } = saved;
      assert.equal(snapshot.commitLog[4].stageId, branch);
      assert.ok(!Object.hasOwn(report, 'decisionMatch'));
      const decisionPolicy = checkoutPolicy(snapshot, trueRuleIndex);
      const approved = await reopen(context, snapshot, 'status', decisionPolicy);
      const { decisionMatch, ...ordinary } = approved.report;
      assert.deepEqual(ordinary, report);
      assert.ok(ordinary.walk.edges.some((edge) => edge.classification === 'derived'));
      const projection = recordScopesFromSnapshot(snapshot, { decisionPolicy });
      if (!required && !Object.hasOwn(projection, 'decisionMatch')) {
        assert.deepEqual(decisionMatch, { status: 'unknown' });
        continue;
      }
      assert.deepEqual(decisionMatch, {
        status: 'matched',
        deciderId: snapshot.commitLog[3].runtimeStageId,
        deciderCommitIdx: 3,
        entryId: snapshot.commitLog[4].runtimeStageId,
        entryCommitIdx: 4,
        sourceId: snapshot.commitLog[2].runtimeStageId,
        sourceCommitIdx: 2,
        key: 'timedOut',
        ruleIndex,
        conditionIndex: 0,
      });
    }
  });
}

test('the same branch and two checks do not prove a second-rule match', async (context) => {
  const required = process.env.FOOTPRINT_TEST_DECISION_MATCH === 'required';
  if (!required && typeof RecordFrame.prototype.writeDerived !== 'function') return;
  // At the limit the flag is false. Repeating the true condition makes both tests
  // miss, yet the default enters exactly the same branch as the valid second rule.
  const walks = [];
  for (const repeatFirst of [false, true]) {
    const snapshot = await computed(750, 750, 0, { fallback: 'within', repeatFirst });
    const policy = checkoutPolicy(snapshot, 0);
    const { report } = await reopen(context, snapshot, 'status', policy);
    assert.equal(report.writer.runtimeStageId, 'within#4');
    const { decisionMatch, ...ordinary } = report;
    walks.push(JSON.stringify(ordinary).replaceAll(snapshot.runId, 'RUN'));
    if (
      repeatFirst ||
      (!required && !Object.hasOwn(recordScopesFromSnapshot(snapshot, { decisionPolicy: policy }), 'decisionMatch'))
    ) {
      assert.deepEqual(decisionMatch, { status: 'unknown' });
    } else {
      assert.equal(decisionMatch.status, 'matched');
      assert.equal(decisionMatch.ruleIndex, 1);
    }
  }
  assert.equal(walks[0], walks[1]);
});

test('Why withholds a decision for a crossed plan, unrelated key, or default branch', async (context) => {
  if (typeof RecordFrame.prototype.writeDerived !== 'function') return;
  const snapshot = await computed(750, 750, 1);
  const policy = checkoutPolicy(snapshot, 1);
  for (const [key, supplied] of [
    ['status', { ...policy, trueRuleIndex: 0 }],
    ['status', { ...policy, logRunId: 'private-other-run' }],
    ['status', { ...policy, runtimeStageId: snapshot.commitLog[2].runtimeStageId }],
    ['status', { ...policy, key: 'queuedMs' }],
    ['timedOut', policy],
    ['unwritten', policy],
  ]) {
    const { report } = await reopen(context, snapshot, key, supplied);
    assert.deepEqual(report.decisionMatch, { status: 'unknown' });
  }
  const missing = await computed(805, undefined);
  const { report } = await reopen(context, missing, 'status', checkoutPolicy(missing, 0));
  assert.deepEqual(report.decisionMatch, { status: 'unknown' });

  // Editing only the numeric writer leaves the recorded computation inconsistent.
  const edited = structuredClone(snapshot);
  edited.commitLog[0].overwrite.queuedMs = 805;
  const stale = await reopen(context, edited, 'status', policy);
  assert.deepEqual(stale.report.decisionMatch, { status: 'unknown' });
  // The calculation remains recorded. Only its unchanged right operand can still be traced.
  assert.ok(stale.report.walk.gaps.some(({ code }) => code === 'unavailable'));
  assert.deepEqual(
    stale.report.walk.edges.flatMap((edge) => (edge.comparisons ?? []).flatMap((c) => c.operand ?? [])),
    ['right'],
  );
});

test('a saved numeric rule reaches both input writes, or refuses an older peer', async (context) => {
  if (process.env.FOOTPRINT_TEST_COMPUTATIONS === 'required') {
    assert.equal(typeof RecordFrame.prototype.writeDerived, 'function');
  }
  if (typeof RecordFrame.prototype.writeDerived !== 'function') {
    await assert.rejects(computed(805, 750), /foottrace/);
    return;
  }
  const { report, snapshot } = await reopen(context, await computed(805, 750), 'status');
  assert.equal(snapshot.sharedState.timedOut, true);
  assert.equal(snapshot.sharedState.status, 'private-paused');
  const { edges } = report.walk;
  assert.deepEqual(
    edges.map((e) => e.classification),
    ['control', 'compared', 'derived', 'compared', 'compared'],
  );
  const { scopes } = recordScopesFromSnapshot(snapshot);
  const graph = createRecordGraph(scopes);
  for (const [commitIdx, key, operand] of [
    [0, 'queuedMs', 'left'],
    [1, 'waitLimitMs', 'right'],
  ]) {
    const edge = edges[3 + commitIdx];
    assert.equal(edge.from, edges[2].to);
    assert.equal(
      edge.to,
      graph.nodeId(scopes[0].address, { runtimeStageId: snapshot.commitLog[commitIdx].runtimeStageId, commitIdx, key }),
    );
    assert.deepEqual(edge.comparisons, [{ op: 'gt', ruleIndex: 0, conditionIndex: 0, operand }]);
  }
  for (const pair of [
    [805, undefined],
    [undefined, 750],
    [undefined, undefined],
  ]) {
    const missing = await reopen(context, await computed(...pair), 'status');
    assert.equal(missing.snapshot.sharedState.timedOut, null);
    assert.equal(missing.snapshot.sharedState.status, 'private-unknown');
    assert.equal(missing.report.walk.confidence, 'incomplete');
    assert.ok(!missing.report.walk.edges.some((e) => e.classification === 'derived'));
  }
});

for (const commitValues of ['full', 'delta']) {
  test(
    'a second ' + commitValues + ' evaluation explains the retry without replacing the state writer',
    async (context) => {
      const enabled = {
        captureEvaluations: true,
        readSources: true,
        writeProvenance: 'reads-prefix',
        commitValues,
        captureCoverage: true,
      };
      let attempts = 0;
      const chart = flowChart(
        'Measure',
        (s) => {
          s.busy = 3;
          s.slots = 2;
        },
        'measure',
      )
        .addFunction('Capacity', (s) => derive(s, 'wait', { busy: { gt: ref('slots') } }), 'capacity')
        .addFunction(
          'Payment',
          (s) => {
            s.latency = 805;
          },
          'payment',
        )
        .addFunction(
          'Deadline',
          (s) => {
            s.deadline = 750;
          },
          'deadline',
        )
        .addFunction(
          'Retry',
          (s) => {
            derive(s, 'wait', { latency: { gte: ref('deadline') } });
            if (++attempts === 1) throw new Error('transient failure');
          },
          'retry',
        )
        .retry({ attempts: 2 })
        .addDeciderFunction(
          'Route',
          (s) => decide(s, [{ when: { wait: { eq: true } }, then: 'pause' }], 'finish'),
          'route',
        )
        .addFunctionBranch('pause', 'Pause', (s) => {
          s.status = 'private-wait';
        })
        .addFunctionBranch('finish', 'Finish', (s) => {
          s.status = 'private-finish';
        })
        .setDefault('finish')
        .end()
        .build();
      if (process.env.FOOTPRINT_TEST_EVALUATIONS === 'required') assert.equal(RecordFrame.supportsEvaluations, true);
      if (RecordFrame.supportsEvaluations !== true) {
        assert.throws(() => new FlowChartExecutor(chart, enabled), /foottrace/);
        return;
      }
      const run = new FlowChartExecutor(chart, enabled);
      run.attachCombinedRecorder(controlDepRecorder());
      await run.run();
      const { snapshot, report } = await reopen(context, run.getSnapshot(), 'status');
      const route = report.walk.edges.find((e) => e.comparisons?.some((c) => c.op === 'eq'));
      assert.match(route.to, /capacity#/);
      assert.equal(route.evaluationBeforeRead?.stateEffect, 'unchanged');
      assert.equal(attempts, 2);
      assert.equal(route.evaluationBeforeRead.commitIdx, 4);
      assert.match(route.evaluationBeforeRead.attemptId, /^retry#\d+@2$/);
      for (const { ordinal, key } of route.evaluationBeforeRead.inputs) {
        const read = snapshot.readSources.record.occurrences.find((r) => r.ordinal === ordinal);
        assert.equal(read.attemptId, route.evaluationBeforeRead.attemptId);
        assert.equal(read.key, key);
        assert.equal(read.disposition, 'released');
      }
      assert.equal(route.evaluationBeforeRead.op, 'gte');
      assert.deepEqual(
        route.evaluationBeforeRead.inputs.map((x) => x.key),
        ['latency', 'deadline'],
      );
      assert.match(route.evaluationBeforeRead.inputs[0].nodeId, /payment#/);
      assert.match(route.evaluationBeforeRead.inputs[1].nodeId, /deadline#/);
      assert.deepEqual(snapshot.commitLog[4].trace, []);
      const direct = (await reopen(context, snapshot, 'wait')).report;
      assert.equal(direct.writer.commitIdx, 1);
      assert.deepEqual(direct.latestEvaluation, route.evaluationBeforeRead);

      for (const damage of ['missing', 'withheld', 'wrong-read', 'unknown', 'ordinary', 'oversized']) {
        const copy = structuredClone(snapshot);
        const retry = copy.commitLog[4];
        if (damage === 'missing') delete retry.unchangedSets;
        if (damage === 'withheld') retry.unchangedSets = null;
        if (damage === 'oversized') retry.unchangedSets = Array(100_001).fill(0);
        if (damage === 'wrong-read') retry.unchangedSets[0].derivation.left.ordinal = 1;
        if (damage === 'unknown') retry.unchangedSets[0].result = null;
        if (damage === 'ordinary') retry.unchangedSets = [{ path: 'wait', readKeys: [] }];
        const { report: bad } = await reopen(context, copy, 'wait');
        assert.equal(bad.latestEvaluation.status, 'unknown', damage);
        assert.equal(bad.writer.commitIdx, 1);
        const routeReport = (await reopen(context, copy, 'status')).report;
        const edge = routeReport.walk.edges.find((e) => e.comparisons?.some((c) => c.op === 'eq'));
        assert.equal(edge.evaluationBeforeRead.status, 'unknown', damage);
      }
      for (const entry of snapshot.commitLog) delete entry.unchangedSets;
      const older = (await reopen(context, snapshot, 'status')).report;
      assert.ok(!Object.hasOwn(older, 'latestEvaluation'));
      assert.ok(older.walk.edges.every((edge) => !Object.hasOwn(edge, 'evaluationBeforeRead')));
    },
  );
}
