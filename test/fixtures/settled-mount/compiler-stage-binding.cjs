const assert = require('node:assert/strict');

const modes = [
  'ordinary',
  'ordinary-read-getter',
  'checked',
  'checked-refusal',
  'read-getter',
  'read-map',
  'read-entry',
  'read-order',
  'read-iterator',
  'writer-getter',
  'branch-getter',
  'old-read-binding',
  'old-write-binding',
  'unproved-read',
  'unproved-write',
  'late-failure',
  'live-replaced-alias',
  'route-replaced-alias',
  'foreign-compiled-read',
];

function snapshotCounts(counts) {
  return { ...counts };
}

function bindLikeExistingRunner(chart, observe) {
  const original = chart.root.fn;
  const wrapped = function (...args) {
    observe();
    return original.apply(this, args);
  };
  Object.defineProperty(wrapped, 'name', { value: original.name });
  chart.root.fn = wrapped;
  chart.stageMap.set(chart.root.id, wrapped);
}

async function runCompiler(api, mode, { synthesizeWriter = false } = {}) {
  const {
    flowChart,
    FlowChartExecutor,
    RecordFrame,
    authorStageSource,
    bindStagePrelude,
    stageCompilerChart,
    buildStageBound,
    settledMount,
    checkedTerminalMount,
  } = api;
  const counts = {
    recorders: 0,
    accessors: 0,
    iterator: 0,
    starts: 0,
    read: 0,
    model: 0,
    validate: 0,
    input: 0,
    writer: 0,
    output: 0,
    alternate: 0,
    stored: 0,
  };
  const seen = [];
  let executor;
  const entered = new WeakMap();
  let declaration = 'first';
  const ordinary = mode.startsWith('ordinary');
  const born = (mode, ...seed) => {
    if (stageCompilerChart) return stageCompilerChart(mode, ...seed);
    const builder = flowChart(...seed);
    return mode === 'author' ? authorStageSource(builder) : bindStagePrelude(builder, mode);
  };
  const author = (kind, ...seed) => {
    if (mode === 'foreign-compiled-read' && kind === 'read') return born(() => counts.alternate++, ...seed);
    return ordinary || mode === 'unproved-' + kind ? flowChart(...seed) : born('author', ...seed);
  };
  const before = (scope) => entered.set(scope, declaration);
  const observe = (scope, stage) => {
    if (!ordinary) assert.equal(entered.get(scope), declaration);
    seen.push([stage, entered.get(scope) ?? null]);
  };
  const load = (scope) => {
    observe(scope, 'read');
    counts.read++;
    declaration = 'second';
  };
  const decide = (scope) => {
    observe(scope, 'choose-read');
    return 'skip-a';
  };
  const skip = (scope) => {
    observe(scope, 'skip');
  };
  const write = (scope) => {
    observe(scope, 'writer');
    counts.writer++;
    counts.stored += 2;
  };
  const route = async (scope) => {
    observe(scope, 'route');
    counts.validate++;
    if (mode === 'route-replaced-alias') {
      await Promise.resolve();
      executor.traverser.stageMap.set('final/memory/write', () => counts.alternate++);
    }
    return 'final';
  };
  const read = author('read', 'LoadRecent', load, 'load')
    .addDeciderFunction('PickDecider', decide, 'pick-decider')
    .addFunctionBranch('skip-a', 'Skip A', skip)
    .addFunctionBranch('skip-b', 'Skip B', skip)
    .end()
    .build();
  const writer = author('write', 'WriteMessages', write, 'write').build();
  const initialSources = [read.root.fn, writer.root.fn, read.stageMap.get('skip-a')];
  const settled = author(
    undefined,
    'Model',
    (scope) => {
      observe(scope, 'model');
      counts.model++;
      return { count: 1 };
    },
    'model',
  ).build();
  if (mode === 'old-read-binding') bindLikeExistingRunner(read, () => counts.alternate++);
  if (mode === 'old-write-binding') bindLikeExistingRunner(writer, () => counts.alternate++);

  const finalBuilder = author(
    undefined,
    'Prepare',
    (scope) => {
      observe(scope, 'prepare');
      if (mode === 'checked-refusal') scope.$break();
    },
    'prepare',
  );
  const rootFactory = ordinary ? flowChart : (...seed) => born(before, ...seed);
  const rootBuilder = rootFactory(
    'Prior',
    (scope) => {
      observe(scope, 'prior');
      counts.starts++;
      scope.count = 0;
    },
    'prior',
  );

  function changeMap(chart, change) {
    const map = chart.stageMap;
    if (change === 'getter')
      Object.defineProperty(chart, 'stageMap', {
        configurable: true,
        get() {
          counts.accessors++;
          return map;
        },
      });
    if (change === 'map') chart.stageMap = new Map(map);
    if (change === 'entry') map.set('load', () => counts.alternate++);
    if (change === 'order') {
      const first = map.get('load');
      map.delete('load');
      map.set('load', first);
    }
    if (change === 'iterator')
      Object.defineProperty(map, Symbol.iterator, {
        get() {
          counts.iterator++;
          throw new Error('borrowed iterator reached');
        },
      });
  }
  const attach = (builder, id, target, chart) =>
    builder.attachStructureRecorder({
      id: 'compiler-fixture-' + target,
      onSubflowMounted(event) {
        if (event.subflowId !== id) return;
        counts.recorders++;
        const change = mode.replace(/^ordinary-/, '');
        if (change.startsWith(target + '-')) changeMap(chart(), change.slice(target.length + 1));
      },
    });
  let final;
  let failedBuilder = rootBuilder;
  let compiled;
  let error;
  let rejectedAgain = false;
  let mergeKeys;
  let identities;
  let freshBuilderAccepted;
  function assemble(builder) {
    const passOptions = { outputMapper: (output) => output };
    const finalOptions = {
      inputMapper() {
        counts.input++;
        return {};
      },
      outputMapper(output) {
        counts.output++;
        return output?.answer ? { result: output.answer } : {};
      },
      propagateBreak: true,
    };
    return builder
      .addSubFlowChartNext('read', read, 'Read')
      .addSubFlowChartNext('pass', settled, 'Model', ordinary ? passOptions : settledMount(passOptions))
      .addDeciderFunction('Route', route, 'route')
      .addSubFlowChartBranch('final', final, 'Final', ordinary ? finalOptions : checkedTerminalMount(finalOptions))
      .end();
  }

  const writerCapability = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  if (!writerCapability && synthesizeWriter) {
    Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
      configurable: true,
      value() {
        return {
          commit: (stamp) => this.commit(stamp),
          take: () => ({ kind: 'landed', generation: Symbol('fixture writer') }),
          dispose() {},
        };
      },
    });
  }
  try {
    failedBuilder = finalBuilder;
    if (mode === 'writer-getter') attach(finalBuilder, 'memory', 'writer', () => writer);
    final = finalBuilder
      .addSubFlowChartNext('memory', writer, 'Memory')
      .addFunction(
        'Break',
        (scope) => {
          observe(scope, 'break');
          scope.$break();
          return { answer: 7 };
        },
        'break',
      )
      .build();
    failedBuilder = rootBuilder;
    attach(rootBuilder, 'read', 'read', () => read);
    if (mode === 'branch-getter') attach(rootBuilder, 'final', 'branch', () => final);
    const assembled = assemble(rootBuilder);
    if (mode === 'late-failure') assembled.addFunction('Wrong tail', () => counts.alternate++, 'tail');

    compiled = ordinary ? rootBuilder.build() : buildStageBound(rootBuilder);
    if (!ordinary) assert.equal(rootBuilder.build(), compiled);
    const finalRead = compiled.subflows.read.root;
    const finalWrite = compiled.subflows['final/memory'].root;
    const ownedRoute = compiled.root.next.next.next;
    identities = [
      compiled.stageMap.get('read/load') === finalRead.fn,
      compiled.stageMap.get('final/memory/write') === finalWrite.fn,
      compiled.stageMap.get('route') === ownedRoute.fn,
      compiled.stageMap.get('read/skip-a') === compiled.stageMap.get('read/skip-b'),
      ordinary || (finalRead.fn !== load && finalWrite.fn !== write && ownedRoute.fn !== route),
    ];
    if (mode === 'live-replaced-alias') compiled.stageMap.set('final/memory/write', () => counts.alternate++);
    executor = new FlowChartExecutor(compiled);
    await executor.run();
  } catch (failure) {
    error = failure.message;
    if (!compiled) {
      const beforeRetry = snapshotCounts(counts);
      assert.throws(() => failedBuilder.build(), /declaration unavailable/);
      assert.throws(() => buildStageBound(failedBuilder), /declaration unavailable/);
      assert.deepEqual(counts, beforeRetry);
      rejectedAgain = true;
      mergeKeys = [...failedBuilder._stageMap.keys()];
      if (mode === 'late-failure') {
        assert.throws(() => failedBuilder.attachStructureRecorder({ id: 'failed' }), /declaration unavailable/);
        const attemptedWrapper = failedBuilder._stageMap.get('read/load');
        assert.notEqual(attemptedWrapper, load);
        const fresh = buildStageBound(assemble(born(before, 'Retry', () => undefined, 'retry')));
        const readWrapper = fresh.stageMap.get('read/load');
        freshBuilderAccepted =
          readWrapper !== attemptedWrapper &&
          readWrapper !== load &&
          readWrapper === fresh.subflows.read.root.fn &&
          fresh.stageMap.get('read/skip-a') === fresh.stageMap.get('read/skip-b') &&
          fresh.stageMap.get('final/memory/write') === fresh.subflows['final/memory'].root.fn;
        assert.deepEqual(counts, beforeRetry);
      }
    }
  } finally {
    if (!writerCapability && synthesizeWriter) Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
  }
  const borrowedUnchanged =
    mode !== 'old-read-binding' && mode !== 'old-write-binding'
      ? initialSources[0] === read.root.fn && initialSources[1] === writer.root.fn
      : undefined;
  return {
    mode,
    counts,
    seen,
    error,
    rejectedAgain,
    mergeKeys,
    identities,
    borrowedUnchanged,
    freshBuilderAccepted,
    published: compiled !== undefined,
    result: executor?.getSnapshot().sharedState.result,
    passCount: executor?.getSnapshot().sharedState.count,
  };
}

function assertCompiler(row) {
  const { mode, counts, seen, published } = row;
  assert.equal(counts.accessors, +(mode === 'ordinary-read-getter'));
  assert.equal(counts.iterator, 0);
  assert.equal(counts.alternate, 0);
  const success = ['ordinary', 'ordinary-read-getter', 'checked', 'checked-refusal', 'read-iterator'].includes(mode);
  if (success) {
    assert.equal(row.error, undefined);
    assert.equal(counts.recorders, 1);
    assert.equal(row.rejectedAgain, false);
    assert.equal(published, true);
    assert.equal(row.borrowedUnchanged, true);
    assert.deepEqual(row.identities, [true, true, true, true, true]);
    assert.deepEqual(
      [counts.starts, counts.read, counts.model, counts.validate, counts.input, counts.output],
      [1, 1, 1, 1, 1, 1],
    );
    assert.equal(counts.writer, +(mode !== 'checked-refusal'));
    assert.equal(counts.stored, mode === 'checked-refusal' ? 0 : 2);
    assert.equal(row.result, mode === 'checked-refusal' ? undefined : 7);
    if (!mode.startsWith('ordinary')) {
      assert.deepEqual(
        seen.find(([stage]) => stage === 'read'),
        ['read', 'first'],
      );
      assert.deepEqual(
        seen.find(([stage]) => stage === 'route'),
        ['route', 'second'],
      );
      if (counts.writer)
        assert.deepEqual(
          seen.find(([stage]) => stage === 'writer'),
          ['writer', 'second'],
        );
    }
  } else if (mode === 'route-replaced-alias') {
    assert.match(row.error, /declaration unavailable/);
    assert.equal(published, true);
    assert.equal(row.passCount, 1);
    assert.deepEqual(
      [counts.read, counts.model, counts.validate, counts.input, counts.writer, counts.output],
      [1, 1, 1, 0, 0, 0],
    );
  } else {
    assert.match(row.error, /declaration unavailable/);
    assert.deepEqual(
      [counts.starts, counts.read, counts.model, counts.validate, counts.input, counts.writer, counts.output],
      [0, 0, 0, 0, 0, 0, 0],
    );
    assert.equal(published, mode === 'live-replaced-alias');
    assert.equal(row.rejectedAgain, mode !== 'live-replaced-alias');
    if (mode === 'late-failure') {
      assert.equal(row.freshBuilderAccepted, true);
      assert.equal(row.borrowedUnchanged, true);
    }
    if (mode.endsWith('-getter') || ['read-map', 'read-entry', 'read-order'].includes(mode)) {
      assert.equal(counts.recorders, mode === 'branch-getter' ? 2 : 1);
      const prefix = mode.startsWith('branch') ? 'final/' : mode.startsWith('writer') ? 'memory/' : 'read/';
      assert.equal(
        row.mergeKeys.some((key) => key.startsWith(prefix)),
        false,
      );
    }
  }
}

module.exports = { assertCompiler, runCompiler, modes };
