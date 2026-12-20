/**
 * RunPolicy — what a run retains, encodes and scrubs, as ONE immutable object (F5).
 *
 * WHY. A run carries settings that every stage frame must agree on: its observability
 * dials, the redaction rule, and whether a redacted mirror is kept. Until 9.34.0 each one was
 * copied field by field down three separate paths — `ExecutionRuntime.use*` on the root,
 * `StageContext.createNext`/`createChild` (six assignments each), and a duck-typed push per
 * dial in `SubflowExecutor` — so a new dial meant six edits, and a missed one ran a subflow
 * on the default silently. Now the executor builds ONE policy per run (and per resume), the
 * runtime installs it on its root frame, and every frame holds it BY REFERENCE: a child, a
 * continuation and a subflow's root (its seed frame included) all point at the same object.
 * The borrowed idea is Go's `context.Context` / OpenTelemetry's `Context`: an immutable value
 * handed down, never copied apart.
 *
 * ADDING A DIAL is two files: a field + its default here ({@link RunDials},
 * {@link DIAL_DEFAULTS}), and the frame code that reads `policy.<dial>` (`StageContext`). The
 * executor's options inherit {@link RunDials}, picks them with {@link pickDials}, and every
 * propagation path carries the whole object — none of them names a dial.
 *
 * ```ts
 * const policy = runPolicy({ commitValues: 'delta' }, rule, true);
 * policy.readTracking; // 'full' — an absent dial is its default
 * Object.isFrozen(policy); // true — a frame can never edit what its siblings share
 * ```
 *
 * The RULE inside is shared too, and is itself stateful by design (per-call `setValue(k, v,
 * true)` marks a key on it for the rest of the run); the policy freezes which rule, not the
 * rule's marks. The mirror STORE is not policy — each runtime (a subflow has its own) keeps
 * its own store when `mirror` is set.
 */

import type { CommitValuesMode } from 'foottrace';
import { type ReadSourceLimits, type WriteProvenanceMode, RecordFrame } from 'foottrace/write';

import { inheritSubflowCapture } from '../capture/subflowCapability.js';
import type { ReadTrackingMode, WriteTrackingMode } from './frameTypes.js';
import { isMintedPolicy, mintPolicy } from './readAuthority.js';
import type { RedactionRule } from './redaction.js';

/**
 * The observability dials as an executor takes them — every field optional, an absent
 * one is its default. `FlowChartExecutorOptions` extends this interface.
 */
export interface RunDials {
  /**
   * Record value-free child-state reads of outputMapper and their parent writes.
   * Default false. The mapper's child-state argument becomes an observed view;
   * spread it before structuredClone. Existing read/value retention is independent.
   */
  captureOutputHandoff?: boolean;
  /**
   * Observe own data-member reads through built-in TypedScope object/array proxies.
   * Default false: only top-level property reads are tracked. True adds canonical
   * nested paths to the existing read prefix, including per-write `readKeys`
   * under `writeProvenance: 'reads-prefix'`. Container reads remain recorded.
   * Undefined members, accessors, raw values/method results, probes and captured stale handles do not
   * gain nested evidence. Read retention/redaction policies still apply; this
   * does not expand the separate scalar-only `readSources` contract. The mode is
   * fixed within a runtime log, including same-executor resume.
   */
  nestedReadTracking?: boolean;
  /** Native, bounded scalar read-source occurrences (#113). Default false; memory-only in packet 3. */
  readSources?: boolean | { readonly limits: Partial<ReadSourceLimits> };
  /**
   * Keep evidence of final sets whose values did not change, including the
   * operands of eligible derive() calls. Default false. Requires readSources,
   * writeProvenance: 'reads-prefix' and a foottrace writer with evaluation support.
   * Private commit bundles carry unchangedSets separately from replay patches.
   * A null collection means coverage was unavailable. Redacted snapshots omit it.
   */
  captureEvaluations?: boolean;
  /**
   * Policy for `StageSnapshot.stageReads` (#14). Default `'full'` — a
   * tracked read keeps a `structuredClone` of the value in the stage's read
   * view (what lens/agentfootprint snapshots show). The clone is taken once
   * for each object a key holds, not at every read (`keptReads.ts`); a key
   * the stage itself has written is cloned at every read from then on.
   * `'summary'` records a cheap type/size/preview marker in its place; `'off'`
   * records nothing — no clone cost at all (reads of large values become
   * ~free). Narrative and `ScopeRecorder.onRead` are identical in every mode.
   * Caveat: under `'off'` a stage's snapshot is indistinguishable from one
   * that read nothing — auditing consumers that need "did it read?" without
   * the value cost should prefer `'summary'`.
   * Equivalent to calling `executor.setReadTracking(mode)` before `run()`.
   */
  readTracking?: ReadTrackingMode;

  /**
   * Policy for `StageSnapshot.stageWrites` (#13c-A) — the sibling of
   * {@link readTracking}; the two dials are independent. Default `'full'` —
   * every tracked write `structuredClone`s the value into the stage's write
   * view (the historical behavior). `'summary'` records a cheap
   * `WriteSummaryMarker` (type/size/preview) per write; `'off'` records
   * nothing — `stageWrites` is absent from the snapshot.
   *
   * Observable consequences — what the policy DOES govern:
   * - `StageSnapshot.stageWrites` (markers under `'summary'`, absent under
   *   `'off'`).
   * - The commit observer payload: `ScopeRecorder.onCommit(mutations)`
   *   receives the retained `_stageWrites` entries, so it carries the same
   *   markers under `'summary'` and an empty mutations bag under `'off'` —
   *   deferred/observer consumers see exactly what retention stored.
   *
   * What it does NOT govern:
   * - The writes themselves: shared state, the transaction buffer, and the
   *   COMMIT LOG are identical in every mode (commitLog values keep their
   *   full payloads — the lossless linear-cost fix for those is the
   *   {@link commitValues} dial, #13c-B).
   * - Per-op `ScopeRecorder.onWrite` events — they fire with live values
   *   regardless (delivery tier, RFC-001's concern), so narrative output is
   *   identical in every mode.
   * - Redaction: a policy/per-call-redacted write stores `'[REDACTED]'`
   *   under `'full'` AND `'summary'` (redaction takes precedence over the
   *   dial; a marker would leak size/preview), and nothing under `'off'`.
   *
   * Caveat: under `'off'` a stage's SNAPSHOT is indistinguishable from one
   * that wrote nothing — but unlike `readTracking: 'off'`, the commit log
   * still records every net change, so "did it write?" stays answerable.
   * Equivalent to calling `executor.setWriteTracking(mode)` before `run()`.
   */
  writeTracking?: WriteTrackingMode;

  /**
   * Encoding policy for COMMIT LOG values (#13c-B) — the third dial of the
   * family, and unlike its siblings it is **lossless in both modes** (it
   * changes the log's encoding, never its information).
   *
   * - `'full'` (default) — every surviving `set` path stores the full final
   *   value; byte-identical to the historical behavior.
   * - `'delta'` — array net-changes that are "base plus a tail" commit as an
   *   `append` trace verb storing ONLY the tail (the growing-history commit
   *   log becomes linear instead of O(N²) retained); `deleteValue()` commits
   *   as a real `delete` verb (replay removes the key instead of leaving
   *   `key: undefined`); bundles carry exactly ONE trace entry per surviving
   *   path. Replay (the one verb law — live state, `materialise()`, the
   *   redacted mirror, `stateAt`) reconstructs every step's full state
   *   exactly.
   *
   * Consumers that read `bundle.overwrite[key]` as "the full value written"
   * must switch to `commitValueAt(commitLog, idx, key)` from
   * `foottrace` — under `'delta'` that value is verb-qualified (an
   * `append` bundle holds only the tail). Path-tier consumers
   * (`findLastWriter`, `causalChain`, narrative, lens highlights) are
   * unaffected. The active mode is surfaced as
   * `getSnapshot().commitValues`.
   *
   * Honest cost note: append detection is new wall work — an O(|base array|)
   * structural prefix compare per array-set path per commit. On a hit the
   * commit gets cheaper in both wall and heap; on a miss (prefix diverges)
   * it pays compare + full clone. `'full'` pays zero.
   * Equivalent to calling `executor.setCommitValues(mode)` before `run()`.
   */
  commitValues?: CommitValuesMode;

  /**
   * Per-write read provenance (#P1) — the fourth dial of the family. Default
   * `'off'`: zero cost, byte-identical commit logs. `'reads-prefix'`: every
   * committed `TraceEntry` carries `readKeys` — the keys tracked-read BEFORE
   * that write — enabling per-write causal attribution (`causalChain`'s
   * `edgeAttribution: 'per-write'` and variable slices). Cost: one small
   * array copy per write. Snapshot discriminant:
   * `getSnapshot().writeProvenance`.
   */
  writeProvenance?: WriteProvenanceMode;
}

/** The factory resolves every dial. Existing advanced callers may supply a policy without evaluation capture. */
export interface RunPolicy extends Readonly<Required<Omit<RunDials, 'captureEvaluations'>>> {
  readonly captureEvaluations?: boolean;
  /** The run's redaction rule — the ONE owner of the verdict (`redaction.ts`). Absent on bare frames. */
  readonly redaction?: RedactionRule;
  /** Keep a redacted mirror of the heap (a run with a redaction policy). Each runtime owns its own store. */
  readonly mirror: boolean;
}

/** Each dial's default — the value a run gets when the option is absent. The dial list IS these keys. */
export const DIAL_DEFAULTS: Readonly<Required<RunDials>> = Object.freeze({
  captureOutputHandoff: false,
  nestedReadTracking: false,
  readSources: false,
  captureEvaluations: false,
  readTracking: 'full',
  writeTracking: 'full',
  commitValues: 'full',
  writeProvenance: 'off',
});

const DIAL_NAMES = Object.keys(DIAL_DEFAULTS) as Array<keyof RunDials>;

/** Every default, no rule, no mirror — what a bare frame (a unit test's `new StageContext`) runs under. */
export const DEFAULT_RUN_POLICY: RunPolicy = mintPolicy(Object.freeze({ ...DIAL_DEFAULTS, mirror: false }));

/** Build a run's policy: absent dials take their default; the result is frozen. */
export function runPolicy(dials: RunDials = {}, redaction?: RedactionRule, mirror = false): RunPolicy {
  return mintPolicy(resolvePolicy(dials, { redaction, mirror }));
}

/** Native policies are frozen. Snapshot only known fields of a structural input without granting it native authority. */
export function installedPolicy(policy: RunPolicy): RunPolicy {
  return isMintedPolicy(policy) ? policy : resolvePolicy(policy, policy);
}

function resolvePolicy(dials: RunDials, { redaction, mirror }: Pick<RunPolicy, 'redaction' | 'mirror'>): RunPolicy {
  return Object.freeze({ ...DIAL_DEFAULTS, ...pickDials(dials, false), mirror, ...(redaction && { redaction }) });
}

/** Capture options must be own data, including when the object inherits unrelated defaults. */
function dataOption(options: object, name: string) {
  const field = Object.getOwnPropertyDescriptor(options, name);
  if (field && !Object.hasOwn(field, 'value')) throw new TypeError(name + ' must be plain data');
  return field?.value;
}

export function captureFlag(options: object, name: string): boolean | undefined {
  return booleanSetting(name, dataOption(options, name));
}

export function booleanSetting(name: string, value: unknown): boolean | undefined {
  if (value !== undefined && typeof value !== 'boolean') throw new TypeError(name + ' must be a boolean');
  return value;
}

function settingsObject(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readSourceOption(options: RunDials): RunDials['readSources'] {
  const source = dataOption(options, 'readSources');
  if (source !== undefined && typeof source !== 'boolean') {
    const limits = settingsObject(source) ? Object.getOwnPropertyDescriptor(source, 'limits') : undefined;
    if (!limits || !Object.hasOwn(limits, 'value') || !settingsObject(limits.value))
      throw new TypeError('readSources must be a boolean or an object with limits');
    // Capture a plain immutable settings snapshot; no app getter runs and later edits cannot resize a run.
    const copied: Record<string, number> = Object.create(null);
    const fields: readonly (keyof ReadSourceLimits)[] = [
      'maxOccurrences',
      'maxPerExecution',
      'maxBytes',
      'maxOrigins',
      'maxStaging',
    ];
    for (const key of fields) {
      const limit = Object.getOwnPropertyDescriptor(limits.value, key);
      if (!limit) continue;
      if (!Object.hasOwn(limit, 'value')) throw new TypeError('readSources limits must be plain values');
      copied[key] = limit.value;
    }
    return Object.freeze({ limits: Object.freeze(copied) });
  }
  return source;
}

/** Apply the same admission to advanced policies and executor options before the writer sees either. */
export function pickDials(source: RunDials, executor = true): RunDials {
  const evaluations = captureFlag(source, 'captureEvaluations');
  // Only the values admitted in this pass can satisfy the prerequisites below.
  const dials: Record<string, unknown> = Object.create(null);
  for (const name of DIAL_NAMES) {
    let value: unknown;
    if (name === 'captureEvaluations') value = evaluations;
    else if (name === 'readSources' && (executor || evaluations)) value = readSourceOption(source);
    else if (evaluations && name === 'writeProvenance') value = dataOption(source, name);
    else value = source[name];
    if (value !== undefined) dials[name] = value;
  }
  if (evaluations) {
    if (!dials.readSources || dials.writeProvenance !== 'reads-prefix')
      throw new TypeError("captureEvaluations requires readSources and writeProvenance: 'reads-prefix'");
    if (dataOption(RecordFrame, 'supportsEvaluations') !== true)
      throw new TypeError('captureEvaluations requires a foottrace writer with evaluation support');
  }
  return dials as RunDials;
}

/** The same policy under another rule — a NEW frozen object; the old one is never edited. */
export function withRedaction(policy: RunPolicy, redaction: RedactionRule): RunPolicy {
  return derivePolicy(policy, { redaction });
}

/**
 * The same policy with some settings changed — a NEW frozen object; the old one is never
 * edited. A frame or runtime changes a setting by swapping in a derived policy (`usePolicy`), so
 * no mutable dial field exists anywhere.
 */
export function derivePolicy(policy: RunPolicy, patch: Partial<RunPolicy>): RunPolicy {
  return mintPolicy(inheritSubflowCapture(policy, Object.freeze({ ...policy, ...patch })));
}
