import type { StageNode } from '../engine/graph/StageNode.js';
import type { BreakFlag } from '../engine/handlers/types.js';
import { type StopCallback, installNativeStopPort } from '../engine/nativeStopPort.js';
import { canonicalRunComponentRoot } from '../memory/RunComponent.js';
import type { RunFrame } from '../memory/RunFrame.js';
import type { StageContext } from '../memory/StageContext.js';
import type { OwnedRun } from './RunLifecycle.js';

interface Owner {
  readonly leg: object;
  open(registering?: boolean): boolean;
}

interface Attempt {
  readonly frame: RunFrame;
  readonly context: StageContext;
  readonly ordinal: number;
  committed: boolean;
}

interface Request {
  readonly root: object;
  readonly mount: object;
  readonly stage: object;
  readonly execute: object;
  frame?: RunFrame;
  active?(): boolean;
  propagated?: StopIdentity;
  ready?: StopIdentity;
}

interface StopIdentity {
  readonly mount: RunFrame;
  readonly attempt: Attempt;
}

const owners = new WeakMap<object, Owner>();
const requests = new WeakMap<object, Request>();
const flags = new WeakMap<StopCallback, BreakFlag>();
const topFlags = new WeakMap<object, BreakFlag>();
const stageNodes = new WeakMap<RunFrame, object>();
const childRoots = new WeakMap<object, object>();
const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted')?.get;
const pending = new WeakMap<StageContext, Attempt>();
const origins = new WeakMap<BreakFlag, Attempt>();

function requestFor(frame: RunFrame): Request | undefined {
  const request = requests.get(frame.legKey);
  return request?.active?.() ? request : undefined;
}

installNativeStopPort({
  owner(run, leg, open) {
    owners.set(run, { leg, open });
  },
  begin(frame, root, signal, sources) {
    const request = requests.get(frame.legKey);
    if (!request || request.root !== canonicalRunComponentRoot(root)) return;
    request.frame = frame;
    request.active = () => {
      if (!aborted) return false;
      try {
        return !(signal && aborted.call(signal)) && !sources.some((source) => aborted.call(source));
      } catch {
        return false;
      }
    };
  },
  complete(frame) {
    if (!frame) return;
    const request = requestFor(frame);
    if (request?.frame === frame) request.ready = request.propagated;
  },
  bind(callback, flag) {
    flags.set(callback, flag);
  },
  stage(frame, node) {
    if (requests.has(frame.legKey)) stageNodes.set(frame, node);
  },
  child(frame, source, nativeRoot) {
    if (frame && source && requests.has(frame.legKey)) childRoots.set(nativeRoot, canonicalRunComponentRoot(source));
  },
  top(frame, flag) {
    if (frame && requests.has(frame.legKey)) topFlags.set(frame.runtime, flag);
  },
  attempt(frame, stage, execute, context, ordinal, callback) {
    const request = requestFor(frame);
    const flag = flags.get(callback);
    if (
      !request ||
      !flag ||
      request.execute !== execute ||
      request.stage !== (childRoots.get(stage) ?? canonicalRunComponentRoot(stage))
    )
      return undefined;
    const invocation: Attempt = { frame, context, ordinal, committed: false };
    pending.set(context, invocation);
    return (reason) => {
      // Only the first transition can acquire an origin. A later reason still follows the normal break path.
      if (!flag.shouldBreak && !frame.retired && context.declaredInvocationOpen && pending.get(context) === invocation)
        origins.set(flag, invocation);
      callback(reason);
    };
  },
  commit(frame, context) {
    const attempt = pending.get(context);
    if (attempt?.frame === frame) attempt.committed = true;
  },
  propagate(parent, child, outer) {
    if (!parent || !child || outer.shouldBreak || topFlags.get(parent.runtime) !== outer) return undefined;
    const request = requestFor(child);
    const flag = topFlags.get(child.runtime);
    if (!flag?.shouldBreak) return undefined;
    const attempt = origins.get(flag);
    const mount = stageNodes.get(parent);
    if (
      !request ||
      request.frame?.runtime !== parent.runtime ||
      !mount ||
      request.mount !== canonicalRunComponentRoot(mount) ||
      !attempt?.committed ||
      attempt.frame.runtime !== child.runtime ||
      attempt.frame.legKey !== parent.legKey
    )
      return undefined;
    // Only the actual parent exit and joined cleanup can call this completion.
    return () => {
      request.propagated = { mount: parent, attempt };
    };
  },
});

export interface DirectStopWitness {
  readonly attempt: number;
  readonly stageOccurrence: string;
  readonly mountOccurrence: string;
}

/** Private local trial. The expected root, mount and stopping stage are native authored objects. */
export function watchDirectStop(
  run: OwnedRun,
  root: object,
  mount: object,
  stage: StageNode,
): { take(run: OwnedRun): DirectStopWitness | undefined } {
  const owner = owners.get(run);
  if (!owner?.open(true) || requests.has(owner.leg))
    throw new TypeError('Direct stop requires an open native owner before execution');
  const execute = stage.fn;
  const request: Request = {
    root: canonicalRunComponentRoot(root),
    mount: canonicalRunComponentRoot(mount),
    stage: canonicalRunComponentRoot(stage),
    execute: execute ?? {},
  };
  requests.set(owner.leg, request);
  return Object.freeze({
    take(current: OwnedRun) {
      const stop = request.ready;
      if (current !== run || !owner.open() || !request.active?.() || !stop) return undefined;
      request.ready = undefined;
      const origin = stop.attempt.frame.origin;
      const mountOrigin = stop.mount.origin;
      if (origin.kind !== 'stage' || mountOrigin.kind !== 'stage') return undefined;
      return Object.freeze({
        attempt: stop.attempt.ordinal,
        stageOccurrence: origin.runtimeStageId,
        mountOccurrence: mountOrigin.runtimeStageId,
      });
    },
  });
}
