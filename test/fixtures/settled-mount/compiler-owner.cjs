const assert = require('node:assert/strict');

const cases = ['bind', 'author'].flatMap((door) =>
  ['late-method', 'late-accessor', 'unknown-owner', 'proxy-owner'].map((mode) => [door, mode]),
);

async function probeOwner(api, door, mode) {
  const { flowChart, FlowChartBuilder, FlowChartExecutor, authorStageSource, bindStagePrelude, buildStageBound } = api;
  const counts = { foreignReads: 0, foreignCalls: 0, builds: 0, writer: 0, prelude: 0 };
  const prepare = () => {
    counts.prelude++;
  };
  const child = flowChart(
    'Write',
    () => {
      counts.writer++;
      return 7;
    },
    'write',
  ).build();
  const parent = flowChart('Parent', () => undefined, 'parent');
  parent.addSubFlowChartNext('child', child, 'Child', { outputMapper: (answer) => ({ result: answer }) });
  const foreignGuard = () => {
    counts.foreignCalls++;
  };
  let receiver = parent;
  if (mode === 'unknown-owner') {
    receiver = Object.create(FlowChartBuilder.prototype);
    Object.defineProperty(receiver, 'build', {
      value() {
        counts.builds++;
        return child;
      },
    });
  }
  if (mode === 'proxy-owner') {
    receiver = new Proxy(parent, {
      get(target, key, actual) {
        counts.foreignReads++;
        return Reflect.get(target, key, actual);
      },
    });
  } else if (mode === 'late-method') {
    Object.defineProperty(receiver, '_refuseStageCompilerEnrollment', { value: foreignGuard });
  } else {
    Object.defineProperty(receiver, '_refuseStageCompilerEnrollment', {
      get() {
        counts.foreignReads++;
        return foreignGuard;
      },
    });
  }

  let enrollmentError;
  try {
    if (door === 'bind') bindStagePrelude(receiver, prepare);
    else authorStageSource(receiver);
  } catch (failure) {
    enrollmentError = failure.message;
  }

  let compiled = false;
  let buildError;
  try {
    let chart = buildStageBound(receiver);
    if (door === 'author' && mode !== 'unknown-owner') {
      const outer = bindStagePrelude(
        flowChart('Outer', () => undefined, 'outer'),
        prepare,
      );
      outer.addSubFlowChartNext('source', chart, 'Source');
      chart = buildStageBound(outer);
    }
    compiled = true;
    // Leave the structural lookalike as a check for compiler registration only.
    if (mode !== 'unknown-owner') await new FlowChartExecutor(chart).run();
  } catch (failure) {
    buildError = failure.message;
  }

  let ordinaryResult;
  if (enrollmentError && !compiled && (mode === 'late-method' || mode === 'late-accessor')) {
    const executor = new FlowChartExecutor(parent.build());
    await executor.run();
    ordinaryResult = executor.getSnapshot().sharedState.result;
  }

  return { door, mode, counts, enrollmentError, buildError, compiled, ordinaryResult };
}

function assertOwner(row, { prior = false } = {}) {
  if (prior) {
    if (row.mode === 'proxy-owner') {
      assert.ok(row.counts.foreignReads > 0);
      assert.equal(row.compiled, false);
    } else {
      assert.equal(row.compiled, true);
      assert.equal(row.counts.foreignCalls, 1);
      assert.equal(row.counts.foreignReads, +(row.mode !== 'late-method'));
      if (row.mode === 'unknown-owner') assert.equal(row.counts.builds, 1);
      else assert.equal(row.counts.writer, 1);
    }
    return;
  }
  assert.match(row.enrollmentError, /declaration unavailable/);
  assert.match(row.buildError, /declaration unavailable/);
  assert.equal(row.compiled, false);
  const genuine = row.mode.startsWith('late');
  assert.deepEqual(row.counts, { foreignReads: 0, foreignCalls: 0, builds: 0, writer: +genuine, prelude: 0 });
  assert.equal(row.ordinaryResult, genuine ? 7 : undefined);
}

module.exports = { cases, probeOwner, assertOwner };
