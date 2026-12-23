/**
 * SubflowExecutor unit tests — factory-based architecture.
 *
 * SubflowExecutor is an isolation boundary:
 * - Creates isolated ExecutionRuntime for each subflow
 * - Applies input/output mapping via SubflowInputMapper
 * - Delegates traversal to a factory-created FlowchartTraverser
 * - Tracks subflow results for debugging/visualization
 *
 * It does NOT contain traversal logic — that lives in FlowchartTraverser.
 *
 * Tiers:
 * - unit:     basic flow, input mapping, output mapping, error handling
 * - boundary: no mount options, empty input, empty output, branchId context
 * - scenario: nested subflow results merge, pipelineStructure propagation
 * - property: subflowResult always recorded, commit always called, narrative events always fired
 * - security: input mapper error re-thrown, output mapper error caught, traversal error re-thrown
 */

import { vi } from 'vitest';

import { createRunLifecycle, flowChart } from '../../../../src';
import type { StageNode } from '../../../../src/lib/engine/graph/StageNode';
import { ResumeEntry } from '../../../../src/lib/engine/handlers/ResumeEntry';
import { SubflowExecutor } from '../../../../src/lib/engine/handlers/SubflowExecutor';
import { NullControlFlowNarrativeGenerator } from '../../../../src/lib/engine/narrative/NullControlFlowNarrativeGenerator';
import type {
  HandlerDeps,
  SubflowResult,
  SubflowTraverserFactory,
  SubflowTraverserHandle,
} from '../../../../src/lib/engine/types';
import { NativeFailureState } from '../../../../src/lib/errors/terminalFailure';
import { bindStageRunFrame, RunFrame } from '../../../../src/lib/memory/RunFrame';
import { DEFAULT_RUN_POLICY } from '../../../../src/lib/memory/runPolicy';
import { ExecutionRuntime } from '../../../../src/lib/runner/ExecutionRuntime';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeLogger() {
  return {
    info: vi.fn(),
    log: vi.fn(),
    debug: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  };
}

function makeDeps(overrides: Partial<HandlerDeps> = {}): HandlerDeps {
  const runtime = new ExecutionRuntime('test-root', 'test-root');
  return {
    stageMap: new Map(),
    root: { name: 'root', id: 'root' },
    executionRuntime: runtime,
    scopeFactory: (ctx: any, name: string, readOnly?: unknown) => ({ ...(readOnly as any) }),
    scopeProtectionMode: 'off' as any,
    narrativeGenerator: new NullControlFlowNarrativeGenerator(),
    logger: makeLogger(),
    ...overrides,
  };
}

function makeContext(registerFrame = true): any {
  const ctx: any = {
    failureState: new NativeFailureState(),
    addLog: vi.fn(),
    addFlowDebugMessage: vi.fn(),
    addError: vi.fn(),
    addDiagnostic: vi.fn(),
    markStageFailure: vi.fn(),
    takeBackWrites: vi.fn(),
    commit: vi.fn(),
    updateObject: vi.fn(),
    stageName: 'test-stage',
    branchId: '',
    parent: undefined,
    // What the parent's state holds for this double: a mapper is handed these keys, each read through
    // `readLiveRoot` (`engine/handlers/mapperScope.ts`). A test sets it with `context.holds({...})`.
    state: {} as Record<string, unknown>,
    holds(state: Record<string, unknown>) {
      this.state = state;
    },
    rootKeys: vi.fn(function (this: any) {
      return Object.keys(this.state);
    }),
    hasRootKey: vi.fn(function (this: any, key: unknown) {
      return typeof key === 'string' && Object.hasOwn(this.state, key);
    }),
    readLiveRoot: vi.fn(function (this: any, key: string) {
      return this.state[key];
    }),
    getStageId: vi.fn().mockReturnValue('test-stage-id'),
    createChild: vi.fn(),
    createNext: vi.fn(),
    setObject: vi.fn(),
    setGlobal: vi.fn(),
    getGlobal: vi.fn(),
    appendToArray: vi.fn(),
    mergeObject: vi.fn(),
    useAddressOf: vi.fn(),
    getPolicy: () => DEFAULT_RUN_POLICY,
    getRedactionRule: () => DEFAULT_RUN_POLICY.redaction,
  };
  ctx.createChild.mockImplementation((_runId: string, branchId: string, name: string) => {
    const child = makeContext();
    child.stageName = name;
    child.branchId = branchId;
    child.parent = ctx;
    return child;
  });
  ctx.createNext.mockImplementation((_path: string, name: string) => {
    const next = makeContext();
    next.stageName = name;
    next.parent = ctx;
    return next;
  });
  // Explicit engine fixture: a real traversal stamps this before delegating.
  if (registerFrame)
    bindStageRunFrame(
      ctx,
      RunFrame.open({ kind: 'leg', runId: 'fixture-run', startedAtMs: 0 }).stage({ runtimeStageId: 'fixture-mount' }),
    );
  return ctx;
}

/**
 * Create a mock SubflowTraverserFactory.
 * Returns a factory function and the mock handle for assertions.
 */
function makeFactory(overrides?: {
  executeResult?: any;
  executeError?: Error;
  nestedSubflowResults?: Map<string, SubflowResult>;
}): {
  factory: SubflowTraverserFactory;
  getLastHandle: () => SubflowTraverserHandle<any, any>;
  getLastOptions: () => any;
} {
  let lastHandle: SubflowTraverserHandle<any, any>;
  let lastOptions: any;

  const factory: SubflowTraverserFactory = (opts) => {
    lastOptions = opts;
    const handle: SubflowTraverserHandle<any, any> = {
      execute: overrides?.executeError
        ? vi.fn().mockRejectedValue(overrides.executeError)
        : vi.fn().mockResolvedValue(overrides?.executeResult),
      getSubflowResults: vi.fn().mockReturnValue(overrides?.nestedSubflowResults ?? new Map()),
      getBreakState: () => ({ shouldBreak: false }),
    };
    lastHandle = handle;
    return handle;
  };

  return {
    factory,
    getLastHandle: () => lastHandle,
    getLastOptions: () => lastOptions,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────

// ── Unit Tests ───────────────────────────────────────────────────────────

describe('SubflowExecutor — unit', () => {
  it('executes a simple subflow and records result', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-1',
      name: 'mySubflow',
      subflowId: 'sf-1',
      subflowName: 'My Subflow',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    expect(resultsMap.has('sf-1')).toBe(true);
    const sfResult = resultsMap.get('sf-1')!;
    expect(sfResult.subflowId).toBe('sf-1');
    expect(sfResult.subflowName).toBe('My Subflow');
    expect(context.commit).toHaveBeenCalled();
  });

  it('uses node.name as subflowName when subflowName is not set', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-2',
      name: 'fallbackName',
      subflowId: 'sf-2',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    expect(resultsMap.get('sf-2')!.subflowName).toBe('fallbackName');
  });

  it('applies inputMapper and seeds subflow GlobalStore', async () => {
    const deps = makeDeps();
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-input',
      name: 'withInput',
      subflowId: 'sf-input',
      isSubflowRoot: false,
      subflowMountOptions: {
        inputMapper: (scope: any) => ({ greeting: scope.hello }),
      },
    };
    const context = makeContext();
    context.holds({ hello: 'world' });
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // Factory receives readOnlyContext with the mapped input
    expect(getLastOptions().readOnlyContext).toEqual({ greeting: 'world' });
    expect(resultsMap.has('sf-input')).toBe(true);
  });

  it('applies outputMapper and commits to parent scope', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-output',
      name: 'withOutput',
      subflowId: 'sf-output',
      isSubflowRoot: false,
      subflowMountOptions: {
        outputMapper: (output: any, _parentScope: any) => ({ result: output?.value ?? 'fallback' }),
      },
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // outputMapper commits to parent context
    expect(context.commit).toHaveBeenCalled();
  });

  it('delegates traversal to factory-created traverser', async () => {
    const deps = makeDeps();
    const { factory, getLastHandle, getLastOptions } = makeFactory({ executeResult: 'traverser-result' });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-delegate',
      name: 'delegateTest',
      subflowId: 'sf-delegate',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    const result = await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // Factory was called with correct options
    expect(getLastOptions().root.name).toBe('delegateTest');
    expect(getLastOptions().root.isSubflowRoot).toBe(false);
    expect(getLastOptions().subflowId).toBe('sf-delegate');

    // Traverser handle was executed
    expect(getLastHandle().execute).toHaveBeenCalled();
  });
});

// ── Boundary Tests ───────────────────────────────────────────────────────

describe('SubflowExecutor — boundary', () => {
  it('works with no mount options (no input/output mapping)', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-no-opts',
      name: 'noOptions',
      subflowId: 'sf-no-opts',
      isSubflowRoot: false,
      // no subflowMountOptions
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    expect(resultsMap.has('sf-no-opts')).toBe(true);
    expect(context.commit).toHaveBeenCalled();
  });

  it('handles empty inputMapper result', async () => {
    const deps = makeDeps();
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-empty-input',
      name: 'emptyInput',
      subflowId: 'sf-empty-input',
      isSubflowRoot: false,
      subflowMountOptions: {
        inputMapper: () => ({}),
      },
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // With empty input, readOnlyContext should be empty object
    expect(getLastOptions().readOnlyContext).toEqual({});
  });

  it("a branch mount stages its merge-back on its OWN frame, at its parent's address (R13)", async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const parentOfBranch = makeContext();
    parentOfBranch.holds({ existing: true });
    parentOfBranch.branchId = '';

    const node: StageNode = {
      id: 'sf-branch',
      name: 'branchSubflow',
      subflowId: 'sf-branch',
      isSubflowRoot: false,
      subflowMountOptions: {
        outputMapper: (output: any) => ({ mapped: output?.value }),
      },
    };
    const context = makeContext();
    context.branchId = 'branch-1';
    context.parent = parentOfBranch;
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // The mount's frame writes where its parent writes, and commits the
    // merge-back itself — so the bundle names the mount (through 9.33.0 the
    // parent's frame committed it and the bundle named the stage before).
    expect(context.useAddressOf).toHaveBeenCalledWith(parentOfBranch);
    expect(context.setGlobal).toHaveBeenCalledWith('mapped', undefined);
    expect(context.commit).toHaveBeenCalled();
    expect(parentOfBranch.setGlobal).not.toHaveBeenCalled();
    expect(parentOfBranch.commit).not.toHaveBeenCalled();
  });

  it('preserves next when subflow root has both fan-out children and a join stage', async () => {
    // Regression guard (4.17.0): earlier code stripped `next` whenever the
    // subflow root had children, on the assumption that `next` was always
    // the OUTER mount's continuation leaking in. That assumption was wrong
    // — the resolved subflow root's `next` is the INNER join stage (e.g.,
    // Parallel's Merge after a fan-out). Dropping it broke composite
    // subflows. The outer mount's post-subflow continuation is handled
    // separately by the parent traverser and never conflated here.
    const deps = makeDeps();
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-children',
      name: 'withChildren',
      subflowId: 'sf-children',
      isSubflowRoot: false,
      children: [{ name: 'child-1', id: 'c1' }],
      next: { name: 'joinStage', id: 'join' },
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    expect(getLastOptions().root.children).toBeDefined();
    expect(getLastOptions().root.next).toEqual({ name: 'joinStage', id: 'join' });
  });

  it('keeps next when node has no children', async () => {
    const deps = makeDeps();
    const nextNode = { name: 'continuation', id: 'cont' };
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-no-children',
      name: 'noChildren',
      subflowId: 'sf-no-children',
      isSubflowRoot: false,
      next: nextNode,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // next should be preserved when no children
    expect(getLastOptions().root.next).toEqual(nextNode);
  });
});

// ── Scenario Tests ───────────────────────────────────────────────────────

describe('SubflowExecutor — scenario', () => {
  it('merges nested subflow results from traverser handle', async () => {
    const nestedResults = new Map<string, SubflowResult>();
    nestedResults.set('nested-sf', {
      subflowId: 'nested-sf',
      subflowName: 'Nested',
      treeContext: { globalContext: {}, stageContexts: {}, history: [] },
      parentStageId: 'inner',
    });

    const deps = makeDeps();
    const { factory } = makeFactory({ nestedSubflowResults: nestedResults });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-outer',
      name: 'outerSubflow',
      subflowId: 'sf-outer',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // Both outer and nested subflow results should be present
    expect(resultsMap.has('sf-outer')).toBe(true);
    expect(resultsMap.has('nested-sf')).toBe(true);
    expect(resultsMap.get('nested-sf')!.subflowName).toBe('Nested');
  });

  it('includes pipelineStructure when subflows dict has buildTimeStructure', async () => {
    const subflowDef = {
      root: { name: 'sub-root' },
      buildTimeStructure: { name: 'serialized-structure' },
    };
    const deps = makeDeps({ subflows: { 'sf-struct': subflowDef as any } });
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-struct',
      name: 'structSubflow',
      subflowId: 'sf-struct',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    const result = resultsMap.get('sf-struct')!;
    expect(result.pipelineStructure).toEqual({ name: 'serialized-structure' });
  });

  it('merges nested results even when traversal throws', async () => {
    const nestedResults = new Map<string, SubflowResult>();
    nestedResults.set('partial-sf', {
      subflowId: 'partial-sf',
      subflowName: 'Partial',
      treeContext: { globalContext: {}, stageContexts: {}, history: [] },
      parentStageId: 'inner',
    });

    const deps = makeDeps();
    const { factory } = makeFactory({
      executeError: new Error('traversal failed'),
      nestedSubflowResults: nestedResults,
    });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-error',
      name: 'errorSubflow',
      subflowId: 'sf-error',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'traversal failed',
    );

    // Partial results should still be merged (aids debugging)
    expect(resultsMap.has('partial-sf')).toBe(true);
    expect(resultsMap.has('sf-error')).toBe(true);
  });
});

// ── Property Tests ───────────────────────────────────────────────────────

describe('SubflowExecutor — property', () => {
  it('subflowResult is always recorded regardless of traversal output', async () => {
    for (const result of [undefined, null, '', 0, 'ok', { a: 1 }]) {
      const deps = makeDeps();
      const { factory } = makeFactory({ executeResult: result });
      const executor = new SubflowExecutor(deps, factory);

      const node: StageNode = {
        id: `sf-prop-${String(result)}`,
        name: 'propTest',
        subflowId: `sf-prop-${String(result)}`,
        isSubflowRoot: false,
      };
      const context = makeContext();
      const resultsMap = new Map<string, SubflowResult>();

      await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

      expect(resultsMap.has(node.subflowId!)).toBe(true);
      const sfResult = resultsMap.get(node.subflowId!)!;
      expect(sfResult.subflowId).toBe(node.subflowId);
      expect(sfResult.treeContext).toBeDefined();
    }
  });

  it('parentContext.commit is always called on success', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-commit',
      name: 'commitProp',
      subflowId: 'sf-commit',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    expect(context.commit).toHaveBeenCalled();
  });

  it('narrative entry/exit events always fired (even on error)', async () => {
    const narrativeGen = Object.assign(new NullControlFlowNarrativeGenerator(), {
      onSubflowEntry: vi.fn(),
      onSubflowExit: vi.fn(),
      onStageExecuted: vi.fn(),
    });
    const deps = makeDeps({ narrativeGenerator: narrativeGen });
    const { factory } = makeFactory({ executeError: new Error('boom') });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-narrative',
      name: 'narrativeProp',
      subflowId: 'sf-narrative',
      subflowName: 'NarrativeProp',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'boom',
    );

    // Entry event should always fire
    expect(narrativeGen.onSubflowEntry).toHaveBeenCalledWith(
      'NarrativeProp',
      'sf-narrative',
      undefined,
      undefined,
      expect.any(Object),
    );
    // Exit event fires even on error (cleanup path)
    expect(narrativeGen.onSubflowExit).toHaveBeenCalledWith(
      'NarrativeProp',
      'sf-narrative',
      undefined,
      expect.any(Object),
    );
  });

  it('factory receives isolated executionRuntime (not the parent)', async () => {
    const deps = makeDeps();
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-isolation',
      name: 'isolationProp',
      subflowId: 'sf-isolation',
      isSubflowRoot: false,
    };
    const context = makeContext();
    const resultsMap = new Map<string, SubflowResult>();

    await executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap);

    // The executionRuntime passed to the factory should be a NEW instance,
    // not the parent's executionRuntime
    expect(getLastOptions().executionRuntime).not.toBe(deps.executionRuntime);
  });
});

// ── Security Tests ───────────────────────────────────────────────────────

describe('SubflowExecutor — security', () => {
  it('inputMapper error is re-thrown after logging', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const inputError = new Error('input mapping failed');
    const node: StageNode = {
      id: 'sf-bad-input',
      name: 'badInput',
      subflowId: 'sf-bad-input',
      isSubflowRoot: false,
      subflowMountOptions: {
        inputMapper: () => {
          throw inputError;
        },
      },
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'input mapping failed',
    );

    expect(context.addError).toHaveBeenCalledWith('inputMapperError', inputError.toString());
    expect(deps.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Error in inputMapper'),
      expect.objectContaining({ error: inputError }),
    );
  });

  it('outputMapper error is re-thrown after the sub-flow is left', async () => {
    const deps = makeDeps();
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-bad-output',
      name: 'badOutput',
      subflowId: 'sf-bad-output',
      isSubflowRoot: false,
      subflowMountOptions: {
        outputMapper: () => {
          throw new Error('output mapping failed');
        },
      },
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'output mapping failed',
    );
    // The child itself ended, and its result says so.
    expect(resultsMap.has('sf-bad-output')).toBe(true);

    expect(context.addError).toHaveBeenCalledWith(
      'outputMapperError',
      expect.stringContaining('output mapping failed'),
    );
    expect(deps.logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Error in outputMapper'),
      expect.any(Object),
    );
  });

  it('traversal error is re-thrown after cleanup', async () => {
    const deps = makeDeps();
    const traversalError = new Error('stage exploded');
    const { factory } = makeFactory({ executeError: traversalError });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-error',
      name: 'errorSubflow',
      subflowId: 'sf-error',
      isSubflowRoot: false,
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'stage exploded',
    );

    expect(context.addError).toHaveBeenCalledWith('subflowError', traversalError.toString());
    // SubflowResult should still be recorded even on error
    expect(resultsMap.has('sf-error')).toBe(true);
  });

  it('outputMapper is skipped when traversal errored', async () => {
    const deps = makeDeps();
    const outputMapper = vi.fn();
    const { factory } = makeFactory({ executeError: new Error('failed') });
    const executor = new SubflowExecutor(deps, factory);

    const node: StageNode = {
      id: 'sf-skip-output',
      name: 'skipOutput',
      subflowId: 'sf-skip-output',
      isSubflowRoot: false,
      subflowMountOptions: { outputMapper },
    };
    const context = makeContext();
    context.holds({});
    const resultsMap = new Map<string, SubflowResult>();

    await expect(executor.executeSubflow(node, context, { shouldBreak: false }, undefined, resultsMap)).rejects.toThrow(
      'failed',
    );

    // outputMapper should NOT be called when traversal errored
    expect(outputMapper).not.toHaveBeenCalled();
  });
});

// ── Resume re-entry (9.28.0) ─────────────────────────────────────────────

describe('SubflowExecutor — resume re-entry is one-shot', () => {
  it('never reads a retired resume-map property supplied by JavaScript', () => {
    const deps = makeDeps();
    Object.defineProperty(deps, 'subflowStatesForResume', {
      get: () => {
        throw new Error('retired option was consulted');
      },
    });
    expect(() => new SubflowExecutor(deps, makeFactory().factory)).not.toThrow();
  });

  const inputMapper = () => ({ fromMapper: true });
  const node = (): StageNode => ({
    name: 'sf/first',
    id: 'sf/first',
    subflowId: 'sf',
    isSubflowRoot: false,
    subflowMountOptions: { inputMapper },
  });

  it('the FIRST entry takes the hop — its entry point and its seed; the second is an ordinary entry', async () => {
    const standIn: StageNode = { name: 'sf/Ask', id: 'sf/ask', fn: () => undefined };
    const resume = ResumeEntry.plan({
      root: { name: 'Mount', id: 'sf', isSubflowRoot: true, subflowId: 'sf' },
      subflows: { sf: { root: node() } },
      path: ['sf'],
      captures: { sf: { captured: 1 } },
      standIn,
    });
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(makeDeps({ resume }), factory);
    const context = makeContext();

    await executor.executeSubflow(node(), context, { shouldBreak: false }, undefined, new Map());
    const first = getLastOptions();
    expect(first.entry).toBe(standIn);
    expect(first.root.id).toBe('sf/first'); // ids still resolve against the REAL subflow
    // The mapper still runs — its result is the stages' read-only args — but
    // the nested memory is seeded from the capture, never from the mapper.
    expect(first.readOnlyContext).toEqual({ fromMapper: true });
    expect(first.executionRuntime.globalStore.getState()).toMatchObject({ captured: 1 });
    expect(first.executionRuntime.globalStore.getState()).not.toHaveProperty('fromMapper');

    await executor.executeSubflow(node(), context, { shouldBreak: false }, undefined, new Map());
    const second = getLastOptions();
    expect(second.entry).toBeUndefined();
    expect(second.readOnlyContext).toEqual({ fromMapper: true });
    expect(second.executionRuntime.globalStore.getState()).not.toHaveProperty('captured');
  });

  it('an explicit seed-only resume plan seeds the FIRST entry only (same law, no entry point)', async () => {
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(
      makeDeps({ resume: ResumeEntry.fromCaptures({ sf: { captured: 1 } }) }),
      factory,
    );
    const context = makeContext();

    await executor.executeSubflow(node(), context, { shouldBreak: false }, undefined, new Map());
    expect(getLastOptions().entry).toBeUndefined();
    expect(getLastOptions().readOnlyContext).toEqual({ fromMapper: true });
    expect(getLastOptions().executionRuntime.globalStore.getState()).toMatchObject({ captured: 1 });
    expect(getLastOptions().executionRuntime.globalStore.getState()).not.toHaveProperty('fromMapper');

    await executor.executeSubflow(node(), context, { shouldBreak: false }, undefined, new Map());
    expect(getLastOptions().readOnlyContext).toEqual({ fromMapper: true });
  });

  it('an entry into a subflow off the pause path takes nothing', async () => {
    const resume = ResumeEntry.fromCaptures({ other: { captured: 1 } });
    const { factory, getLastOptions } = makeFactory();
    const executor = new SubflowExecutor(makeDeps({ resume }), factory);

    await executor.executeSubflow(node(), makeContext(), { shouldBreak: false }, undefined, new Map());
    expect(getLastOptions().readOnlyContext).toEqual({ fromMapper: true });
    expect(resume.spent).toBe(false);
  });
});

describe('native mapper frame boundary', () => {
  it('refuses an unregistered native context before invoking either mapper', async () => {
    const inputMapper = vi.fn(() => ({}));
    const outputMapper = vi.fn(() => ({}));
    const { factory } = makeFactory();
    const executor = new SubflowExecutor(makeDeps(), factory);
    await expect(
      executor.executeSubflow(
        {
          id: 'missing-frame',
          name: 'missing-frame',
          subflowId: 'missing-frame',
          subflowMountOptions: { inputMapper, outputMapper },
        },
        makeContext(false),
        { shouldBreak: false },
        undefined,
        new Map(),
      ),
    ).rejects.toThrow('captured parent stage frame');
    expect(inputMapper).not.toHaveBeenCalled();
    expect(outputMapper).not.toHaveBeenCalled();
  });
});

describe('mapper frame capture before child execution', () => {
  it('retains the original parent bank when a child changes the mutable context registration', async () => {
    const context = makeContext();
    context.branchId = 'branch';
    context.parent = makeContext();
    const owner = createRunLifecycle(flowChart('unused', () => undefined, 'unused').build(), { runnerId: 'capture' });
    const slot = owner.slot<string>('runtime');
    const inputs: unknown[] = [];
    const outputs: unknown[] = [];
    const later = RunFrame.open({ kind: 'leg', runId: 'later-leg', startedAtMs: 1 }).stage({
      runtimeStageId: 'later-stage',
    });
    const factory: SubflowTraverserFactory = () => ({
      execute: async () => {
        await Promise.resolve();
        bindStageRunFrame(context, later);
        return 'child';
      },
      getSubflowResults: () => new Map(),
      getBreakState: () => ({ shouldBreak: false }),
    });
    const executor = new SubflowExecutor(makeDeps(), factory);
    await executor.executeSubflow(
      {
        id: 'mount',
        name: 'mount',
        subflowId: 'mount',
        subflowMountOptions: {
          inputMapper: (_parent, binding) => {
            inputs.push(binding);
            owner.forScope(binding).set(slot, 'original-bank');
            return {};
          },
          outputMapper: (_result, _parent, binding) => {
            outputs.push(binding);
            const value = owner.forScope(binding).read(slot);
            return { mapped: value.present ? value.value : 'wrong-bank' };
          },
        },
      },
      context,
      { shouldBreak: false },
      undefined,
      new Map(),
    );
    expect(inputs).toHaveLength(1);
    expect(outputs).toHaveLength(1);
    expect(inputs[0]).not.toBe(outputs[0]);
    expect(owner.forScope(outputs[0]).origin.runId).toBe('fixture-run');
    expect(context.setGlobal).toHaveBeenCalledWith('mapped', 'original-bank');
    expect(context.useAddressOf).toHaveBeenCalledWith(context.parent);
  });
});

describe('output-only native mapper admission', () => {
  it('rejects a missing parent frame before child traversal starts', async () => {
    const outputMapper = vi.fn(() => ({}));
    const factory = vi.fn(makeFactory().factory);
    const executor = new SubflowExecutor(makeDeps(), factory);
    await expect(
      executor.executeSubflow(
        {
          id: 'missing-output-frame',
          name: 'missing-output-frame',
          subflowId: 'missing-output-frame',
          subflowMountOptions: { outputMapper },
        },
        makeContext(false),
        { shouldBreak: false },
        undefined,
        new Map(),
      ),
    ).rejects.toThrow('captured parent stage frame');
    expect(factory).not.toHaveBeenCalled();
    expect(outputMapper).not.toHaveBeenCalled();
  });
});
