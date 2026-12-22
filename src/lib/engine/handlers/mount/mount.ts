/**
 * mount — what one entry into a sub-flow knows from the start: who mounts what, where, and under which rules.
 *
 * WHY a record: the steps of a mount (map the input, open the child, merge back, leave) all ask the same questions.
 * They are answered once, here, before the first await. What the parent's frame says later, when it writes elsewhere or
 * is used again, must not change where this mount records.
 */
import type { ExplainCapture } from '../../../capture/explainCoverage.js';
import { type SubflowCapturePort, subflowCaptureFor } from '../../../capture/subflowCapability.js';
import type { NativeMountPort } from '../../../memory/nativeMountPort.js';
import { observeRedactionDisclosure } from '../../../memory/readAuthority/disclosure.js';
import type { RunFrame } from '../../../memory/RunFrame.js';
import type { RunPolicy } from '../../../memory/runPolicy.js';
import type { StageContext } from '../../../memory/StageContext.js';
import type { StageNode } from '../../graph/StageNode.js';
import type { TraversalContext } from '../../narrative/types.js';
import type { HandlerDeps, SubflowMountOptions } from '../../types.js';
import type { ResumeHop } from '../ResumeEntry.js';

/** What a mount runs: the definition its stage returned, else the registry's (by id). */
export interface MountedDefinition {
  readonly root?: StageNode;
  readonly buildTimeStructure?: unknown;
}

/** What `executeSubflow` reads off its arguments before anything of the app's runs. */
export interface MountCall<TOut = any, TScope = any> {
  readonly deps: HandlerDeps<TOut, TScope>;
  readonly node: StageNode<TOut, TScope>;
  /** The frame of the mount step itself, in the chart that holds the mount. */
  readonly parent: StageContext;
  readonly traversal: TraversalContext | undefined;
  readonly definition: MountedDefinition | undefined;
  /** What stops this mount: read once, so its settlement and its ending are judged by the same signal. */
  readonly signal: AbortSignal | undefined;
  readonly frame: RunFrame | undefined;
  readonly childFrame: RunFrame | undefined;
  readonly settlement: NonNullable<ReturnType<NativeMountPort['open']>>['settlement'];
}

export interface Mount<TOut = any, TScope = any> extends MountCall<TOut, TScope> {
  readonly options: SubflowMountOptions | undefined;
  readonly subflowId: string;
  readonly subflowName: string;
  /** The mount step's own runtimeStageId: its parent log's name for this child. */
  readonly runtimeStageId: string | undefined;
  /**
   * The resume's way back into a paused sub-flow: where its traversal starts (the next mount on the pause path, or the
   * paused stage's stand-in), its state when it paused, and the sibling pauses waiting in it. Taken ONCE: a later entry,
   * a loop passing the mount again, finds none and runs the real sub-flow from its real root, inputMapper and all.
   */
  readonly resume: ResumeHop<TOut, TScope> | undefined;
  /**
   * The run's policy (F5): the four dials, the redaction rule, the mirror flag. Held by reference, and the child's
   * runtime is built WITH it, so its seed and every later commit run under the same object. The child keeps a mirror of
   * its own exactly when the run does: its served state is the fold of its own scrubbed log, never a second scrub.
   */
  readonly policy: RunPolicy;
  readonly capture: SubflowCapturePort | undefined;
  readonly explanation: ExplainCapture | undefined;
  /** What the redaction rule disclosed when the mount was entered. */
  readonly entryDisclosure: string | undefined;
}

/** Enter the mount: say so, and answer what every later step asks. */
export function enterMount<TOut, TScope>(call: MountCall<TOut, TScope>): Mount<TOut, TScope> {
  const { deps, node, parent, traversal, frame } = call;
  const options = node.subflowMountOptions;
  if ((options?.inputMapper || options?.outputMapper) && (!frame || frame.origin.kind !== 'stage')) {
    throw new TypeError('[footprint] Native mapper requires a captured parent stage frame');
  }
  const subflowId = node.subflowId!;
  const subflowName = node.subflowName ?? node.name;
  parent.addFlowDebugMessage('subflow', `Entering ${subflowName} subflow`, { targetStage: subflowId });
  const policy = parent.getPolicy();
  return {
    ...call,
    options,
    subflowId,
    subflowName,
    runtimeStageId: traversal?.runtimeStageId,
    resume: deps.resume?.enterSubflow(subflowId),
    policy,
    capture: subflowCaptureFor(policy),
    explanation: parent.capture?.explanation,
    entryDisclosure: observeRedactionDisclosure(policy.redaction),
  };
}
