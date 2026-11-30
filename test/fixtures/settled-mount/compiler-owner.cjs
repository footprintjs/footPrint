const assert = require('node:assert/strict');

const doors = ['build', 'linear', 'fork', 'decider', 'selector'];
const marker = Symbol.for('footprintjs.s5-stage-compiler-builder');

function entry(api, door) {
  const { flowChart, FlowChartBuilder } = api;
  if (door === 'build') return FlowChartBuilder.prototype.build;
  if (door === 'linear') return FlowChartBuilder.prototype.addSubFlowChartNext;
  if (door === 'fork') return FlowChartBuilder.prototype.addSubFlowChart;
  const spare = flowChart('Spare', () => undefined, 'spare');
  const list =
    door === 'decider'
      ? spare.addDeciderFunction('Route', () => 'child', 'route')
      : spare.addSelectorFunction('Route', () => ['child'], 'route');
  return Object.getPrototypeOf(list).addSubFlowChartBranch;
}

function target(api, door, scoped) {
  const counts = { recorder: 0, prelude: 0, child: 0, source: 0 };
  const seed = () => (door === 'build' ? 7 : undefined);
  const opts = {
    structureRecorders: [
      {
        id: 'owner',
        onSubflowMounted() {
          counts.recorder++;
        },
      },
    ],
  };
  const builder = scoped
    ? api.stageCompilerChart(() => counts.prelude++, 'Start', seed, 'start', opts)
    : api.flowChart('Start', seed, 'start', opts);
  let native = builder;
  if (door === 'decider') native = builder.addDeciderFunction('Route', () => 'child', 'route');
  if (door === 'selector') native = builder.addSelectorFunction('Route', () => ['child'], 'route');
  return { builder, native, counts };
}

async function runOrdinary(api, door, forwarding) {
  const { builder, native, counts } = target(api, door, false);
  const receiver = forwarding ? new Proxy(native, {}) : native;
  assert.equal(Object.hasOwn(builder, marker), false);
  assert.equal(Object.hasOwn(native, marker), false);
  let built;
  if (door === 'build') {
    built = entry(api, door).call(receiver);
  } else {
    const child = api
      .flowChart(
        'Child',
        () => {
          counts.child++;
          return 7;
        },
        'child',
      )
      .build();
    entry(api, door).call(receiver, 'child', child, 'Child', { outputMapper: (value) => ({ answer: value }) });
    if (door === 'decider' || door === 'selector') receiver.end();
    built = builder.build();
  }
  const executor = new api.FlowChartExecutor(built);
  const value = await executor.run();
  const answer = door === 'build' ? value : executor.getSnapshot().sharedState.answer;
  assert.equal(answer, 7);
  assert.deepEqual(counts, { recorder: +(door !== 'build'), prelude: 0, child: +(door !== 'build'), source: 0 });
  return { door, forwarding, counts, answer };
}

function rejectReceiver(api, borrower, door, wrap) {
  const { builder, native, counts } = target(api, door, true);
  const receiver =
    wrap === 'transparent'
      ? new Proxy(native, {})
      : wrap === 'lying'
      ? new Proxy(native, {
          get: (object, key, forwarding) => (key === marker ? false : Reflect.get(object, key, forwarding)),
        })
      : native;
  const source = new Proxy(
    {},
    {
      get() {
        counts.source++;
        throw new Error('borrowed source accessed');
      },
      getOwnPropertyDescriptor() {
        counts.source++;
        throw new Error('borrowed source inspected');
      },
    },
  );
  const spec = JSON.stringify(builder.toSpec());
  const map = [...builder._stageMap.keys()];
  assert.equal(Object.getOwnPropertyDescriptor(native, marker).configurable, false);
  assert.equal(Object.getOwnPropertyDescriptor(native, marker).writable, false);
  const operation = () => entry(borrower, door).call(receiver, 'child', source);
  assert.throws(operation, wrap === 'lying' ? TypeError : /declaration unavailable/);
  assert.equal(JSON.stringify(builder.toSpec()), spec);
  assert.deepEqual([...builder._stageMap.keys()], map);
  assert.equal(builder._subflowDefs.size, 0);
  assert.deepEqual(counts, { recorder: 0, prelude: 0, child: 0, source: 0 });
  return { door, wrap, counts };
}

async function runBound(api, door) {
  const { builder, native, counts } = target(api, door, true);
  const method = entry(api, door).bind(native);
  let result;
  if (door === 'build') {
    Object.defineProperty(builder, '_buildChart', {
      get() {
        counts.source++;
        throw new Error('checked assembly is native');
      },
    });
    result = method.call(new Proxy(native, {}));
  } else {
    const child = api
      .stageCompilerChart(
        'author',
        'Child',
        () => {
          counts.child++;
          return 7;
        },
        'child',
      )
      .build();
    method.call(new Proxy(native, {}), 'child', child, 'Child', { outputMapper: (value) => ({ answer: value }) });
    if (door === 'decider' || door === 'selector') native.end();
    result = api.buildStageBound(builder);
  }
  const executor = new api.FlowChartExecutor(result);
  const value = await executor.run();
  const answer = door === 'build' ? value : executor.getSnapshot().sharedState.answer;
  assert.equal(answer, 7);
  assert.equal(counts.prelude, door === 'build' ? 1 : door === 'linear' || door === 'fork' ? 2 : 3);
  assert.equal(counts.source, 0);
  return { door, counts, answer };
}

function rejectOlderSource(api, older) {
  const legacySource = older.flowChart('Older source', () => 7, 'older-source').build();
  const { builder, counts } = target(api, 'linear', true);
  assert.throws(() => builder.addSubFlowChartNext('child', legacySource), /declaration unavailable/);
  assert.throws(() => api.buildStageBound(builder), /declaration unavailable/);
  assert.deepEqual(counts, { recorder: 0, child: 0, prelude: 0, source: 0 });
  return { counts, olderBorrowRefused: true };
}

module.exports = { doors, runOrdinary, rejectReceiver, runBound, rejectOlderSource };
