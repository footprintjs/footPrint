const assert = require('node:assert/strict');

const modes = [
  'ordinary',
  'ordinary-admitted-callable',
  'ordinary-admitted-definition',
  'checked',
  'decision-callable',
  'observer-callable',
  'observer-definition',
  'observer-placement',
  'observer-mapper',
  'observer-definition-getter',
  'observer-cancel',
  'admitted-callable',
  'admitted-definition',
  'ordinary-nested-dispatch',
  'checked-nested-dispatch',
  'validation-refused',
  'later-failure',
  'default-refused',
  'native-definition',
  'native-cancel',
  'native-foreign-context',
  'native-replay',
  'returned-mount-refused',
];

async function runTerminal(api, mode, { synthesizeWriter = false } = {}) {
  const {
    flowChart,
    FlowChartExecutor,
    FlowchartTraverser,
    createRunLifecycle,
    settledMount,
    checkedTerminalMount,
    RecordFrame,
  } = api;
  const ordinary = mode.startsWith('ordinary');
  const nestedDispatch = mode.endsWith('-nested-dispatch');
  const dispatch = { awaited: 0, fallbackReads: 0 };
  let memoryTraversal;
  const counts = { pass: 0, setup: 0, input: 0, prepare: 0, memory: 0, alternate: 0, output: 0, getters: 0, close: 0 };
  const events = [];
  const later = new Error('memory failed after delivery');
  const cancel = new AbortController();
  const cancellation = new Error('cancelled between decision and entry');
  const accepted = { answer: 'approved', code: 7 };
  const alternate = () => {
    counts.alternate++;
  };
  const write = () => {
    counts.memory++;
    if (mode === 'later-failure') throw later;
  };
  let writerBuilder;
  if (nestedDispatch) {
    writerBuilder = flowChart(
      'Before store',
      async () => {
        await Promise.resolve();
        assert.ok(memoryTraversal, 'fixture reached the actual executing memory traverser');
        dispatch.awaited++;
        const table = memoryTraversal.stageMap;
        const target = 'final/memory/store';
        table.set(target, alternate);
        const { get } = table;
        table.get = function (key) {
          if (key === target) dispatch.fallbackReads++;
          return get.call(this, key);
        };
      },
      'before-store',
    ).addFunction('Memory write', write, 'store');
  } else {
    writerBuilder = flowChart('Memory write', write, 'store');
  }
  const writer = writerBuilder.build();
  // The compiled writer uses an ID lookup before it is admitted.
  delete (nestedDispatch ? writer.root.next : writer.root).fn;
  const alternateWriter = flowChart('Alternate', alternate, 'alternate').build();
  let executor;
  let finalTraversal;
  let replayRefused = false;
  const mutate = (part, runtime = executor.traverser) => {
    const definition = 'final/memory';
    if (part === 'callable') runtime.stageMap.set(definition + '/store', alternate);
    else if (part === 'definition') runtime.subflows.set(definition, { root: alternateWriter.root });
    else if (part === 'definition-getter')
      // The table holds data only, so the getter is on the entry: refused by identity, before its root is read.
      runtime.subflows.set(
        definition,
        Object.defineProperty({}, 'root', {
          configurable: true,
          get() {
            counts.getters++;
            throw new Error('live definition getter');
          },
        }),
      );
    else if (part === 'placement') route.children[1] = { ...route.children[1] };
    else if (part === 'mapper')
      Object.defineProperty(route.children[1], 'subflowMountOptions', {
        configurable: true,
        get() {
          counts.getters++;
          throw new Error('live mapper getter');
        },
      });
    else if (part === 'cancel') cancel.abort(cancellation);
  };

  const final = flowChart(
    'PrepareFinal',
    async (scope) => {
      counts.prepare++;
      await Promise.resolve();
      const late = /^(?:ordinary-)?admitted-(.+)$/.exec(mode);
      if (late) {
        assert.ok(finalTraversal, 'fixture reached the actual parent of the memory mount');
        mutate(late[1], finalTraversal);
      }
      const args = scope.$getArgs();
      assert.equal(args.candidate, 'approved');
      assert.equal(Object.hasOwn(args, 'carrier'), false);
      if (mode === 'validation-refused') {
        scope.$break();
        return;
      }
      if (mode === 'returned-mount-refused')
        return { id: 'foreign', name: 'Foreign', fn: alternate, next: writer.root };
      scope.$emit('answer', accepted);
      scope.$emit('turn_end', { completed: true });
    },
    'prepare',
  )
    .addSubFlowChartNext('memory', writer, 'Memory')
    .addFunction(
      'BreakFinal',
      (scope) => {
        scope.$break();
        return accepted;
      },
      'break-final',
    )
    .build();
  createRunLifecycle(final, {
    runnerId: 'checked-final-fixture',
    componentSetup(component) {
      counts.setup++;
      component.onFinalize(() => {
        counts.close++;
      });
      return {};
    },
  }).slot('component');
  const pass = flowChart(
    'Reconciliation',
    () => {
      counts.pass++;
      return { count: 1, carrier: 'private', slots: ['admitted'] };
    },
    'install',
  ).build();
  const passOptions = { outputMapper: (pair) => pair, arrayMerge: api.ArrayMergeMode.Replace };
  const finalOptions = {
    inputMapper(parent) {
      counts.input++;
      return { candidate: parent.candidate };
    },
    outputMapper(output) {
      counts.output++;
      return output?.answer === accepted.answer && output.code === accepted.code ? { result: output } : {};
    },
    propagateBreak: true,
  };

  const chart = flowChart(
    'Prior',
    (scope) => {
      scope.count = 0;
      scope.candidate = 'approved';
      scope.slots = ['prior'];
    },
    'prior',
  )
    .addSubFlowChartNext('pass', pass, 'Pass', ordinary ? passOptions : settledMount(passOptions))
    .addDeciderFunction(
      'Route',
      async () => {
        await Promise.resolve();
        if (mode === 'decision-callable') mutate('callable');
        return mode === 'default-refused' ? 'missing' : 'final';
      },
      'route',
    )
    .addFunctionBranch('other', 'Other', alternate)
    .addSubFlowChartBranch('final', final, 'Final', ordinary ? finalOptions : checkedTerminalMount(finalOptions))
    .setDefault('final')
    .end()
    .build();
  const route = chart.root.next.next;

  const capability = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  if (!capability && synthesizeWriter) {
    Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
      configurable: true,
      value() {
        return {
          commit: (stamp) => this.commit(stamp),
          take: () => ({ kind: 'landed', generation: Symbol('synthetic writer') }),
          dispose() {},
        };
      },
    });
  }
  const executeTraversal = FlowchartTraverser.prototype.execute;
  FlowchartTraverser.prototype.execute = function (...args) {
    if (this.root.id === 'final/prepare') finalTraversal = this;
    if (this.root.id === 'final/memory/before-store') memoryTraversal = this;
    return executeTraversal.apply(this, args);
  };
  let error;
  try {
    executor = new FlowChartExecutor(chart, { logger: { info() {}, warn() {}, error() {}, debug() {} } });
    executor.attachCombinedRecorder({
      id: 'final-fixture',
      onDecision() {
        if (mode.startsWith('observer-')) mutate(mode.slice('observer-'.length));
        if (!mode.startsWith('native-')) return;
        const subflows = executor.traverser.subflowExecutor;
        const execute = subflows.executeSubflow;
        subflows.executeSubflow = async function (...args) {
          if (args[0].subflowId !== 'final') return execute.apply(this, args);
          if (mode === 'native-definition') mutate('definition');
          if (mode === 'native-cancel') mutate('cancel');
          if (mode === 'native-foreign-context') args[1] = args[1].parent;
          const result = await execute.apply(this, args);
          if (mode === 'native-replay') {
            await assert.rejects(async () => execute.apply(this, args), /declaration unavailable/);
            replayRefused = true;
          }
          return result;
        };
      },
      onSubflowEntry(event) {
        if (event.subflowId === 'final') events.push('entry');
      },
      onSubflowExit(event) {
        if (event.subflowId === 'final') events.push('exit');
      },
    });
    executor.attachEmitRecorder({ id: 'final-emits', onEmit: ({ name }) => events.push(name) });
    await executor.run({ signal: cancel.signal });
  } catch (failure) {
    error = failure;
  } finally {
    FlowchartTraverser.prototype.execute = executeTraversal;
    if (!capability && synthesizeWriter) Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
  }
  const snapshot = executor.getSnapshot();
  return {
    mode,
    counts,
    events,
    ...(nestedDispatch && { dispatch }),
    count: snapshot.sharedState.count,
    slots: snapshot.sharedState.slots,
    result: snapshot.sharedState.result,
    commits: snapshot.commitLog
      .filter((row) => row.stageId === 'final')
      .map((row) => [row.stageId, row.runtimeStageId]),
    error: error?.message,
    replayRefused,
    originalFailure: error === later,
    originalCancellation: error === cancellation,
  };
}

function assertTerminal(row, { prior = false } = {}) {
  const { mode, counts, events, error, originalFailure, originalCancellation } = row;
  assert.equal(row.count, 1);
  assert.deepEqual(row.slots, ['admitted']);
  assert.equal(counts.pass, 1);
  assert.equal(counts.getters, 0);
  const redirected =
    mode.startsWith('ordinary-admitted') ||
    mode === 'ordinary-nested-dispatch' ||
    (prior && mode === 'checked-nested-dispatch');
  assert.equal(counts.alternate, +redirected);
  if (mode.endsWith('-nested-dispatch')) {
    assert.equal(row.dispatch.awaited, 1);
    if (redirected) assert.ok(row.dispatch.fallbackReads > 0);
    else assert.equal(row.dispatch.fallbackReads, 0);
  }
  assert.equal(row.replayRefused, mode === 'native-replay');
  if (
    mode.startsWith('observer-') ||
    ['decision-callable', 'default-refused', 'native-definition', 'native-cancel', 'native-foreign-context'].includes(
      mode,
    )
  ) {
    if (mode.endsWith('-cancel')) assert.equal(originalCancellation, true);
    else assert.match(error, /declaration unavailable/);
    assert.deepEqual(
      [counts.setup, counts.input, counts.prepare, counts.memory, counts.output, counts.close],
      [0, 0, 0, 0, 0, 0],
    );
    assert.deepEqual(events, []);
    assert.equal(row.result, undefined);
    return;
  }
  assert.deepEqual([counts.setup, counts.input, counts.prepare, counts.close], [1, 1, 1, 1]);
  if (mode === 'later-failure') {
    assert.equal(originalFailure, true);
    assert.equal(counts.output, 0);
    assert.equal(counts.memory, 1);
    assert.deepEqual(
      events.filter((event) => event === 'answer' || event === 'turn_end'),
      ['answer', 'turn_end'],
    );
  } else if (mode === 'validation-refused' || mode === 'returned-mount-refused') {
    assert.equal(counts.memory, 0);
    assert.equal(row.result, undefined);
    assert.deepEqual(
      events.filter((event) => event === 'answer' || event === 'turn_end'),
      [],
    );
    if (mode === 'returned-mount-refused') assert.match(error, /declaration unavailable/);
  } else {
    assert.equal(error, undefined);
    assert.equal(counts.output, 1);
    assert.equal(counts.memory, +!redirected);
    assert.deepEqual(events, ['entry', 'answer', 'turn_end', 'exit']);
    assert.deepEqual(row.result, { answer: 'approved', code: 7 });
  }
}

module.exports = { assertTerminal, runTerminal, modes };
