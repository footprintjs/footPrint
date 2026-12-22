import { createRequire } from 'node:module';

import { RecordFrame, SharedMemory } from 'foottrace/write';
import { expect, it, vi } from 'vitest';

import { ArrayMergeMode } from '../../../src/advanced.js';
import { type StageNode, flowChart, FlowChartExecutor } from '../../../src/index.js';
import { SubflowExecutor } from '../../../src/lib/engine/handlers/SubflowExecutor.js';
import {
  admitNativeMountParent,
  registerNativeMountSettlement,
} from '../../../src/lib/memory/nativeMountSettlement.js';
import { runAddress } from '../../../src/lib/memory/runAddress.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';

const require = createRequire(import.meta.url);
const peer = require('foottrace/package.json').version as string;
const hasWriter = typeof Reflect.get(RecordFrame.prototype, 'observeCommit') === 'function';

it.runIf(['3.1.0', '3.3.1', '3.5.0'].includes(peer))(
  'pins writer support at the floor, prior and locked versions',
  () => {
    expect(hasWriter).toBe(peer !== '3.1.0');
  },
);

const prior = { activeSlots: ['prior'], completedPasses: 1 };
const published = { activeSlots: ['next'], completedPasses: 2 };

const quiet = { info() {}, log() {}, debug() {}, error() {}, warn() {} };

function fixture(enabled: boolean, sibling = false, childBreak = false) {
  const entries: string[] = [];
  const child = (id: string) =>
    flowChart(
      'Child',
      (scope) => {
        entries.push('child:' + id);
        if (childBreak) scope.$break('local break');
        return structuredClone(published);
      },
      'child',
    ).build();
  const mapping = (id: string) => {
    const outputMapper = (result: typeof published) => {
      entries.push('output:' + id);
      return result;
    };
    if (enabled) registerNativeMountSettlement(outputMapper);
    return {
      arrayMerge: ArrayMergeMode.Replace,
      inputMapper() {
        entries.push('input:' + id);
        return {};
      },
      outputMapper,
    };
  };
  const builder = flowChart(
    'Prior',
    (scope) => {
      Object.assign(scope, structuredClone(prior));
    },
    'prior',
  )
    .addSubFlowChartNext('selected', child('selected'), 'Selected', mapping('selected'))
    .addFunction(
      'First parent effect',
      (scope) => {
        expect(scope.activeSlots).toEqual(published.activeSlots);
        expect(scope.completedPasses).toBe(2);
        entries.push('advance:selected');
      },
      'admit-selected',
    );
  if (sibling)
    builder
      .addFunction(
        'Reset',
        (scope) => {
          Object.assign(scope, structuredClone(prior));
        },
        'reset',
      )
      .addSubFlowChartNext('sibling', child('sibling'), 'Sibling', mapping('sibling'))
      .addFunction(
        'Sibling parent effect',
        () => {
          entries.push('advance:sibling');
        },
        'admit-sibling',
      );
  const chart = builder.setLogger(quiet).build();
  return { executor: new FlowChartExecutor(chart), entries, chart };
}

function record(caseName: string, facts: Record<string, unknown>) {
  process.stdout.write('S5-SETTLEMENT ' + JSON.stringify({ peer, caseName, ...facts }) + '\n');
}

interface WriterState {
  getState(): object;
  replaceGeneration(next: object, priorState: object, attempt?: object): void;
}

function watchObservedInstalls(afterInstall?: () => void) {
  const owner = SharedMemory.prototype as unknown as WriterState;
  const original = owner.replaceGeneration;
  let installs = 0;
  const observer = vi
    .spyOn(owner, 'replaceGeneration')
    .mockImplementation(function (this: WriterState, next, previous, attempt) {
      original.call(this, next, previous, attempt);
      if (attempt !== undefined) {
        expect(this.getState()).toBe(next);
        expect(this.getState()).not.toBe(previous);
        installs++;
        afterInstall?.();
      }
    });
  return {
    get installs() {
      return installs;
    },
    restore: () => observer.mockRestore(),
  };
}

it('keeps the ordinary parent effect on the same chart', async () => {
  const { executor, entries } = fixture(false);
  const writer = watchObservedInstalls();
  try {
    await executor.run();
  } finally {
    writer.restore();
  }
  expect(entries).toEqual(['input:selected', 'child:selected', 'output:selected', 'advance:selected']);
  expect(executor.getSnapshot().sharedState).toEqual(published);
  expect(writer.installs).toBe(0);
  record('ordinary', { entries, observedInstalls: writer.installs });
});

it.runIf(!hasWriter)('refuses explicit settlement on the older peer before the mapper or child', async () => {
  const { executor, entries } = fixture(true);
  await expect(executor.run()).rejects.toThrow('Native mount writer unavailable');
  expect(entries).toEqual([]);
  expect(executor.getSnapshot().sharedState).toEqual(prior);
  record('older-refusal', { entries, advances: 0, installs: 0 });
});

it.runIf(hasWriter)(
  'lets each equal-value mount advance once and refuses a crossed occurrence and repeats',
  async () => {
    const { executor, entries } = fixture(true, true);
    const writer = watchObservedInstalls();
    const original = SubflowExecutor.prototype.executeSubflow;
    const refused: boolean[] = [];
    let earlier: StageContext | undefined;
    const mounted = vi
      .spyOn(SubflowExecutor.prototype, 'executeSubflow')
      .mockImplementation(async function (this: SubflowExecutor, ...args: Parameters<typeof original>) {
        const result = await original.apply(this, args);
        const [node, context] = args;
        if (node.subflowId === 'selected') earlier = context;
        if (node.subflowId === 'sibling' && earlier) {
          const ownOccurrence = context.runtimeStageId;
          try {
            context.runtimeStageId = earlier.runtimeStageId;
            refused.push(admitNativeMountParent(context));
          } finally {
            context.runtimeStageId = ownOccurrence;
          }
          refused.push(admitNativeMountParent(earlier));
        }
        return result;
      });
    try {
      await executor.run();
    } finally {
      mounted.mockRestore();
      writer.restore();
    }
    expect(refused).toEqual([false, false]);
    expect(entries.filter((entry) => entry.startsWith('advance'))).toEqual(['advance:selected', 'advance:sibling']);
    expect(writer.installs).toBe(2);
    expect(executor.getSnapshot().sharedState).toEqual(published);
    record('matching-and-sibling', { entries, installs: writer.installs, crossedAndRepeat: refused });
  },
);

it.runIf(hasWriter)('a writer that throws after the pair landed fails the mount, and the pair stays', async () => {
  const { executor, entries } = fixture(true);
  const failure = Error('contained writer fault after install');
  const writer = watchObservedInstalls(() => {
    throw failure;
  });
  try {
    await expect(executor.run()).rejects.toBe(failure);
  } finally {
    writer.restore();
  }
  expect(entries).toEqual(['input:selected', 'child:selected', 'output:selected']);
  expect(executor.getSnapshot().sharedState).toEqual(published);
  expect(writer.installs).toBe(1);
  record('failed-after-install', { entries, installs: writer.installs, advances: 0 });
});

it.runIf(hasWriter)(
  'keeps the escaping error and refuses a waiting parent entry and same-occurrence reapplication',
  async () => {
    const { executor, entries, chart } = fixture(true);
    const failure = Error('escaping mount exit fault');
    const writer = watchObservedInstalls();
    const debug = StageContext.prototype.addFlowDebugMessage;
    const exit = vi
      .spyOn(StageContext.prototype, 'addFlowDebugMessage')
      .mockImplementation(function (this: StageContext, ...args: Parameters<typeof debug>) {
        if (args[0] === 'subflow' && args[1] === 'Exiting Selected subflow') throw failure;
        return debug.apply(this, args);
      });
    const original = SubflowExecutor.prototype.executeSubflow;
    const pending: boolean[] = [];
    const reapplied: unknown[] = [];
    const mounted = vi
      .spyOn(SubflowExecutor.prototype, 'executeSubflow')
      .mockImplementation(async function (this: SubflowExecutor, ...args: Parameters<typeof original>) {
        try {
          return await original.apply(this, args);
        } catch (error) {
          const [node, context, breakFlag, branchPath] = args;
          if (node.subflowId === 'selected') {
            // Present waiting work while the same real parent leg is still active.
            // If the engine admits it, use the actual native parent stage entry.
            const admitted = admitNativeMountParent(context);
            pending.push(admitted);
            if (admitted) {
              const parent = Reflect.get(executor, 'traverser') as {
                executeNode(
                  node: StageNode,
                  context: StageContext,
                  flag: typeof breakFlag,
                  path?: string,
                ): Promise<unknown>;
              };
              const next = chart.root.next?.next;
              if (!next) throw Error('Expected the immediate parent stage');
              await parent.executeNode(
                next,
                context.createNext(branchPath ?? '', next.name, next.id),
                breakFlag,
                branchPath,
              );
            }
            try {
              await original.apply(this, args);
            } catch (repeat) {
              reapplied.push(repeat);
            }
          }
          throw error;
        }
      });
    try {
      await expect(executor.run()).rejects.toBe(failure);
    } finally {
      mounted.mockRestore();
      exit.mockRestore();
      writer.restore();
    }
    expect(executor.getSnapshot().sharedState).toEqual(published);
    expect(entries).toEqual(['input:selected', 'child:selected', 'output:selected']);
    expect(pending).toEqual([false]);
    expect(reapplied).toEqual([expect.objectContaining({ message: 'Native mount already landed' })]);
    expect(writer.installs).toBe(1);
    record('escaping-after-install', {
      entries,
      installs: writer.installs,
      waitingParent: pending,
      reapplications: 0,
      originalError: true,
    });
  },
);

it.runIf(hasWriter)('refuses a valid carrier from a child that broke locally', async () => {
  const { executor, entries } = fixture(true, false, true);
  const writer = watchObservedInstalls();
  try {
    await expect(executor.run()).rejects.toThrow('Native mount has no admitted parent settlement');
  } finally {
    writer.restore();
  }
  expect(entries).toEqual(['input:selected', 'child:selected']);
  expect(executor.getSnapshot().sharedState).toEqual(prior);
  expect(writer.installs).toBe(0);
  record('child-local-break', { entries, installs: writer.installs, advances: 0 });
});

it.runIf(hasWriter)(
  'binds branch landing to the borrowed writer address and leaves a matching claim after drift',
  async () => {
    const entries: string[] = [];
    const child = flowChart(
      'Child',
      () => {
        entries.push('child:branch');
        return structuredClone(published);
      },
      'child',
    ).build();
    const outputMapper = (output: typeof published) => {
      entries.push('output:branch');
      return output;
    };
    registerNativeMountSettlement(outputMapper);
    const chart = flowChart(
      'Prior',
      (scope) => {
        Object.assign(scope, structuredClone(prior));
      },
      'prior',
    )
      .addSubFlowChart('branch', child, 'Branch', { outputMapper, arrayMerge: ArrayMergeMode.Replace })
      .addFunction(
        'Parent after branch',
        (scope) => {
          expect(scope.activeSlots).toEqual(published.activeSlots);
          expect(scope.completedPasses).toBe(published.completedPasses);
          entries.push('advance:branch');
        },
        'admit-branch',
      )
      .setLogger(quiet)
      .build();
    const executor = new FlowChartExecutor(chart);

    type Writer = RecordFrame & { observeCommit(): unknown };
    const prototype = RecordFrame.prototype as Writer;
    const observe = prototype.observeCommit;
    const addresses: Array<readonly string[]> = [];
    const writer = vi.spyOn(prototype, 'observeCommit').mockImplementation(function (this: Writer) {
      addresses.push([...this.address]);
      return observe.call(this);
    });
    const installs = watchObservedInstalls();
    const original = SubflowExecutor.prototype.executeSubflow;
    const refusals: boolean[] = [];
    const mounted = vi
      .spyOn(SubflowExecutor.prototype, 'executeSubflow')
      .mockImplementation(async function (this: SubflowExecutor, ...args: Parameters<typeof original>) {
        const result = await original.apply(this, args);
        const [node, context] = args;
        if (node.subflowId === 'branch') {
          const parent = context.parent;
          if (!parent) throw Error('Expected the actual branch parent');
          expect(context.branchId).toBe('branch');
          const ownAddress = runAddress(context.runId);
          const parentAddress = runAddress(parent.runId);
          expect(ownAddress).not.toEqual(parentAddress);
          expect(addresses).toEqual([parentAddress]);
          const wrong = new StageContext(context.runId, 'Wrong write namespace', 'wrong', context.getSharedMemory());
          context.useAddressOf(wrong);
          try {
            refusals.push(admitNativeMountParent(context));
          } finally {
            context.useAddressOf(parent);
          }
        }
        return result;
      });
    try {
      await executor.run();
    } finally {
      mounted.mockRestore();
      installs.restore();
      writer.mockRestore();
    }
    expect(refusals).toEqual([false]);
    expect(entries).toEqual(['child:branch', 'output:branch', 'advance:branch']);
    expect(installs.installs).toBe(1);
    record('borrowed-branch-address', {
      entries,
      installs: installs.installs,
      wrongAddressClaims: 0,
      matchingClaims: 1,
    });
  },
);
