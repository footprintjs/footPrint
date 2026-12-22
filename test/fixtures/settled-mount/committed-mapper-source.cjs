const assert = require('node:assert/strict');

const gap = 'Native mount preparation value is unavailable or unsupported';
const modes = [
  'checked-committed',
  'checked-add',
  'checked-replace',
  'checked-older-nested',
  'checked-read-only-borrow',
  'checked-detached-snapshot',
  'checked-late-borrow',
  'checked-advanced-borrow',
  'checked-fresh-run',
  'ordinary-add',
  'ordinary-older-nested',
];

function withTestWriter(RecordFrame) {
  const previous = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
    configurable: true,
    value() {
      let result;
      return {
        commit: (stamp) => {
          this.commit(stamp);
          result = { kind: 'landed', generation: Symbol() };
        },
        take: () => result,
        dispose() {},
      };
    },
  });
  return () => {
    if (previous) Object.defineProperty(RecordFrame.prototype, 'observeCommit', previous);
    else delete RecordFrame.prototype.observeCommit;
  };
}

async function run(api, mode, synthesizeWriter = false) {
  const { flowChart, FlowChartExecutor, settledMount, RecordFrame, disableDevMode, enableDevMode, isDevMode } = api;
  const restoreWriter = synthesizeWriter ? withTestWriter(RecordFrame) : () => {};
  const dev = isDevMode();
  disableDevMode();
  const row = { mode, mapper: 0, successor: 0, caught: false };
  let executor;
  let previous;
  const liveStore = () => executor.traverser.executionRuntime.globalStore;
  const child = flowChart(
    'Child',
    (scope) => {
      scope.receipt = 'native-child';
    },
    'child',
  ).build();
  const options = {
    outputMapper(childScope, parent) {
      row.mapper++;
      row.child = childScope.receipt;
      try {
        row.missingAtEntry = !Object.hasOwn(parent, 'pending');
        if (mode.endsWith('-add') || mode.endsWith('-replace')) {
          const shared = executor.getSnapshot().sharedState;
          row.sameRoot = liveStore().getState() === shared;
          if (mode.endsWith('-add')) shared.pending = 'snapshot-only';
          else shared.base = 9;
        }
        if (mode.endsWith('-read-only-borrow')) {
          row.sameRoot = liveStore().getState() === executor.getSnapshot().sharedState;
        }
        if (mode.endsWith('-advanced-borrow')) {
          const shared = executor.getRuntime().globalStore.getState();
          shared.pending = 'advanced-only';
        }
        if (mode.endsWith('-detached-snapshot')) {
          enableDevMode();
          try {
            const copy = executor.getSnapshot().sharedState;
            row.detached = copy !== liveStore().getState();
            assert.ok(Object.isFrozen(copy.detail));
          } finally {
            disableDevMode();
          }
        }
        if (mode.endsWith('-late-borrow')) {
          let context = executor.traverser.executionRuntime.rootStageContext;
          while (context && context.stageId !== 'retrieve') context = context.next;
          assert.ok(context, 'locate the actual mount frame');
          context.observeStagedWrites(
            () => {
              if (!row.borrowedDuringStaging) {
                row.borrowedDuringStaging = true;
                executor.getSnapshot().sharedState.pending = 'late-only';
              }
            },
            () => {},
          );
        }
        row.ownAfter = Object.hasOwn(parent, 'pending');
        row.chosen = parent.pending ?? (mode.endsWith('-replace') ? parent.base : parent.detail.amount);
        return { mapped: row.chosen };
      } catch {
        row.caught = true;
        return { mapped: 'caught-fallback' };
      }
    },
  };
  const chart = flowChart(
    'Seed',
    (scope) => {
      scope.base = 1;
      scope.detail = { amount: 3 };
    },
    'seed',
  )
    .setLogger({ debug() {}, info() {}, warn() {}, error() {} })
    .addFunction(
      'Advance generation',
      (scope) => {
        if (mode.endsWith('-older-nested')) previous = executor.getSnapshot().sharedState;
        scope.other = 'normal-commit';
      },
      'advance',
    )
    .addFunction(
      'Keep the earlier snapshot across a commit',
      () => {
        if (!mode.endsWith('-older-nested')) return;
        row.copiedRoot = previous !== liveStore().getState();
        row.sharedNested = previous.detail === liveStore().getState().detail;
        previous.detail.amount = 9;
      },
      'earlier',
    )
    .addSubFlowChartNext(
      'retrieve',
      child,
      'Retrieve',
      mode.startsWith('checked') ? settledMount(options, 'settled-scope') : options,
    )
    .addFunction(
      'Next',
      (scope) => {
        row.successor++;
        return scope.mapped;
      },
      'next',
    )
    .build();

  executor = new FlowChartExecutor(chart);
  try {
    if (mode.endsWith('-fresh-run')) {
      const first = await executor.run();
      assert.equal(first, 3);
      const exposedEarlier = executor.getSnapshot().sharedState;
      assert.equal(exposedEarlier, liveStore().getState());
      row.mapper = 0;
      row.successor = 0;
      exposedEarlier.detail.amount = 9;
      row.oldStoreExposed = true;
    }
    try {
      row.answer = await executor.run();
    } catch (error) {
      row.failure = error.message;
    }
    const snapshot = executor.getSnapshot();
    row.committed = snapshot.commitLog.flatMap((commit) => commit.trace.map((entry) => entry.path));
    row.mountWrites = snapshot.commitLog
      .filter((commit) => commit.stageId === 'retrieve')
      .reduce((count, commit) => count + commit.trace.length, 0);
    row.rawPending = snapshot.sharedState.pending;
    return row;
  } finally {
    restoreWriter();
    if (dev) enableDevMode();
  }
}

function assertCommitted(row, edition = 'corrected') {
  const mode = row.mode;
  const ordinary = mode.startsWith('ordinary');
  const refuses =
    edition === 'corrected' &&
    !ordinary &&
    /-(?:add|replace|older-nested|read-only-borrow|late-borrow|advanced-borrow)$/.test(mode);
  const staleExposure = mode.endsWith('-older-nested');
  assert.equal(row.mapper, 1);
  assert.equal(row.child, 'native-child');
  // An earlier loan can make membership unavailable even on the first parent lookup.
  if (!refuses || !staleExposure) assert.equal(row.missingAtEntry, true);
  assert.equal(row.failure, refuses ? gap : undefined);
  assert.equal(row.successor, refuses ? 0 : 1);
  assert.equal(row.mountWrites, refuses ? 0 : 1);
  assert.equal(row.caught, refuses && !mode.endsWith('-late-borrow'));
  assert.ok(row.committed.includes('base'));
  assert.ok(row.committed.includes('detail.amount') || row.committed.includes('detail'));
  assert.ok(!row.committed.includes('pending'));
  if (mode.endsWith('-late-borrow')) assert.equal(row.borrowedDuringStaging, true);
  if (mode.endsWith('-detached-snapshot')) assert.equal(row.detached, true);
  if (mode.endsWith('-fresh-run')) assert.equal(row.oldStoreExposed, true);
  if (mode.endsWith('-add')) {
    assert.equal(row.sameRoot, true);
    assert.equal(row.rawPending, 'snapshot-only');
  }
  if (staleExposure) {
    assert.equal(row.copiedRoot, true);
    assert.equal(row.sharedNested, true);
  }
  if (!refuses) {
    const answer = mode.endsWith('-add')
      ? 'snapshot-only'
      : mode.endsWith('-advanced-borrow')
      ? 'advanced-only'
      : mode.endsWith('-replace') || staleExposure
      ? 9
      : 3;
    assert.equal(row.answer, answer);
  }
}

module.exports = { modes, run, assertCommitted };
