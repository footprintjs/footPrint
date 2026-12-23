const assert = require('node:assert/strict');

const modes = [
  'scope-void',
  'scope-null',
  'scope-no-retrieval',
  'scope-with-prior',
  'scope-parent-own-undefined',
  'scope-wide-root',
  'ordinary-void',
  'ordinary-null',
  'ordinary-no-retrieval',
  'ordinary-with-prior',
  'ordinary-parent-own-undefined',
  'scope-explicit-missing',
  'scope-explicit-extra',
  'scope-explicit-undefined',
  'scope-explicit-zero',
  'scope-explicit-false',
  'scope-explicit-empty',
  'ordinary-explicit-missing',
  'ordinary-explicit-extra',
  'ordinary-explicit-undefined',
  'ordinary-explicit-zero',
  'ordinary-explicit-false',
  'ordinary-explicit-empty',
  'scope-withheld',
  'scope-withheld-absent',
  'scope-edited-presence',
  'scope-parent-edit-assign',
  'scope-parent-edit-descriptor',
  'scope-parent-edit-setter',
  'scope-parent-edit-prototype',
  'scope-parent-edit-extensions',
  'scope-parent-accessor-keys',
  'ordinary-parent-accessor-keys',
  'ordinary-parent-edit-assign',
  'ordinary-parent-edit-descriptor',
  'ordinary-parent-edit-setter',
  'ordinary-parent-edit-prototype',
  'ordinary-parent-edit-delete',
  'scope-unavailable-parent',
  'scope-parent-accessor',
  'scope-returned-proxy',
  'scope-cycle',
  'scope-depth',
  'scope-wide',
  'scope-handoff',
];

async function trial(api, mode, synthesizeWriter = false) {
  const { flowChart, FlowChartExecutor, settledMount, RecordFrame } = api;
  const scoped = mode.startsWith('scope');
  let installed = 0;
  const priorObserver = Object.getOwnPropertyDescriptor(RecordFrame.prototype, 'observeCommit');
  if (synthesizeWriter) {
    Object.defineProperty(RecordFrame.prototype, 'observeCommit', {
      configurable: true,
      value() {
        let landing;
        return {
          commit: (stamp) => {
            this.commit(stamp);
            landing = { kind: 'landed', generation: Symbol() };
            installed++;
          },
          take: () => landing,
          dispose() {},
        };
      },
    });
  }
  const result = { mode, child: 0, mapper: 0, successor: 0, accessors: 0, proxyTraps: 0 };
  const explicit = mode.includes('explicit');
  const noRetrieval = mode.endsWith('no-retrieval');
  const prior = /with-prior|no-retrieval|edited-presence|parent-own-undefined|parent-edit/.test(mode);
  let executor;
  let parentStore;
  let savedView;
  const child = flowChart(
    'Prepare',
    (scope) => {
      if (
        !mode.endsWith('explicit-extra') &&
        !mode.endsWith('explicit-undefined') &&
        !mode.endsWith('withheld-absent') &&
        !noRetrieval
      )
        scope.retrievalRequest = { id: 'next' };
      scope.response = 1;
    },
    'prepare',
  )
    .addFunction(
      'Complete',
      (scope) => {
        result.child++;
        scope.response = undefined;
        if (mode.endsWith('explicit-missing')) return {};
        if (mode.endsWith('explicit-extra')) return { retrievalRequest: { id: 'explicit' } };
        if (mode.endsWith('explicit-undefined')) return { retrievalRequest: undefined };
        if (mode.endsWith('explicit-zero')) return 0;
        if (mode.endsWith('explicit-false')) return false;
        if (mode.endsWith('explicit-empty')) return '';
        if (mode.endsWith('null')) return null;
        if (scoped && noRetrieval) {
          Object.defineProperty(parentStore.getState(), 'findingsLedger', {
            enumerable: true,
            configurable: true,
            get() {
              result.accessors++;
              return ['prior'];
            },
          });
        }
        if (mode.endsWith('unavailable-parent')) {
          parentStore.setValue([], [], 'generation', 2);
        }
        return undefined;
      },
      'complete',
    )
    .build();
  const options = {
    arrayMerge: 'replace',
    outputMapper(value, parent) {
      result.mapper++;
      savedView = value;
      if (mode.endsWith('unavailable-parent')) {
        const initial = parent.generation;
        result.observedGeneration = initial;
        assert.equal(initial, 2, 'the live root is taken after the child settles');
        parentStore.setValue([], [], 'generation', 3);
        try {
          void parent.generation;
        } catch {
          result.caught = true;
        }
        return { escaped: true };
      }
      if (mode.endsWith('parent-accessor-keys')) {
        const root = parentStore.getState();
        Object.defineProperty(root, 'danger', {
          enumerable: true,
          configurable: true,
          get() {
            result.accessors++;
            return 1;
          },
        });
        try {
          return { result: Reflect.ownKeys(parent).includes('danger') ? 'enumerated' : 'absent' };
        } catch {
          result.caught = true;
          return { escaped: true };
        } finally {
          delete root.danger;
        }
      }
      if (mode.endsWith('parent-accessor')) {
        Object.defineProperty(parentStore.getState(), 'danger', {
          get() {
            result.accessors++;
            throw new Error('must stay unread');
          },
        });
        try {
          void parent.danger;
        } catch {
          result.caught = true;
        }
        return { escaped: true };
      }
      if (mode.endsWith('edited-presence') || mode.endsWith('parent-edit-delete')) {
        try {
          delete parent.findingsLedger;
          if (!scoped) return { result: Object.hasOwn(parent, 'findingsLedger') ? 'owned' : 'absent' };
        } catch {
          result.caught = true;
        }
        return { escaped: true };
      }
      if (mode.includes('parent-edit')) {
        try {
          if (mode.endsWith('-assign')) parent.findingsLedger = ['local'];
          if (mode.endsWith('-descriptor')) {
            Object.defineProperty(parent, 'findingsLedger', {
              get() {
                result.accessors++;
                return ['local'];
              },
            });
          }
          if (mode.endsWith('-setter')) Object.getOwnPropertyDescriptor(parent, 'findingsLedger').set(['local']);
          if (mode.endsWith('-prototype')) {
            Object.setPrototypeOf(parent, { evidence: 'local' });
            return { result: parent.evidence };
          }
          if (mode.endsWith('-extensions')) Reflect.preventExtensions(parent);
          assert.equal(Object.hasOwn(parent, 'findingsLedger'), true);
          return { result: parent.findingsLedger[0], ...(scoped && { escaped: true }) };
        } catch {
          result.caught = true;
        }
        return { escaped: true };
      }
      if (mode.endsWith('returned-proxy')) {
        return new Proxy(
          {},
          {
            getPrototypeOf() {
              result.proxyTraps++;
              throw new Error('ignored');
            },
          },
        );
      }
      if (mode.endsWith('cycle')) {
        const cyclic = [];
        cyclic.push(cyclic);
        return { cyclic, alias: cyclic };
      }
      if (mode.endsWith('depth')) {
        let deep = {};
        for (let index = 0; index < 65; index++) deep = { deep };
        return { deep };
      }
      if (mode.endsWith('wide')) return { oversized: new Array(4096).fill(0) };
      if (mode.endsWith('handoff')) return { entireChild: value };

      if (typeof value !== 'object') {
        result.explicit = value;
        return { result: 'explicit-scalar' };
      }
      result.childOwnResponse = Object.hasOwn(value, 'response');
      result.childResponseUndefined = value.response === undefined;
      result.childOwnRequest = Object.hasOwn(value, 'retrievalRequest');
      const request = value.retrievalRequest;
      if (request === undefined) {
        if (scoped)
          Object.defineProperty(parentStore.getState(), 'findingsLedger', {
            value: ['prior'],
            enumerable: true,
            configurable: true,
            writable: true,
          });
        return { result: 'no-retrieval' };
      }
      const originalKeys = Object.keys;
      const root = mode.endsWith('wide-root') ? parentStore.getState() : undefined;
      if (root) {
        result.enumerations = 0;
        Object.keys = (value) => {
          if (value === root) result.enumerations++;
          return originalKeys(value);
        };
      }
      let ledger;
      try {
        result.parentHasLedger = Object.hasOwn(parent, 'findingsLedger');
        ledger = parent.findingsLedger;
      } finally {
        if (root) Object.keys = originalKeys;
      }
      return { result: request.id, findingsLedger: [...(ledger ?? []), request.id] };
    },
  };
  const mount = scoped ? settledMount(options, 'settled-scope') : options;
  const builder = flowChart(
    'Start',
    (scope) => {
      parentStore = executor.traverser.executionRuntime.globalStore;
      if (prior) scope.findingsLedger = ['prior'];
      scope.generation = 1;
      if (mode.endsWith('wide-root')) {
        for (let index = 0; index < 500; index++) scope['noise' + index] = index;
      }
    },
    'start',
  ).setLogger({ debug() {}, info() {}, warn() {}, error() {} });
  if (mode.endsWith('parent-own-undefined'))
    builder.addFunction(
      'Clear ledger',
      (scope) => {
        scope.findingsLedger = undefined;
      },
      'clear',
    );
  const parent = builder
    .addSubFlowChartNext('retrieve', child, 'Retrieve', mount)
    .addFunction(
      'Do next',
      (scope) => {
        result.successor++;
        return scope.result ?? 'continued';
      },
      'next',
    )
    .build();
  let thrown;
  try {
    executor = new FlowChartExecutor(parent, { captureOutputHandoff: mode.endsWith('handoff') });
    if (mode.includes('withheld')) executor.setRedactionPolicy({ keys: ['retrievalRequest'] });
    result.answer = await executor.run();
  } catch (error) {
    thrown = String(error?.message ?? error);
  } finally {
    if (synthesizeWriter) {
      if (priorObserver) Object.defineProperty(RecordFrame.prototype, 'observeCommit', priorObserver);
      else Reflect.deleteProperty(RecordFrame.prototype, 'observeCommit');
    }
  }
  const snapshot = executor?.getSnapshot();
  const state = snapshot?.sharedState ?? {};
  Object.assign(result, {
    failure: thrown,
    installed: synthesizeWriter ? installed : undefined,
    ledger: state.findingsLedger,
    escaped: state.escaped === true,
    handoff: state.entireChild?.retrievalRequest?.id,
    handoffReads: snapshot?.subflowResults.retrieve?.outputHandoff?.writes.flatMap((write) => write.reads),
    mountWrites: snapshot?.commitLog
      .filter((row) => row.stageId === 'retrieve')
      .map((row) => row.trace?.length ?? 0)
      .reduce((a, b) => a + b, 0),
    aliasCycle: mode.endsWith('cycle')
      ? state.cyclic?.[0] === state.cyclic && state.alias?.[0] === state.alias
      : undefined,
  });
  if (scoped && savedView && !explicit) {
    try {
      void savedView.retrievalRequest;
      result.closed = false;
    } catch {
      result.closed = true;
    }
  }
  return result;
}

function assertTrial(row, writer) {
  const { mode, child, mapper, successor } = row;
  assert.equal(child, 1);
  assert.equal(row.accessors, mode === 'ordinary-parent-edit-descriptor' ? 1 : 0);
  assert.equal(row.proxyTraps, 0);
  assert.equal(row.escaped, false);
  const checked = mode.startsWith('scope-');
  const explicit = mode.includes('explicit');
  const failed =
    checked &&
    (explicit ||
      /withheld|edited-presence|unavailable-parent|parent-accessor|parent-edit|returned-proxy|depth|wide$/.test(mode));
  assert.equal(mapper, checked && explicit ? 0 : 1);
  assert.equal(successor, failed ? 0 : 1);
  const refusal = explicit
    ? 'Native mount settlement declaration unavailable'
    : 'Native mount preparation value is unavailable or unsupported';
  assert.equal(row.failure, failed ? refusal : undefined);
  if (writer) assert.equal(row.installed, checked && !failed ? 1 : 0);
  if (failed) assert.equal(row.mountWrites, 0);
  if (mode.endsWith('-void') || mode.endsWith('-null')) {
    assert.equal(row.answer, 'next');
    assert.equal(row.childOwnResponse, true);
    assert.equal(row.childResponseUndefined, true);
    assert.equal(row.parentHasLedger, false);
    assert.deepEqual(row.ledger, ['next']);
    assert.equal(row.mountWrites, 2);
  }
  if (mode === 'ordinary-parent-accessor-keys') assert.equal(row.answer, 'enumerated');
  if (mode.endsWith('with-prior')) {
    assert.equal(row.parentHasLedger, true);
    assert.deepEqual(row.ledger, ['prior', 'next']);
  }
  if (mode.endsWith('no-retrieval')) {
    assert.equal(row.parentHasLedger, undefined);
    assert.deepEqual(row.ledger, ['prior']);
    assert.equal(row.mountWrites, 1);
  }
  if (mode === 'ordinary-explicit-missing') assert.equal(row.childOwnRequest, false);
  if (mode === 'ordinary-explicit-extra') assert.equal(row.answer, 'explicit');
  if (mode === 'ordinary-explicit-undefined') assert.equal(row.childOwnRequest, true);
  if (mode === 'ordinary-explicit-zero') assert.equal(row.explicit, 0);
  if (mode === 'ordinary-explicit-false') assert.equal(row.explicit, false);
  if (mode === 'ordinary-explicit-empty') assert.equal(row.explicit, '');
  if (/^scope-.*(?:parent-accessor|unavailable-parent|edited-presence|parent-edit)/.test(mode)) {
    assert.equal(row.caught, true);
  }
  if (mode.includes('parent-edit') || mode.endsWith('edited-presence')) {
    assert.deepEqual(row.ledger, ['prior']);
    if (!checked) assert.equal(row.answer, mode.endsWith('-delete') ? 'absent' : 'local');
  }
  if (mode === 'scope-unavailable-parent') assert.equal(row.observedGeneration, 2);
  if (mode.endsWith('parent-own-undefined')) {
    assert.equal(row.parentHasLedger, true);
    assert.deepEqual(row.ledger, ['next']);
  }
  if (mode === 'scope-wide-root') {
    assert.equal(row.answer, 'next');
    assert.equal(row.enumerations, 0);
  }
  if (mode === 'scope-handoff') {
    assert.equal(row.handoff, 'next');
    assert.ok(row.handoffReads.includes('retrievalRequest'));
  }
  if (mode === 'scope-cycle') assert.equal(row.aliasCycle, true);
  if (checked && mapper === 1) assert.equal(row.closed, true);
}

module.exports = { modes, trial, assertTrial };
