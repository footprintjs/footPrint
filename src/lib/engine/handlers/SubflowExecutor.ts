/**
 * SubflowExecutor — a mount, from entry to exit. This file is the order of its steps; each step is a file of `mount/`.
 *
 *   mount/mount.ts    who mounts what, where, and under which rules: answered once
 *   mount/input.ts    the `inputMapper`, and the word to the observers that the sub-flow is entered
 *   mount/child.ts    the child's own runtime: opened, seeded, walked, closed
 *   mount/output.ts   the `outputMapper` and its merge-back
 *   mount/failedMapper.ts  a mapper that failed: the mount is the step that failed
 *   mount/exit.ts     the child's result, the exit event, the mount's last bundle, and a failure kept or passed on
 *
 * The child has a state and a log of its own. It is walked by a traverser of the SAME kind as the top level's (through
 * `SubflowTraverserFactory`), so deciders, selectors, loops, lazy mounts and stop signals all work inside it.
 */
import { protectMountedComputations } from '../../memory/derivation.js';
import { nativeMountPort } from '../../memory/nativeMountPort.js';
import { declaredRunComponentRoot } from '../../memory/RunComponent.js';
import { stageRunFrameFor } from '../../memory/RunFrame.js';
import type { StageContext } from '../../memory/StageContext.js';
import { isPauseSignal } from '../../pause/types.js';
import {
  captureComponentControl,
  openComponentControl,
  retireComponentControl,
} from '../../recorder/ComponentRunControl.js';
import { type ComponentEnd, reportFinalizationFailures } from '../../recorder/FinalizationBook.js';
import type { StageNode } from '../graph/StageNode.js';
import type { TraversalContext } from '../narrative/types.js';
import type { HandlerDeps, ReturnedSubflowDefinition, SubflowResult, SubflowTraverserFactory } from '../types.js';
import { type ChildEnd, childTraversal, closeChild, openChild, pauseChild, recordChildFailure } from './mount/child.js';
import { fileResult, leaveMount, passOnBreak, resultOf } from './mount/exit.js';
import { mapInput, tellEntry } from './mount/input.js';
import { type MountedDefinition, enterMount } from './mount/mount.js';
import { mergeBack } from './mount/output.js';
import { stopSignalOf } from './stopSignal.js';
import type { BreakFlag } from './types.js';

export class SubflowExecutor<TOut = any, TScope = any> {
  constructor(
    private deps: HandlerDeps<TOut, TScope>,
    private traverserFactory: SubflowTraverserFactory<TOut, TScope>,
  ) {}

  /** Run the sub-flow that `node` mounts, and give its output: what its last stage returned. */
  async executeSubflow(
    node: StageNode<TOut, TScope>,
    parentContext: StageContext,
    breakFlag: BreakFlag,
    branchPath: string | undefined,
    subflowResultsMap: Map<string, SubflowResult>,
    parentTraversalContext?: TraversalContext,
    /** The definition a stage returned for this mount; absent for a mount the chart was built with. */
    returned?: ReturnedSubflowDefinition<TOut, TScope>,
  ): Promise<any> {
    const { deps } = this;
    // Read once, before any await and any callback of the app's: a later change of the parent's address, or a later use
    // of its frame, must not send this mount's records elsewhere.
    const frame = stageRunFrameFor(parentContext);
    const signal = stopSignalOf(parentContext, deps.signal);
    const { eager, settlement } = nativeMountPort.open(node, parentContext, frame, signal, !!deps.resume) ?? {};
    const definition = (eager ?? returned ?? deps.subflows?.[node.subflowId!]) as MountedDefinition | undefined;
    const componentRoot = declaredRunComponentRoot(definition?.root);
    const childFrame = deps.executionRuntime.runFrame?.mounted(componentRoot, frame?.origin);
    const componentFrame = componentRoot && childFrame;
    let componentEnd: ComponentEnd = { kind: 'failed' };
    let escaped: { readonly reason: unknown } | undefined;
    let cleanupFailure: { readonly reason: unknown } | undefined;
    let componentOutput: any;
    let confirmStop: (() => void) | undefined;
    try {
      if (componentFrame) {
        captureComponentControl(componentFrame);
        openComponentControl(componentFrame);
      }
      const mount = enterMount({
        deps,
        node,
        parent: parentContext,
        traversal: parentTraversalContext,
        definition,
        signal,
        frame,
        childFrame,
        settlement,
      });
      const input = mapInput(mount);
      if (!input) return undefined; // the mapper failed, and the mount kept its error
      tellEntry(mount, input.values);

      const child = openChild(mount, input);
      const traversal = childTraversal(mount, child, input, { definition: returned, eager });
      let end: ChildEnd<TOut, TScope> = { traverser: undefined, output: undefined, failure: undefined };
      try {
        const traverser = this.traverserFactory(traversal);
        end = { ...end, traverser };
        end = { ...end, output: await traverser.execute() };
      } catch (error: unknown) {
        if (isPauseSignal(error)) {
          pauseChild(mount, child, error);
          throw error;
        }
        end = { ...end, failure: { error } };
        recordChildFailure(mount, child, error);
      } finally {
        protectMountedComputations(child.runtime.executionHistory, child.parentLog);
      }
      closeChild(mount, child, end);
      // The results of the mounts inside, also after an error: a partial result helps to debug.
      if (end.traverser)
        for (const [key, value] of end.traverser.getSubflowResults()) subflowResultsMap.set(key, value);
      confirmStop = passOnBreak(mount, end, breakFlag);

      const ended = child.runtime.getSnapshot();
      const merged = mergeBack(mount, child, end, ended);
      fileResult(mount, child, resultOf(mount, child, ended, merged.handoff), subflowResultsMap);
      leaveMount(mount, child, end, merged.failure);
      if (!end.failure && !merged.failure) {
        componentEnd = { kind: 'completed' };
        componentOutput = end.output;
      }
    } catch (error) {
      escaped = { reason: error };
      componentEnd = { kind: isPauseSignal(error) ? 'paused' : 'failed' };
    } finally {
      if (componentFrame) {
        const pending = retireComponentControl(componentFrame, componentEnd);
        if (pending) {
          const failures = await pending;
          reportFinalizationFailures(this.deps.logger, 0, failures.count);
          if (componentEnd.kind !== 'paused') cleanupFailure = failures.first;
        }
      }
    }
    if (escaped) throw escaped.reason;
    if (cleanupFailure) throw cleanupFailure.reason;
    settlement?.settle(breakFlag.shouldBreak);
    confirmStop?.();
    return componentOutput;
  }
}
