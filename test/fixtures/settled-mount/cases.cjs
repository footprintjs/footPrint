const assert = require('node:assert/strict');

const fault = new Error('synthetic settled mount failure');

function patch(owner, name, wrapper) {
  const original = Object.getOwnPropertyDescriptor(owner, name);
  Object.defineProperty(owner, name, { configurable: true, value: wrapper(original?.value) });
  return () => {
    if (original) Object.defineProperty(owner, name, original);
    else Reflect.deleteProperty(owner, name);
  };
}

async function exercise(api, mode, synthesizeWriter = false) {
  const { flowChart, FlowChartExecutor, settledMount, StageContext, RecordFrame, SharedMemory } = api;
  const counts = { inputs: 0, child: 0, mapper: 0, staged: 0, installs: 0, parent: 0, final: 0 };
  const occurrences = [];
  const saved = new Set();
  const controller = new AbortController();
  const restore = [];
  let selected;
  let currentFrame;
  let error;
  let draft;
  const installedWriter = typeof RecordFrame.prototype.observeCommit === 'function';

  const child = flowChart(
    'Child',
    (scope) => {
      counts.child++;
      if (mode === 'edge-child') selected.next = { ...selected.next };
      if (mode === 'address-child') currentFrame.record.useAddress(['runs', 'displaced']);
      if (mode === 'writer-child') Object.defineProperty(currentFrame.record, 'observeCommit', { value: undefined });
      if (mode === 'break' || mode === 'propagated-break') scope.$break('controlled stop');
      return { slots: mode === 'repeat' && counts.child > 1 ? [] : ['next'] };
    },
    'child',
  ).build();
  const options = {
    inputMapper() {
      counts.inputs++;
      return {};
    },
    outputMapper(output, parent) {
      counts.mapper++;
      if (mode === 'invalid') throw fault;
      if (mode === 'unsupported')
        return {
          slots: output.slots,
          get count() {
            throw Error('unexpected getter');
          },
        };
      if (mode === 'cancel-mapper') controller.abort(fault);
      return { slots: output.slots, count: parent.count + 1 };
    },
    arrayMerge: 'replace',
    propagateBreak: mode === 'propagated-break',
  };
  const builder = flowChart(
    'Prior',
    (scope) => {
      scope.slots = ['prior'];
      scope.count = 1;
    },
    'prior',
  ).addSubFlowChartNext('selected', child, 'Selected', mode === 'ordinary' ? options : settledMount(options));
  if (mode === 'repeat') {
    builder
      .addDeciderFunction(
        'After sibling',
        (scope) => {
          counts.parent++;
          return scope.count === 2 ? 'again' : 'done';
        },
        'successor',
      )
      .addFunctionBranch('again', 'Again', () => {}, 'again')
      .loopTo('selected')
      .addFunctionBranch(
        'done',
        'Finish',
        () => {
          counts.final++;
        },
        'done',
      )
      .end();
  } else {
    builder.addFunction(
      'After selected',
      () => {
        counts.parent++;
      },
      'successor',
    );
    if (mode === 'sibling') {
      builder.addSubFlowChartNext('ordinary-sibling', child, 'Ordinary sibling', options).addFunction(
        'After sibling',
        () => {
          counts.final++;
        },
        'after-sibling',
      );
    }
  }
  draft = builder.build();
  selected = draft.root.next;
  if (mode === 'edge-before') selected.next = { ...selected.next };
  if (mode === 'executable-before') {
    const next = selected.next;
    const replacement = () => {
      throw Error('wrong executable');
    };
    if (typeof next.fn === 'function') next.fn = replacement;
    else draft.stageMap.set(next.id, replacement);
  }
  const executor = new FlowChartExecutor(draft);
  restore.push(
    patch(
      StageContext.prototype,
      'createNext',
      (original) =>
        function (...args) {
          const context = original.apply(this, args);
          if (context.stageId === 'selected') {
            currentFrame = context;
            if (mode === 'no-writer') Object.defineProperty(context.record, 'observeCommit', { value: undefined });
          }
          return context;
        },
    ),
  );
  restore.push(
    patch(
      StageContext.prototype,
      'setGlobal',
      (original) =>
        function (key, value) {
          if (this === currentFrame && (key === 'slots' || key === 'count')) counts.staged++;
          return original.call(this, key, value);
        },
    ),
  );
  restore.push(
    patch(
      StageContext.prototype,
      'addFlowDebugMessage',
      (original) =>
        function (...args) {
          if (mode === 'escape-after' && args[1] === 'Exiting Selected subflow') throw fault;
          return original.apply(this, args);
        },
    ),
  );
  if (installedWriter || synthesizeWriter) {
    restore.push(
      patch(
        RecordFrame.prototype,
        'observeCommit',
        (original) =>
          function () {
            const record = this;
            const seen = original?.call(this);
            let mocked;
            if (this === currentFrame.record) occurrences.push(currentFrame.runtimeStageId);
            return {
              commit(stamp) {
                if (mode === 'before-install') throw fault;
                if (seen) {
                  seen.commit(stamp);
                } else {
                  record.commit(stamp);
                  mocked = Symbol('synthetic writer witness');
                  counts.installs++;
                }
                if (mode === 'edge-after') selected.next = { ...selected.next };
                if (mode === 'cancel-after') controller.abort(fault);
                if (mode === 'contained-after') throw fault;
              },
              take: () => (seen ? seen.take() : mocked && { kind: 'landed', generation: mocked }),
              dispose: () => seen?.dispose(),
            };
          },
      ),
    );
  }
  if (installedWriter)
    restore.push(
      patch(
        SharedMemory.prototype,
        'replaceGeneration',
        (original) =>
          function (next, prior, observation) {
            const result = original.call(this, next, prior, observation);
            if (observation !== undefined && this === currentFrame?.getSharedMemory() && next.count !== prior.count) {
              counts.installs++;
              saved.add(next.count);
            }
            return result;
          },
      ),
    );
  try {
    await executor.run({ signal: controller.signal });
  } catch (failure) {
    error = failure;
  } finally {
    restore.reverse().forEach((undo) => undo());
  }
  const state = executor.getSnapshot().sharedState;
  return {
    mode,
    counts,
    slots: state.slots,
    count: state.count,
    occurrences,
    error,
    installs: [...saved],
    sameError: error === fault,
  };
}

const blocked = ['edge-before', 'executable-before', 'no-writer'];
const preStage = [
  'edge-child',
  'writer-child',
  'address-child',
  'cancel-mapper',
  'invalid',
  'unsupported',
  'break',
  'propagated-break',
];
const heldAfter = ['edge-after', 'cancel-after', 'escape-after'];
const modes = [
  'repeat',
  'sibling',
  'ordinary',
  ...blocked,
  ...preStage,
  'before-install',
  'contained-after',
  ...heldAfter,
];

function assertCase(row) {
  const { mode, counts, count, slots, occurrences } = row;
  if (mode === 'repeat') {
    assert.equal(row.error, undefined);
    assert.deepEqual(counts, { inputs: 2, child: 2, mapper: 2, staged: 4, installs: 2, parent: 2, final: 1 });
    assert.equal(new Set(occurrences).size, 2);
    assert.equal(count, 3);
    assert.deepEqual(slots, []);
    return;
  }
  if (mode === 'sibling') {
    assert.equal(row.error, undefined);
    assert.deepEqual(counts, { inputs: 2, child: 2, mapper: 2, staged: 2, installs: 1, parent: 1, final: 1 });
    assert.equal(count, 3);
    return;
  }
  if (mode === 'ordinary') {
    assert.equal(row.error, undefined);
    assert.equal(counts.installs, 0);
    assert.equal(counts.parent, 1);
    assert.equal(count, 2);
    return;
  }
  if (mode === 'contained-after') {
    // The merge landed, and then its writer threw: the mount is a failed step, and the next one does not run.
    assert.equal(row.sameError, true);
    assert.deepEqual(counts, { inputs: 1, child: 1, mapper: 1, staged: 2, installs: 1, parent: 0, final: 0 });
    assert.equal(count, 2);
    return;
  }
  assert.equal(counts.parent, 0);
  assert.equal(counts.final, 0);
  if (heldAfter.includes(mode)) {
    assert.equal(count, 2);
    assert.equal(counts.installs, 1);
    assert.ok(row.error);
    if (mode !== 'edge-after') assert.equal(row.sameError, true);
  } else {
    assert.equal(count, 1);
    assert.deepEqual(slots, ['prior']);
    assert.equal(counts.installs, 0);
    if (mode !== 'propagated-break') assert.ok(row.error);
    if (blocked.includes(mode)) {
      assert.equal(counts.inputs, 0);
      assert.equal(counts.child, 0);
    }
    if (blocked.includes(mode) || preStage.includes(mode)) assert.equal(counts.staged, 0);
    if (mode === 'before-install') assert.equal(counts.staged, 2);
    if (mode === 'cancel-mapper') assert.equal(row.sameError, true);
  }
}

module.exports = { exercise, assertCase, modes };
