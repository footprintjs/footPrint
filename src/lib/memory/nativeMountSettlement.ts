/** Private native mount evidence. The writer proves a swap; the mount owner decides whether it yielded. */
import { RecordFrame } from 'foottrace/write';

import { detachedMapperPreparation } from './detachedMapperPreparation.js';
import { type MapperPreparation, type MountStamp, installNativeMountPort } from './nativeMountPort.js';
import { type RunFrame, stageRunFrameFor } from './RunFrame.js';
import type { StageContext } from './StageContext.js';

type Landing = { readonly kind: 'landed'; readonly generation: symbol } | { readonly kind: 'unlanded' };

interface ObservedWriter extends RecordFrame {
  observeCommit(): {
    commit(stamp: MountStamp): void;
    take(): Landing | undefined;
    dispose(): void;
  };
}

export function canObserveMountWriter(record: RecordFrame): record is ObservedWriter {
  return typeof (record as Partial<ObservedWriter>).observeCommit === 'function';
}

const registered = new WeakSet<object>();
const active = new WeakMap<StageContext, NativeMountSettlement>();
const writing = new WeakMap<StageContext, NativeMountSettlement>();
let pendingWrites = 0;

/** Bind only the next commit of this frame for the duration of the native call. */
function commitNativeMount(context: StageContext, settlement: NativeMountSettlement): void {
  if (writing.has(context)) throw new TypeError('Native mount is already committing');
  writing.set(context, settlement);
  pendingWrites++;
  try {
    context.commit();
  } finally {
    if (writing.delete(context)) pendingWrites--;
  }
}

/** Consume the override before calling the writer, which can re-enter. */
function takeNativeMountCommit(context: StageContext): NativeMountSettlement | undefined {
  if (pendingWrites === 0) return undefined;
  const settlement = writing.get(context);
  if (settlement) {
    writing.delete(context);
    pendingWrites--;
  }
  return settlement;
}

/** Declare the already qualified mapper internally. Pair validation and registration policy are separate. */
export function registerNativeMountSettlement(mapper: object): void {
  registered.add(mapper);
  installNativeMountPort(settlementPort);
}

const settlementPort: Parameters<typeof installNativeMountPort>[0] = {
  open(node, context, frame, signal) {
    if (!usesNativeMountSettlement(node.subflowMountOptions?.outputMapper)) return undefined;
    if (!canObserveMountWriter(RecordFrame.prototype)) throw new TypeError('Native mount writer unavailable');
    return openNativeMountSettlement(context, frame, signal);
  },
  writer(context, record) {
    const mount = takeNativeMountCommit(context);
    return mount ? { commit: (stamp) => mount.write(record, stamp) } : undefined;
  },
  admit(node, context, signal) {
    if (!usesNativeMountSettlement(node.subflowMountOptions?.outputMapper)) return;
    if (signal?.aborted) {
      const reason = signal.reason;
      throw reason instanceof Error ? reason : new Error(reason ?? 'Aborted');
    }
    if (!admitNativeMountParent(context)) throw new TypeError('Native mount has no admitted parent settlement');
  },
};

function usesNativeMountSettlement(mapper: object | undefined): boolean {
  return mapper !== undefined && registered.has(mapper);
}

function openNativeMountSettlement(
  context: StageContext,
  frame: RunFrame | undefined,
  signal: AbortSignal | undefined,
): NativeMountSettlement {
  const occurrence = context.runtimeStageId;
  if (frame?.origin.kind !== 'stage' || frame.retired || frame.origin.runtimeStageId !== occurrence) {
    throw new TypeError('Native mount writer unavailable');
  }
  const previous = active.get(context);
  if (previous?.alreadyLanded(frame, occurrence)) throw new TypeError('Native mount already landed');
  const settlement = new NativeMountSettlement(context, frame, occurrence, signal);
  active.set(context, settlement);
  return settlement;
}

/** The immediate native parent handoff consumes the matching mount's one available admission. */
export function admitNativeMountParent(context: StageContext): boolean {
  const frame = stageRunFrameFor(context);
  return frame !== undefined && active.get(context)?.take(frame, context.runtimeStageId) !== undefined;
}

export class NativeMountSettlement {
  #landing: { generation: symbol; address: readonly string[]; record: RecordFrame } | undefined;
  #yielded = false;
  #claimed = false;

  constructor(
    private readonly context: StageContext,
    private readonly parent: RunFrame,
    private readonly occurrence: string,
    private readonly signal: AbortSignal | undefined,
  ) {}

  get preparation(): MapperPreparation {
    return detachedMapperPreparation(this.context);
  }

  private matches(frame: RunFrame, occurrence: string): boolean {
    return (
      frame.runtime === this.parent.runtime && frame.legKey === this.parent.legKey && occurrence === this.occurrence
    );
  }

  alreadyLanded(frame: RunFrame, occurrence: string): boolean {
    return this.#landing !== undefined && this.matches(frame, occurrence);
  }

  commit(): void {
    commitNativeMount(this.context, this);
  }

  childSettled(child: { getBreakState(): { shouldBreak: boolean } } | undefined): boolean {
    return child !== undefined && !child.getBreakState().shouldBreak;
  }

  write(record: RecordFrame, stamp: MountStamp): void {
    if (this.#yielded || this.#landing || !canObserveMountWriter(record)) {
      throw new TypeError('Native mount writer unavailable for this commit');
    }
    const address = [...record.address];
    const observation = record.observeCommit();
    try {
      observation.commit(stamp);
    } finally {
      const landing = observation.take();
      observation.dispose();
      if (landing?.kind === 'landed') this.#landing = { generation: landing.generation, address, record };
    }
  }

  settle(stopped: boolean): void {
    this.#yielded = !stopped && this.signal?.aborted !== true;
  }

  take(frame: RunFrame, occurrence: string): symbol | undefined {
    const landing = this.#landing;
    if (
      !this.#yielded ||
      this.#claimed ||
      frame.retired ||
      this.signal?.aborted ||
      !landing ||
      !this.matches(frame, occurrence)
    )
      return undefined;
    const currentAddress = landing.record.address;
    if (
      currentAddress.length !== landing.address.length ||
      landing.address.some((segment, index) => segment !== currentAddress[index])
    )
      return undefined;
    this.#claimed = true;
    return landing.generation;
  }
}
