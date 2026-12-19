import type { ReadSourceRecord, ReadSourceSnapshot } from 'foottrace/write';

import type { CaptureChannelStatus, NativeCaptureNote } from './nativeCoverage.js';
import { redactSourceOwnership, SourceOwnershipCollector } from './sourceOwnership.js';
import type { SourceOwnershipWitness } from './sourceOwnershipFormat.js';

/** Engine coverage only. Source descriptors and their codec belong to foottrace/write. */
export const SOURCE_LIMITATIONS = Object.freeze([
  'privacy-active',
  'identity-unavailable',
  'untracked-read',
  'custom-scope',
  'child-source-ownership',
  'source-address-unsupported',
  'resumed-source-ownership',
  'sink-source-unsupported',
  'source-history-not-included',
  'source-capture-failed',
  'redacted-source-export',
] as const);
export type SourceLimitation = (typeof SOURCE_LIMITATIONS)[number];

/** Packet 3 is an in-memory observation, not a stored-history acknowledgement. */
interface EngineReadSourcesBase {
  readonly runId: string;
  readonly persistence: 'memory-only';
  readonly commits: { readonly from: number; readonly to: number };
  readonly status: CaptureChannelStatus;
  readonly limitations: readonly SourceLimitation[];
  /** Absent means unknown ownership, never an observed-empty book. */
  readonly record?: ReadSourceSnapshot;
}
/** Legacy observations remain readable; only v2 contains independently collected ownership. */
export type EngineReadSources = EngineReadSourcesBase &
  (
    | { readonly version: 1; readonly ownership?: never }
    | { readonly version: 2; readonly ownership: SourceOwnershipWitness }
  );

/** A new discriminant prevents strict v1 readers from accepting new completeness claims. */
export interface NativeReadCaptureNote extends Omit<NativeCaptureNote, 'version' | 'channels'> {
  readonly version: 2;
  readonly channels: Omit<NativeCaptureNote['channels'], 'readSources'> & {
    readonly readSources: CaptureChannelStatus;
  };
}
export type NativeCaptureObservation = NativeCaptureNote | NativeReadCaptureNote;

/** One owner per runtime/leg; propagated only to frames in that log. Never reads values or scans commits. */
export class EngineReadSourceCapture {
  readonly ownership?: SourceOwnershipCollector;
  private readonly gaps = new Set<SourceLimitation>();
  private sealed?: EngineReadSources;
  private retired = false;
  private declare previous?: readonly EngineReadSources[];

  /** A sealed pause cut can continue only through the writer that owned the
   * original heap and log. Never seed a new book from a reconstructed state.
   * Preserve at most eight adjacent segments and never skip a failed one. */
  continueDerivations(runId: string, from: number): EngineReadSourceCapture | undefined {
    const cut = this.sealed;
    const previous = this.previous ?? [];
    if (
      !this.book ||
      !cut ||
      cut.version !== 2 ||
      cut.status !== 'captured' ||
      cut.ownership.status !== 'captured' ||
      cut.commits.to !== from ||
      cut.commits.from !== this.from ||
      cut.record?.segment !== previous.length + 1 ||
      previous.length >= 7 ||
      runId === cut.runId ||
      previous.some((segment) => segment.runId === runId)
    )
      return;
    const port = this.book as ReadSourceRecord & { continueSegment?(): ReadSourceRecord | undefined };
    const next = port.continueSegment?.();
    if (!next || next.log !== this.book.log) return;
    const active = new EngineReadSourceCapture(runId, next, undefined, from);
    active.previous = Object.freeze([...previous, cut]);
    return active;
  }

  /** Ordinary read-source consumers only understand a single unbroken
   * observation. Never pass them a suffix as a complete root book. */
  derivationSegments(): readonly EngineReadSources[] | undefined {
    return this.previous && this.sealed ? Object.freeze([...this.previous, this.sealed]) : undefined;
  }

  get observing(): boolean {
    return this.book !== undefined;
  }

  /** Continuations are private to computation readers. Do not add read
   * counters to an ordinary resumed stage with unknown legacy ownership. */
  get servingCounts(): boolean {
    return this.observing && !this.previous;
  }

  get active(): boolean {
    return this.observing && !this.retired;
  }

  constructor(
    readonly runId: string,
    private readonly book?: ReadSourceRecord,
    gap?: SourceLimitation,
    readonly from = 0,
  ) {
    if (gap) this.gaps.add(gap);
    if (book?.log.address) this.ownership = new SourceOwnershipCollector(runId, book.log.address, from);
  }

  limit(gap: SourceLimitation): void {
    if (!this.sealed) this.gaps.add(gap);
  }

  retire(): void {
    this.retired = true;
    this.book?.retire();
  }

  seal(to: number): void {
    if (this.sealed) return;
    this.sealed = this.observation(to);
    this.retire();
  }

  snapshot(to: number, redact = false): EngineReadSources {
    if (redact) return redactReadSources(this.snapshot(to));
    if (this.previous)
      return Object.freeze({
        version: 1,
        runId: this.runId,
        persistence: 'memory-only',
        commits: Object.freeze({ from: this.from, to }),
        status: 'unknown',
        limitations: Object.freeze(['resumed-source-ownership' as const]),
      });
    return this.sealed ?? this.observation(to);
  }

  private observation(to: number): EngineReadSources {
    const gaps = new Set(this.gaps);
    const record = this.book?.snapshot();
    const status = readSourceStatus(record, gaps.size);
    return Object.freeze({
      ...(record && this.ownership
        ? { version: 2 as const, ownership: this.ownership.snapshot(to, record.segment) }
        : { version: 1 as const }),
      runId: this.runId,
      persistence: 'memory-only',
      commits: Object.freeze({ from: this.from, to }),
      status,
      limitations: Object.freeze([...gaps]),
      ...(record && { record }),
    });
  }
}

/** Keep the v1 producer unchanged. Only explicitly enabled source observations acquire v2. */
export function withReadSources(note: NativeCaptureNote, sources: EngineReadSources): NativeReadCaptureNote {
  return Object.freeze({
    ...note,
    version: 2,
    channels: Object.freeze({ ...note.channels, readSources: sources.status }),
    limitations: Object.freeze(note.limitations.filter((gap) => gap !== 'read-sources-not-collected')),
  });
}

/** One status rule shared by native observations and stored admission; storage cannot upgrade coverage. */
export function readSourceStatus(record: ReadSourceSnapshot | undefined, limitations: number): CaptureChannelStatus {
  return !record
    ? 'unknown'
    : record.status === 'failed'
    ? 'failed'
    : record.status !== 'captured' || limitations > 0
    ? 'partial'
    : 'captured';
}

/** Redacted exports withhold every reference, including those captured before a later privacy mark. */
export function redactReadSources(source: EngineReadSources): EngineReadSources {
  return Object.freeze({
    ...(source.version === 2
      ? { version: 2 as const, ownership: redactSourceOwnership(source.ownership) }
      : { version: 1 as const }),
    runId: source.runId,
    persistence: source.persistence,
    commits: source.commits,
    status: 'unknown',
    limitations: Object.freeze([...new Set([...source.limitations, 'redacted-source-export' as const])]),
  });
}
