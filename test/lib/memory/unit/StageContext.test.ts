import { EventLog, SharedMemory } from 'foottrace/write';

import { disableDevMode, enableDevMode, flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { runPolicy } from '../../../../src/lib/memory/runPolicy';
import { StageContext } from '../../../../src/lib/memory/StageContext';

function createCtx(runId = 'p1', stageName = 'stage1') {
  const mem = new SharedMemory();
  const log = new EventLog({});
  const ctx = new StageContext(runId, stageName, stageName, mem, '', log);
  return { ctx, mem, log };
}

describe('StageContext', () => {
  it('counts a selected operation key as a tainted read only for the execution that owns it', () => {
    const { ctx } = createCtx();
    ctx.beginEffects(true);
    ctx.markKeylessEffect();
    expect(ctx.effectKeyTainted).toBe(true);
    expect(ctx.hasKeylessEffect).toBe(true);
    expect(ctx.selectedReads).toBe(0);
    expect(ctx.taintedReads).toBe(1);

    ctx.beginEffects(false);
    expect(ctx.effectKeyTainted).toBe(false);
    expect(ctx.hasKeylessEffect).toBe(false);
    expect(ctx.taintedReads).toBe(0);
  });

  describe('takeBackWrites', () => {
    /** A frame that writes under `runs/<id>`, on state that already holds `tags` at both addresses. */
    function namespaced() {
      const mem = new SharedMemory();
      const log = new EventLog({});
      const before = new StageContext('b1', 'before', 'before', mem, 'b1', log);
      before.setObject([], 'tags', ['here']);
      before.setGlobal('tags', ['root']);
      before.commit();
      const ctx = new StageContext('b1', 'stage1', 'stage1', mem, 'b1', log);
      return { ctx, log, state: () => structuredClone(mem.getState()) };
    }

    it('takes a write back at the address of the frame and at the root', () => {
      const { ctx, log, state } = namespaced();
      const held = state();
      expect(held).toEqual({ tags: ['root'], runs: { b1: { tags: ['here'] } } });
      ctx.setObject([], 'tags', () => 1);
      ctx.setGlobal('tags', () => 1);
      ctx.setGlobal('fresh', () => 1);
      ctx.takeBackWrites(['tags', 'fresh', 'neverWritten']);
      ctx.commit();
      expect(state()).toEqual(held);
      expect(log.list().at(-1)!.trace).toEqual([]);
      expect(ctx.getSnapshot().stageWrites).toBeUndefined();
    });

    it('leaves the writes of other keys alone, and a key can be written again', () => {
      const { ctx, state } = namespaced();
      ctx.setGlobal('tags', () => 1);
      ctx.takeBackWrites(['tags']);
      ctx.setGlobal('tags', ['new']);
      ctx.setGlobal('other', 1);
      ctx.commit();
      expect(state()).toMatchObject({ tags: ['new'], other: 1 });
    });
  });

  describe('write and read', () => {
    it('setObject and getValue within namespace', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'name', 'Alice');
      expect(ctx.getValue([], 'name')).toBe('Alice');
    });

    it('updateObject merges values within a buffer session', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'tags', ['a']);
      ctx.updateObject([], 'tags', ['b']);
      expect(ctx.getValue([], 'tags')).toEqual(['a', 'b']);
    });

    it('setRoot writes at run root', () => {
      const { ctx, mem } = createCtx();
      ctx.setRoot('status', 'running');
      ctx.commit();
      expect(mem.getValue(['runs', 'p1'], [], 'status')).toBe('running');
    });

    it('setGlobal writes to global scope', () => {
      const { ctx, mem } = createCtx();
      ctx.setGlobal('globalKey', 'globalVal');
      ctx.commit();
      expect(mem.getValue([], [], 'globalKey')).toBe('globalVal');
    });

    it('appendToArray appends items', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'items', [1, 2]);
      ctx.commit();
      ctx.appendToArray([], 'items', [3, 4]);
      expect(ctx.getValue([], 'items')).toEqual([1, 2, 3, 4]);
    });

    it('appendToArray creates array when none exists', () => {
      const { ctx } = createCtx();
      ctx.appendToArray([], 'items', [1, 2]);
      expect(ctx.getValue([], 'items')).toEqual([1, 2]);
    });

    it('mergeObject shallow-merges into existing object', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'config', { a: 1 });
      ctx.commit();
      ctx.mergeObject([], 'config', { b: 2 });
      expect(ctx.getValue([], 'config')).toEqual({ a: 1, b: 2 });
    });
  });

  describe('commit', () => {
    it('atomically applies to SharedMemory', () => {
      const { ctx, mem } = createCtx();
      ctx.setObject([], 'x', 1);
      ctx.setObject([], 'y', 2);
      ctx.commit();

      expect(mem.getValue(['runs', 'p1'], [], 'x')).toBe(1);
      expect(mem.getValue(['runs', 'p1'], [], 'y')).toBe(2);
    });

    it('records commit to EventLog', () => {
      const { ctx, log } = createCtx();
      ctx.setObject([], 'x', 1);
      ctx.commit();
      expect(log.list()).toHaveLength(1);
      expect(log.list()[0].stage).toBe('stage1');
    });

    it('tracks stageWrites in snapshot (not in diagnostic logs)', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'x', 1);
      ctx.commit();
      const snap = ctx.getSnapshot();
      expect(snap.stageWrites).toEqual({ x: 1 });
      // writeTrace should no longer leak into diagnostic logs
      expect(ctx.debug.logContext.writeTrace).toBeUndefined();
    });

    it('tracks stageReads in snapshot', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'x', 42);
      ctx.getValue([], 'x');
      const snap = ctx.getSnapshot();
      expect(snap.stageReads).toEqual({ x: 42 });
    });

    it('stageReads captures value at read time', () => {
      const { ctx, mem } = createCtx();
      // Pre-populate shared memory
      ctx.setObject([], 'score', 100);
      ctx.commit();

      // New context reads the committed value
      const ctx2 = new StageContext('p1', 'stage2', 'stage2', mem, '', undefined);
      ctx2.getValue([], 'score');
      const snap = ctx2.getSnapshot();
      expect(snap.stageReads).toEqual({ score: 100 });
    });

    it('omits stageReads from snapshot when empty', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'x', 1);
      ctx.commit();
      const snap = ctx.getSnapshot();
      expect(snap.stageReads).toBeUndefined();
    });
  });

  describe('tree navigation', () => {
    it('createNext creates a linked successor', () => {
      const { ctx } = createCtx();
      const next = ctx.createNext('p1', 'stage2', 'stage2');
      expect(ctx.next).toBe(next);
      expect(next.parent).toBe(ctx);
      expect(next.stageName).toBe('stage2');
    });

    it('createNext returns existing next if called twice', () => {
      const { ctx } = createCtx();
      const n1 = ctx.createNext('p1', 'stage2', 'stage2');
      const n2 = ctx.createNext('p1', 'stage2', 'stage2');
      expect(n1).toBe(n2);
    });

    it('dev mode warns when createNext args mismatch the existing next (B4)', () => {
      const { ctx } = createCtx();
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      enableDevMode();
      try {
        ctx.createNext('p1', 'stage2', 'stage2');
        const returned = ctx.createNext('p1', 'OTHER', 'other-id');
        // Memoized semantics unchanged — existing context returned, args ignored.
        expect(returned.stageName).toBe('stage2');
        expect(warnSpy).toHaveBeenCalledTimes(1);
        const message = warnSpy.mock.calls[0]?.[0] as string;
        expect(message).toContain('createNext');
        expect(message).toContain('"stage2"');
        expect(message).toContain('"OTHER"');
      } finally {
        disableDevMode();
        warnSpy.mockRestore();
      }
    });

    it('dev mode stays silent when createNext args MATCH the existing next', () => {
      const { ctx } = createCtx();
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      enableDevMode();
      try {
        ctx.createNext('p1', 'stage2', 'stage2');
        ctx.createNext('p1', 'stage2', 'stage2'); // same name + id → benign memo hit
        expect(warnSpy).not.toHaveBeenCalled();
      } finally {
        disableDevMode();
        warnSpy.mockRestore();
      }
    });

    it('production (dev mode OFF) never warns on createNext mismatch', () => {
      const { ctx } = createCtx();
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      disableDevMode();
      try {
        ctx.createNext('p1', 'stage2', 'stage2');
        ctx.createNext('p1', 'OTHER', 'other-id');
        expect(warnSpy).not.toHaveBeenCalled();
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('normal traversal (linear chain + loop) never triggers the createNext dev warning', async () => {
      // Guards against false positives: in legitimate engine flows each
      // context advances exactly once, so the mismatch warn must stay silent
      // even with dev mode on — including across loop iterations, where
      // iterated stage names ("Work.1", "Work.2") flow through createNext.
      interface LoopState {
        count: number;
      }
      const chart = flowChart<LoopState>(
        'Seed',
        async (scope) => {
          scope.count = 0;
        },
        'seed',
      )
        .addFunction(
          'Work',
          async (scope) => {
            scope.count = scope.count + 1;
            if (scope.count >= 3) scope.$break();
          },
          'work',
        )
        .loopTo('work')
        .build();

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      enableDevMode();
      try {
        const executor = new FlowChartExecutor(chart);
        await executor.run();
        const createNextWarns = warnSpy.mock.calls.filter((c) => String(c[0]).includes('createNext'));
        expect(createNextWarns).toHaveLength(0);
      } finally {
        disableDevMode();
        warnSpy.mockRestore();
      }
    });

    it('createChild creates branch contexts', () => {
      const { ctx } = createCtx();
      const c1 = ctx.createChild('p1', 'b1', 'branch1', 'branch1');
      const c2 = ctx.createChild('p1', 'b2', 'branch2', 'branch2');

      expect(ctx.children).toHaveLength(2);
      expect(c1.parent).toBe(ctx);
      expect(c2.parent).toBe(ctx);
      expect(c1.branchId).toBe('b1');
    });

    it('createDecider creates a decider next', () => {
      const { ctx } = createCtx();
      const dec = ctx.createDecider('p1', 'decide');
      expect(dec.isDecider).toBe(true);
    });

    it('setAsDecider and setAsFork', () => {
      const { ctx } = createCtx();
      expect(ctx.isDecider).toBe(false);
      ctx.setAsDecider();
      expect(ctx.isDecider).toBe(true);
      ctx.setAsFork();
      expect(ctx.isFork).toBe(true);
    });
  });

  describe('diagnostics delegation', () => {
    it('delegates addLog/addMetric/addError/addEval', () => {
      const { ctx } = createCtx();
      ctx.addLog('msg', 'hello');
      ctx.addMetric('time', 100);
      ctx.addError('err', 'oops');
      ctx.addEval('score', 0.9);

      expect(ctx.debug.logContext.msg).toBeDefined();
      expect(ctx.debug.metricContext.time).toBeDefined();
      expect(ctx.debug.errorContext.err).toBeDefined();
      expect(ctx.debug.evalContext.score).toBeDefined();
    });

    it('addFlowDebugMessage adds to flowMessages', () => {
      const { ctx } = createCtx();
      ctx.addFlowDebugMessage('branch', 'took left path', { targetStage: 'left' });
      expect(ctx.debug.flowMessages).toHaveLength(1);
      expect(ctx.debug.flowMessages[0].type).toBe('branch');
    });
  });

  describe('snapshot', () => {
    it('getSnapshot returns serialisable tree', () => {
      const { ctx } = createCtx();
      ctx.addLog('msg', 'test');
      const next = ctx.createNext('p1', 'stage2', 'stage2');
      next.addLog('msg', 'test2');
      ctx.createChild('p1', 'b1', 'branch1', 'branch1');

      const snap = ctx.getSnapshot();
      expect(snap.id).toBe('stage1');
      expect(snap.name).toBe('stage1');
      expect(snap.next?.name).toBe('stage2');
      expect(snap.children).toHaveLength(1);
    });

    it('getStageId combines runId and stageName', () => {
      const { ctx } = createCtx('p1', 'validate');
      expect(ctx.getStageId()).toBe('p1.validate');
    });

    it('getStageId returns stageName when no runId', () => {
      const mem = new SharedMemory();
      const ctx = new StageContext('', 'root', 'root', mem);
      expect(ctx.getStageId()).toBe('root');
    });
  });

  describe('global reads', () => {
    it('getGlobal reads from global scope', () => {
      const mem = new SharedMemory({ globalVal: 42 });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect(ctx.getGlobal('globalVal')).toBe(42);
    });

    it('rootKeys names the root keys of state, and hands out no value', () => {
      const mem = new SharedMemory({ x: 1, y: { z: 2 } });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect(ctx.rootKeys()).toEqual(['x', 'y']);
    });

    it('hasRootKey asks for a name, and only a name', () => {
      const mem = new SharedMemory({ x: undefined, y: 1 });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect([ctx.hasRootKey('x'), ctx.hasRootKey('y'), ctx.hasRootKey('nope')]).toEqual([true, true, false]);
      expect([ctx.hasRootKey(Symbol.iterator), ctx.hasRootKey(0), ctx.hasRootKey('toString')]).toEqual([
        false,
        false,
        false,
      ]);
    });

    it('readLiveRoot reads live root state as a read of this step', () => {
      const mem = new SharedMemory({ x: 1, profile: { name: 'Ada' } });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect(ctx.readLiveRoot('x')).toBe(1);
      const committed = mem.getState().profile;
      expect(ctx.readLiveRoot('profile')).toBe(committed); // what is handed out is the committed object
      // What is KEPT is what the run's setting keeps of any read: by default a copy of the value.
      const kept = ctx.getSnapshot().stageReads;
      expect(kept).toEqual({ x: 1, profile: { name: 'Ada' } });
      expect(kept?.profile).not.toBe(committed);
    });

    it("readLiveRoot and readOwnView keep what the run's read tracking keeps: a marker, or nothing", () => {
      // The first cut kept a marker whatever the setting said. A reader of a 'full' record then found a
      // marker where the setting promises the value (a consumer's own test did).
      const mem = new SharedMemory({ x: 1, profile: { name: 'Ada' } });
      const summarised = new StageContext('p1', 's1', 's1', mem);
      summarised.usePolicy(runPolicy({ readTracking: 'summary' }));
      summarised.readLiveRoot('x');
      summarised.readOwnView('profile');
      expect(summarised.getSnapshot().stageReads).toEqual({
        x: { __readSummary: true, type: 'number', preview: '1' },
        profile: { __readSummary: true, type: 'object', size: 1 },
      });
      const off = new StageContext('p1', 's1', 's1', mem);
      off.usePolicy(runPolicy({ readTracking: 'off' }));
      expect(off.readLiveRoot('x')).toBe(1);
      expect(off.readOwnView('profile')).toEqual({ name: 'Ada' });
      expect(off.getSnapshot().stageReads).toBeUndefined();
    });

    it('readOwnView reads a key where this frame writes it, as a read of this step', () => {
      // The second reader's open question: a frame that writes under a namespace. What a field-by-field
      // merge goes into is the value THERE, not the root key of the same name.
      const mem = new SharedMemory({ box: { atRoot: true }, runs: { br: { box: { inBranch: 1, more: 2 } } } });
      const root = new StageContext('', 'Fork', 'fork', mem);
      const branch = root.createChild('br', 'br', 'Mount', 'mount'); // its frame writes under runs/br
      expect(branch.readOwnView('box')).toEqual({ inBranch: 1, more: 2 });
      expect(branch.getSnapshot().stageReads).toEqual({ box: { inBranch: 1, more: 2 } });
      // At the root the two doors read the same value.
      expect(root.readOwnView('box')).toBe(root.readLiveRoot('box'));
      // A key that is nowhere reads undefined and records nothing.
      const other = new StageContext('', 'Other', 'other', mem);
      expect(other.readOwnView('nope')).toBeUndefined();
      expect(other.getSnapshot().stageReads).toBeUndefined();
    });

    it('readLiveRoot leaves the note any read leaves when what it read cannot be kept', () => {
      // Committed state cannot hold a value that cannot be copied (a commit copies what it takes), so the
      // copy is made to fail here. The two read doors must fail alike: the error, and the capture's note.
      const mem = new SharedMemory({ profile: { name: 'Ada' } });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      const limit = vi.fn();
      ctx.capture = { limit } as never;
      const copy = vi.spyOn(globalThis, 'structuredClone').mockImplementationOnce(() => {
        throw new Error('could not be cloned');
      });
      try {
        expect(() => ctx.readLiveRoot('profile')).toThrow('could not be cloned');
      } finally {
        copy.mockRestore();
      }
      expect(limit).toHaveBeenCalledWith('read-retention-failed');
    });

    it('readLiveRoot of a key the state does not hold, or of a thing that is no key, records nothing', () => {
      // Suspected by the second reader: a missing key left `stageReads[key] = undefined` behind.
      const mem = new SharedMemory({ x: 1 });
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect(ctx.readLiveRoot('nope')).toBeUndefined();
      expect(ctx.readLiveRoot(Symbol('s') as unknown as string)).toBeUndefined();
      expect(ctx.getSnapshot().stageReads).toBeUndefined();
    });
  });

  // ── Additional coverage tests ─────────────────────────────────────────

  describe('getSharedMemory', () => {
    it('returns the SharedMemory instance', () => {
      const mem = new SharedMemory();
      const ctx = new StageContext('p1', 's1', 's1', mem);
      expect(ctx.getSharedMemory()).toBe(mem);
    });
  });

  describe('set (alias for patch)', () => {
    it('writes a value via set', () => {
      const { ctx } = createCtx();
      ctx.set([], 'key', 'val');
      expect(ctx.getValue([], 'key')).toBe('val');
    });
  });

  describe('updateObject with description', () => {
    it('logs description when provided', () => {
      const { ctx } = createCtx();
      ctx.updateObject([], 'data', { a: 1 }, 'merging data');
      expect(ctx.debug.logContext.message).toContain('merging data');
    });
  });

  describe('setGlobal with description', () => {
    it('logs description when provided', () => {
      const { ctx } = createCtx();
      ctx.setGlobal('gk', 'gv', 'setting global');
      expect(ctx.debug.logContext.message).toContain('setting global');
    });
  });

  describe('updateGlobalContext', () => {
    it('writes to global scope without namespace', () => {
      const { ctx, mem } = createCtx();
      ctx.updateGlobalContext('globalKey', 'globalVal');
      ctx.commit();
      expect(mem.getValue([], [], 'globalKey')).toBe('globalVal');
    });
  });

  describe('getValue with description', () => {
    it('logs READ description when provided', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'key', 'val');
      ctx.getValue([], 'key', 'reading key');
      expect(ctx.debug.logContext.message).toContain('[READ] reading key');
    });
  });

  describe('getRoot', () => {
    it('reads from run root in shared memory', () => {
      const { ctx, mem } = createCtx();
      ctx.setRoot('status', 'done');
      ctx.commit();
      expect(ctx.getRoot('status')).toBe('done');
    });
  });

  describe('getRunId', () => {
    it('returns the runId', () => {
      const { ctx } = createCtx('myRun', 'myStage');
      expect(ctx.getRunId()).toBe('myRun');
    });
  });

  describe('appendToArray edge cases', () => {
    it('appends with description', () => {
      const { ctx } = createCtx();
      ctx.appendToArray([], 'list', [1], 'appending items');
      expect(ctx.debug.logContext.message).toContain('[WRITE] appending items');
    });
  });

  describe('mergeObject edge cases', () => {
    it('creates new object when existing is non-object', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'data', 'not-an-object');
      ctx.commit();
      ctx.mergeObject([], 'data', { b: 2 });
      expect(ctx.getValue([], 'data')).toEqual({ b: 2 });
    });

    it('creates new object when existing is an array', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'data', [1, 2]);
      ctx.commit();
      ctx.mergeObject([], 'data', { b: 2 });
      expect(ctx.getValue([], 'data')).toEqual({ b: 2 });
    });

    it('merges with description', () => {
      const { ctx } = createCtx();
      ctx.mergeObject([], 'data', { a: 1 }, 'merging config');
      expect(ctx.debug.logContext.message).toContain('[WRITE] merging config');
    });
  });

  describe('diagnostics delegation — set variants', () => {
    it('delegates setLog', () => {
      const { ctx } = createCtx();
      ctx.setLog('key', 'value');
      expect(ctx.debug.logContext.key).toBe('value');
    });

    it('delegates setMetric', () => {
      const { ctx } = createCtx();
      ctx.setMetric('latency', 50);
      expect(ctx.debug.metricContext.latency).toBe(50);
    });

    it('delegates setEval', () => {
      const { ctx } = createCtx();
      ctx.setEval('accuracy', 0.95);
      expect(ctx.debug.evalContext.accuracy).toBe(0.95);
    });
  });

  describe('createChild with isDecider', () => {
    it('creates a child context marked as decider', () => {
      const { ctx } = createCtx();
      const child = ctx.createChild('p1', 'b1', 'branch1', 'branch1', true);
      expect(child.isDecider).toBe(true);
      expect(child.branchId).toBe('b1');
    });
  });

  describe('runId — read once, when the frame is built (C3)', () => {
    it('an assignment afterwards changes the id the frame reports, not where it reads and writes', () => {
      const mem = new SharedMemory(undefined, { k: 'root', runs: { p1: { k: 'p1' }, p2: { k: 'p2' } } });
      const log = new EventLog(mem.getState());
      const ctx = new StageContext('p1', 's', 's', mem, '', log);
      expect(ctx.getValue([], 'k')).toBe('p1');
      (ctx as { runId: string }).runId = 'p2'; // `readonly` in the type; a JavaScript caller can still assign
      expect(ctx.getRunId()).toBe('p2');
      expect(ctx.getStageId()).toBe('p2.s');
      expect(ctx.getValue([], 'k')).toBe('p1'); // the address is the frame's, decided at construction
      expect(ctx.getRoot('k')).toBe('p1');
      ctx.setObject([], 'w', 1);
      ctx.runtimeStageId = 's#0';
      ctx.commit();
      expect(mem.getState().runs).toEqual({ p1: { k: 'p1', w: 1 }, p2: { k: 'p2' } });
      expect(log.list()[0].trace).toEqual([{ path: 'runs\u001fp1\u001fw', verb: 'set' }]);
    });
  });

  describe('namespace with empty runId', () => {
    it('skips runs prefix when runId is empty', () => {
      const mem = new SharedMemory();
      const ctx = new StageContext('', 'root', 'root', mem);
      ctx.setObject([], 'key', 'val');
      ctx.commit();
      // With empty runId, path should be just [key] not ['runs', '', key]
      expect(mem.getState().key).toBe('val');
    });
  });

  describe('snapshot with flowMessages', () => {
    it('includes flowMessages in snapshot when present', () => {
      const { ctx } = createCtx();
      ctx.addFlowDebugMessage('branch', 'took left path');
      const snap = ctx.getSnapshot();
      expect(snap.flowMessages).toHaveLength(1);
      expect(snap.flowMessages![0].description).toBe('took left path');
    });

    it('omits flowMessages from snapshot when empty', () => {
      const { ctx } = createCtx();
      const snap = ctx.getSnapshot();
      expect(snap.flowMessages).toBeUndefined();
    });
  });

  // 10.1 (P1a): the attempt evidence a retried stage's frame keeps for the execution tree.
  describe('attempts', () => {
    const record = (attempt: number, next: 'retry' | 'done') =>
      Object.freeze({
        series: 'stage1#0',
        kind: 'stage' as const,
        attempt,
        of: 2,
        startedAt: 0,
        durationMs: 1,
        outcome: next === 'done' ? ('ok' as const) : ('failed' as const),
        decision: { rules: [], chosen: next, default: 'retry', defaultLabel: 'retryable' },
        next,
        reason: next === 'done' ? ('answered' as const) : ('retryable' as const),
      });
    const summary = Object.freeze({
      count: 2,
      ok: 1,
      failed: 1,
      timeout: 0,
      aborted: 0,
      paused: 0,
      last: { next: 'done' as const, reason: 'answered' as const },
    });

    it('a frame with no policy has none — and its snapshot carries neither key', () => {
      const { ctx } = createCtx();
      expect(ctx.attempts).toBeUndefined();
      expect(ctx.attemptSummary).toBeUndefined();
      const snap = ctx.getSnapshot();
      expect(Object.hasOwn(snap, 'attempts')).toBe(false);
      expect(Object.hasOwn(snap, 'attemptSummary')).toBe(false);
    });

    it('records in order, keeps them through discardStaged and commit, and snapshots them', () => {
      const { ctx } = createCtx();
      ctx.setObject([], 'partial', 'ghost');
      ctx.recordAttempt(record(1, 'retry'));
      ctx.discardStaged();
      ctx.recordAttempt(record(2, 'done'));
      ctx.endAttempts(summary);
      ctx.commit();
      expect(ctx.attempts?.map((r) => r.attempt)).toEqual([1, 2]);
      expect(ctx.attemptSummary).toBe(summary);
      const snap = ctx.getSnapshot();
      expect(snap.attempts?.map((r) => r.attempt)).toEqual([1, 2]);
      expect(snap.attemptSummary).toBe(summary);
      expect(snap.stageWrites).toBeUndefined();
    });

    it('a snapshot holds a frozen copy of the list: a later attempt never appears in it', () => {
      const { ctx } = createCtx();
      ctx.recordAttempt(record(1, 'retry'));
      const mid = ctx.getSnapshot();
      ctx.recordAttempt(record(2, 'done'));
      expect(mid.attempts).toHaveLength(1);
      expect(Object.isFrozen(mid.attempts)).toBe(true);
      expect(mid.attemptSummary).toBeUndefined();
      expect(ctx.getSnapshot().attempts).toHaveLength(2);
    });
  });

  // Moved from unit/opaque-value-copies.test.ts (E1): the borrowed-mutation guard is the frame's dev-mode
  // report (`StageContext · warnOnBorrowedMutation`), not the record's.
  describe('the borrowed-mutation guard — an opaque value', () => {
    it('the borrowed-mutation guard: a stage that only reads a Blob is not warned it changed it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      enableDevMode();
      try {
        const chart = flowChart(
          'Seed',
          (scope: any) => {
            scope.$setValue('doc', { file: new Blob(['x']) });
          },
          'seed',
        )
          .addFunction(
            'Read',
            (scope: any) => {
              scope.seen = scope.$getValue('doc') !== undefined;
            },
            'read',
          )
          .build();
        await new FlowChartExecutor(chart).run();
        expect(warn.mock.calls.map((call) => String(call[0])).filter((m) => m.includes('IN PLACE'))).toEqual([]);
      } finally {
        disableDevMode();
        warn.mockRestore();
      }
    });
  });

  // Moved from boundary/deep-nesting.test.ts (E1): the frame's own tree — `createNext`, `createChild`,
  // `parent`, `getSnapshot` — is the engine's, not the record's. The deep PATH stayed there, on a `RecordFrame`.
  describe('deep trees', () => {
    it('handles 50-level deep stage context tree (next chain)', () => {
      const mem = new SharedMemory();
      const log = new EventLog(mem.getState());
      let ctx = new StageContext('p1', 's0', 's0', mem, '', log);

      for (let i = 1; i <= 50; i++) {
        ctx = ctx.createNext('p1', `s${i}`, `s${i}`);
      }

      expect(ctx.stageName).toBe('s50');
      // Walk back to root
      let current: StageContext | undefined = ctx;
      let depth = 0;
      while (current?.parent) {
        current = current.parent;
        depth++;
      }
      expect(depth).toBe(50);
    });

    it('handles nested children (tree depth 10 with branching)', () => {
      const mem = new SharedMemory();
      const log = new EventLog(mem.getState());
      const ctx = new StageContext('p1', 'root', 'root', mem, '', log);

      // Create a tree: each node has 2 children, 10 levels deep
      function createTree(parent: StageContext, depth: number) {
        if (depth === 0) return;
        const c1 = parent.createChild('p1', `b${depth}-1`, `child-${depth}-1`, `child-${depth}-1`);
        const c2 = parent.createChild('p1', `b${depth}-2`, `child-${depth}-2`, `child-${depth}-2`);
        createTree(c1, depth - 1);
        createTree(c2, depth - 1);
      }

      createTree(ctx, 10);

      const snap = ctx.getSnapshot();
      expect(snap.children).toHaveLength(2);
      // Verify depth
      let node: any = snap;
      let levels = 0;
      while (node.children?.length > 0) {
        node = node.children[0];
        levels++;
      }
      expect(levels).toBe(10);
    });
  });
});
