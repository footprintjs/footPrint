const assert = require('node:assert/strict');

const modes = ['ordinary', 'selected', 'kind-at-entry', 'kind-at-hop', 'function-at-hop', 'target-at-hop'];

async function dispatch(api, mode, { synthesizeWriter = false, removeHandoff = false } = {}) {
  const { flowChart, FlowChartExecutor, FlowchartTraverser, RecordFrame, SharedMemory, settledMount } = api;
  const counts = { child: 0, mapper: 0, install: 0, producedHop: 0, successor: 0, other: 0 };
  const child = flowChart('Child', () => {
    counts.child++;
    return { count: 2 };
  }, 'child').build();
  const options = { outputMapper(result) { counts.mapper++; return result; } };
  const chart = flowChart('Prior', (scope) => { scope.count = 1; }, 'prior')
    .addSubFlowChartNext('selected', child, 'Selected', mode === 'ordinary' ? options : settledMount(options))
    .addFunction('After', () => { counts.successor++; }, 'after')
    .build();
  const target = chart.root.next.next;
  const installFanout = () => {
    target.isDynamicParallel = true;
    target.parallelForEach = {
      items() { counts.other++; return []; },
      branch: () => child,
      into: 'selectedItems',
    };
  };
  if (mode === 'kind-at-entry') installFanout();
  const traverser = FlowchartTraverser.prototype;
  const step = traverser.executeNodeStep;
  traverser.executeNodeStep = async function (...args) {
    const result = await step.apply(this, args);
    if (args[0].id === 'selected' && result?.node === target) {
      counts.producedHop++;
      if (mode === 'kind-at-hop') installFanout();
      if (mode === 'function-at-hop') target.fn = () => { counts.other++; };
      if (mode === 'target-at-hop') result.node = { ...target, fn: () => { counts.other++; } };
      if (removeHandoff) delete result.mountSuccessor;
    }
    return result;
  };
  const writer = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  if (!writer && synthesizeWriter) {
    Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
      configurable: true,
      value() {
        return {
          commit: (stamp) => {
            this.commit(stamp);
            counts.install++;
          },
          take: () => ({ kind: 'landed', generation: Symbol('test swap') }),
          dispose() {},
        };
      },
    });
  }
  const memory = SharedMemory.prototype;
  const replaceGeneration = memory.replaceGeneration;
  if (writer && typeof replaceGeneration === 'function') {
    memory.replaceGeneration = function (next, previous, observation) {
      const result = replaceGeneration.call(this, next, previous, observation);
      if (observation !== undefined && next.count !== previous.count) counts.install++;
      return result;
    };
  }
  const executor = new FlowChartExecutor(chart);
  let error;
  try {
    await executor.run();
  } catch (failure) {
    error = failure.message;
  } finally {
    traverser.executeNodeStep = step;
    if (writer && typeof replaceGeneration === 'function') memory.replaceGeneration = replaceGeneration;
    if (!writer && synthesizeWriter) Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
  }
  return { mode, counts, count: executor.getSnapshot().sharedState.count, error };
}

function assertDispatch(row) {
  if (row.mode === 'kind-at-entry') {
    assert.deepEqual(row.counts, { child: 0, mapper: 0, install: 0, producedHop: 0, successor: 0, other: 0 });
    assert.equal(row.count, 1);
  } else {
    const accepted = row.mode === 'selected' || row.mode === 'ordinary';
    assert.deepEqual(row.counts, { child: 1, mapper: 1, install: +(row.mode !== 'ordinary'), producedHop: 1, successor: +accepted, other: 0 });
    assert.equal(row.count, 2);
  }
  if (row.mode.includes('-at-')) assert.match(row.error, /declaration unavailable/);
  else assert.equal(row.error, undefined);
}

module.exports = { assertDispatch, dispatch, modes };
