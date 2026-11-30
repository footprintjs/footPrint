const assert = require('node:assert/strict');

async function runLoop(api, { enclosing, withdrawal, synthesizeWriter = false }) {
  const { FlowChartExecutor, flowChart, createRunLifecycle, settledMount, declareCheckedFunctionBranches, RecordFrame, SharedMemory } = api;
  const counts = { installs: 0, child: 0, mapper: 0, loops: 0, continued: 0, final: 0, tail: 0, idReads: 0 };
  const visits = [];
  const getterFailure = new Error('fixture read the live loop target');
  const child = flowChart('Child', (scope) => {
    counts.child++;
    const next = scope.$getArgs().pass;
    return { pass: next, slots: next === 1 ? ['active'] : [] };
  }, 'child').build();
  const owner = createRunLifecycle(child, { runnerId: 'checked-loop-fixture', componentSetup(component) {
    visits.push(component.origin.runtimeStageId);
    return {};
  }});
  owner.slot('component');
  const offer = settledMount({
    inputMapper(parent) { return { pass: parent.pass + 1 }; },
    outputMapper(output) { counts.mapper++; return output; },
    arrayMerge: api.ArrayMergeMode.Replace,
  });
  declareCheckedFunctionBranches(offer);
  let builder = flowChart('Seed', (scope) => { scope.pass = 0; scope.slots = ['prior']; }, 'seed');
  if (enclosing) {
    builder = builder.addDeciderFunction('Outer', () => 'enter', 'outer')
      .addFunctionBranch('enter', 'Enter', () => undefined).end()
      .addFunction('Outer tail', (scope) => { counts.tail++; scope.$break(); return 'outer done'; }, 'tail');
  }
  const chart = builder.addSubFlowChartNext('pass', child, 'Pass', offer)
    .addDeciderFunction('Route', (scope) => scope.pass === 1 ? 'continue' : 'final', 'route')
    .addFunctionBranch('continue', 'Continue', (scope) => { counts.continued++; scope.branchCommitted = true; }, undefined, { loopTo: 'pass' })
    .addFunctionBranch('final', 'Final', () => { counts.final++; return 'done'; })
    .end().build();
  const outer = enclosing ? chart.root.next : undefined;
  const mount = outer ? outer.next.next : chart.root.next;
  // The ordinary branch reaches the same authored mount before the outer decider resumes its own tail.
  if (outer) outer.children[0].next = mount;

  const descriptor = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  const replaceGeneration = SharedMemory.prototype.replaceGeneration;
  if (!descriptor && synthesizeWriter) {
    Object.defineProperty(RecordFrame.prototype, 'observeCommit', { configurable: true, value() {
      return {
        commit: (stamp) => { this.commit(stamp); counts.installs++; },
        take: () => ({ kind: 'landed', generation: Symbol('synthetic writer receipt') }),
        dispose() {},
      };
    }});
  } else if (descriptor) {
    SharedMemory.prototype.replaceGeneration = function (next, previous, observation) {
      const value = replaceGeneration.call(this, next, previous, observation);
      if (observation !== undefined && next.pass !== previous.pass) counts.installs++;
      return value;
    };
  }
  let executor;
  let value;
  let error;
  try {
    executor = new FlowChartExecutor(chart);
    executor.attachCombinedRecorder({ id: 'loop-withdrawal-fixture', onLoop() {
      counts.loops++;
      if (withdrawal) Object.defineProperty(mount, 'id', { configurable: true, enumerable: true, get() {
        counts.idReads++;
        throw getterFailure;
      }});
    }});
    value = await executor.run();
  } catch (failure) {
    error = failure;
  } finally {
    if (!descriptor && synthesizeWriter) Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
    if (descriptor) SharedMemory.prototype.replaceGeneration = replaceGeneration;
  }
  const { pass, slots, branchCommitted } = executor.getSnapshot().sharedState;
  return { enclosing, withdrawal, counts, visits, pass, slots, branchCommitted, value: value ?? null,
    error: error?.message ?? null, caughtGetter: error === getterFailure, realWriter: Boolean(descriptor) };
}

function assertLoop(row, baseline = false) {
  const vulnerable = baseline && row.enclosing && row.withdrawal;
  const passes = row.withdrawal ? 1 : 2;
  assert.deepEqual(row.counts, {
    installs: passes, child: passes, mapper: passes, loops: 1, continued: 1,
    final: row.withdrawal ? 0 : 1, tail: row.enclosing && !row.withdrawal ? 1 : 0,
    idReads: vulnerable ? 1 : 0,
  });
  assert.equal(row.visits.length, passes);
  assert.equal(new Set(row.visits).size, passes);
  assert.equal(row.pass, passes);
  assert.deepEqual(row.slots, row.withdrawal ? ['active'] : []);
  assert.equal(row.branchCommitted, true);
  assert.equal(row.caughtGetter, vulnerable);
  if (vulnerable) assert.equal(row.error, 'fixture read the live loop target');
  else if (row.withdrawal) assert.match(row.error, /declaration unavailable/);
  else assert.equal(row.error, null);
  assert.equal(row.value, row.withdrawal ? null : row.enclosing ? 'outer done' : 'done');
}

module.exports = { runLoop, assertLoop };
