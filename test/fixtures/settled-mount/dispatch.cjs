const assert = require('node:assert/strict');

const modes = [
  'ordinary', 'selected', 'kind-at-entry', 'kind-at-hop', 'function-at-hop', 'target-at-hop',
  'ordinary-inherited', 'inherited-at-entry', 'inherited-at-hop', 'getter-at-entry', 'getter-at-hop',
  'subflow-getter-at-hop',
];

async function dispatch(api, mode, { synthesizeWriter = false, removeHandoff = false } = {}) {
  const { createRunLifecycle, flowChart, FlowChartExecutor, FlowchartTraverser, RecordFrame, SharedMemory, settledMount } = api;
  const counts = {
    setup: 0, resourceOpen: 0, resourceClose: 0, child: 0, mapper: 0, install: 0,
    producedHop: 0, getters: 0, successor: 0, other: 0,
  };
  const ordinary = mode.startsWith('ordinary');
  const child = flowChart('Child', () => {
    counts.child++;
    return { count: 2 };
  }, 'child').build();
  createRunLifecycle(child, {
    runnerId: 'dispatch-child',
    componentSetup(component) {
      counts.setup++;
      counts.resourceOpen++;
      component.onFinalize(() => { counts.resourceClose++; });
      return {};
    },
  }).slot('component');
  const options = { outputMapper(result) { counts.mapper++; return result; } };
  const chart = flowChart('Prior', (scope) => { scope.count = 1; }, 'prior')
    .addSubFlowChartNext('selected', child, 'Selected', ordinary ? options : settledMount(options))
    .addFunction('After', () => { counts.successor++; }, 'after')
    .build();
  const target = chart.root.next.next;
  const fanout = {
    items() { counts.other++; return []; },
    branch: () => child,
    into: 'selectedItems',
  };
  const installFanout = () => {
    target.isDynamicParallel = true;
    target.parallelForEach = fanout;
  };
  const useInheritedFanout = () => Object.setPrototypeOf(target, { isDynamicParallel: true, parallelForEach: fanout });
  const useInheritedGetters = () => Object.setPrototypeOf(target, {
    get isDynamicParallel() { counts.getters++; return true; },
    get parallelForEach() { counts.getters++; return fanout; },
  });
  if (mode === 'kind-at-entry') installFanout();
  if (mode === 'inherited-at-entry' || mode === 'ordinary-inherited') useInheritedFanout();
  if (mode === 'getter-at-entry') useInheritedGetters();
  const traverser = FlowchartTraverser.prototype;
  const step = traverser.executeNodeStep;
  traverser.executeNodeStep = async function (...args) {
    const result = await step.apply(this, args);
    if (args[0].id === 'selected' && result?.node === target) {
      counts.producedHop++;
      if (mode === 'kind-at-hop') installFanout();
      if (mode === 'inherited-at-hop') useInheritedFanout();
      if (mode === 'getter-at-hop') useInheritedGetters();
      if (mode === 'subflow-getter-at-hop') Object.setPrototypeOf(target, {
        get isSubflowRoot() { counts.getters++; return false; },
      });
      if (mode === 'function-at-hop') target.fn = () => { counts.other++; };
      if (mode === 'target-at-hop') result.node = { ...target, fn: () => { counts.other++; } };
      if (removeHandoff) {
        const successor = api.takeSuccessor(result.context);
        assert.equal(typeof successor, 'function');
      }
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
  const duringEntry = row.mode.endsWith('-at-entry');
  const accepted = row.mode === 'selected' || row.mode.startsWith('ordinary');
  const entered = +!duringEntry;
  assert.deepEqual(row.counts, {
    setup: entered, resourceOpen: entered, resourceClose: entered,
    child: entered, mapper: entered, install: +(entered && !row.mode.startsWith('ordinary')),
    producedHop: entered, getters: 0, successor: +(accepted && row.mode !== 'ordinary-inherited'),
    other: +(row.mode === 'ordinary-inherited'),
  });
  assert.equal(row.count, duringEntry ? 1 : 2);
  if (accepted) assert.equal(row.error, undefined);
  else assert.match(row.error, /declaration unavailable/);
}

module.exports = { assertDispatch, dispatch, modes };
