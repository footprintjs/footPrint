const assert = require('node:assert/strict');

const cases = ['author', 'bind'].flatMap((mode) =>
  ['seed-order', 'pausable-seed', 'seed-throw', 'unproved-child', 'no-upgrade'].map((name) => [mode, name]),
);

async function runEnrollment(api, mode, name) {
  const { flowChart, FlowChartBuilder, FlowChartExecutor, stageCompilerChart, buildStageBound } = api;
  const events = [];
  const before = () => events.push('prelude');
  const kind = mode === 'author' ? 'author' : before;
  const buildOuter = (source) =>
    stageCompilerChart(before, 'Outer', () => undefined, 'outer').addSubFlowChartNext('seed-source', source);
  const counts = { sourceAccess: 0, child: 0 };
  const refusal = /declaration unavailable/;
  if (name === 'unproved-child' || name === 'no-upgrade') {
    const existing = flowChart(
      'Ordinary',
      () => {
        counts.child++;
        return 7;
      },
      'ordinary',
    );
    existing.addFunction('Tail', () => 7, 'tail');
    Object.defineProperty(existing, 'build', {
      get() {
        counts.sourceAccess++;
        return FlowChartBuilder.prototype.build;
      },
    });
    if (name === 'no-upgrade') {
      assert.equal(api.authorStageSource, undefined);
      assert.equal(api.bindStagePrelude, undefined);
      assert.throws(() => stageCompilerChart(existing, 'Attempt', () => undefined, 'attempt'), refusal);
      assert.throws(() => buildStageBound(existing), refusal);
      assert.equal(await new FlowChartExecutor(FlowChartBuilder.prototype.build.call(existing)).run(), 7);
    } else {
      const builder = stageCompilerChart(kind, 'Seed', () => undefined, 'seed');
      const source = FlowChartBuilder.prototype.build.call(existing);
      assert.throws(() => builder.addSubFlowChartNext('ordinary', source), refusal);
      assert.throws(() => builder.build(), refusal);
      assert.equal(counts.child, 0);
    }
    assert.equal(counts.sourceAccess, 0);
    return { mode, name, counts };
  }

  const nativeDefine = Object.defineProperty;
  const marker = Symbol.for('footprintjs.s5-stage-compiler-builder');
  let markerOwner;
  const controlError = new Error('seed options refused');
  let builder;
  let pausable;
  const execute = () => {
    events.push('body');
    return 7;
  };
  const options = {
    get structureRecorders() {
      events.push('options');
      assert.ok(markerOwner instanceof FlowChartBuilder);
      if (name === 'seed-throw') throw controlError;
      return [
        {
          id: 'seed-order',
          onStageAdded(event) {
            pausable = event.isPausable;
            events.push('record:' + event.stageId);
          },
        },
      ];
    },
  };
  Object.defineProperty = (object, key, descriptor) => {
    if (key === marker) {
      assert.equal(markerOwner, undefined);
      markerOwner = object;
      events.push('mark');
    }
    return nativeDefine(object, key, descriptor);
  };
  try {
    const seed =
      name === 'pausable-seed'
        ? {
            execute() {
              events.push('body');
            },
            resume() {
              return 7;
            },
          }
        : execute;
    if (name === 'seed-throw') {
      assert.throws(
        () => stageCompilerChart(kind, 'Seed', seed, 'seed', options),
        (error) => error === controlError,
      );
    } else {
      builder = stageCompilerChart(kind, 'Seed', seed, 'seed', options);
    }
  } finally {
    Object.defineProperty = nativeDefine;
  }
  if (name === 'seed-throw') {
    assert.equal(builder, undefined);
    assert.deepEqual(events, ['mark', 'options']);
  } else {
    assert.equal(builder, markerOwner);
    assert.deepEqual(events, ['mark', 'options', 'options', 'record:seed']);
    assert.equal(pausable, name === 'pausable-seed' ? true : undefined);
    const source = buildStageBound(builder);
    const chart = mode === 'author' ? buildStageBound(buildOuter(source)) : source;
    await new FlowChartExecutor(chart).run();
    assert.deepEqual(events.slice(4), mode === 'author' ? ['prelude', 'prelude', 'body'] : ['prelude', 'body']);
    if (name === 'pausable-seed') assert.equal(typeof source.root.resumeFn, 'function');
  }
  return { mode, name, events, counts };
}

module.exports = { cases, runEnrollment };
