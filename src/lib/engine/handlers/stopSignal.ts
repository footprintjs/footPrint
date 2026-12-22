/**
 * stopSignal — what stops the work under a frame, and how a fail-fast fan-out stops its branches.
 *
 * The run has ONE stop of its own (its signal: a cancellation, or the deadline). A fail-fast fan-out adds a second,
 * for its branches only: the first branch to fail decides the fan-out, so nothing its siblings still do can matter.
 * They stop the way a cancelled run stops — a stage that is waiting ends at once, no new stage starts, a later write
 * is refused — and the fan-out waits for each of them to END before it rejects. So a run that has failed is over:
 * its state no longer changes, and its record is closed after its last commit.
 *
 * The fan-out's stop belongs to the BRANCH: the branch's frames carry it (`StageContext.stopSignal`, inherited by
 * every frame below, a mounted subflow's included), and {@link stopSignalOf} is how the engine asks.
 */
import { anySignal } from '../../attempt/anySignal.js';
import type { StageContext } from '../../memory/StageContext.js';

/**
 * Why a branch was stopped. It names the branch that failed and never carries its error: that error is reported
 * once, by the stage that threw it, under the run's redaction.
 */
class BranchStoppedError extends Error {
  constructor(failedBranch: string) {
    super(`Stopped: parallel branch '${failedBranch}' failed, and this fan-out is failFast`);
    this.name = 'BranchStoppedError';
  }
}

/** One fail-fast fan-out's stop. */
export interface SiblingStop {
  /** What the branches run under: aborts with the outer signal, or on {@link stop}. */
  readonly signal: AbortSignal;
  /** This branch failed: stop the others. */
  stop(failedBranch: string): void;
  /** Every branch has ended: let go of the outer signal. */
  release(): void;
}

/** A stop for one fan-out, inside whatever already stops it (`outer`: an enclosing fan-out's stop, or the run's). */
export function siblingStop(outer: AbortSignal | undefined): SiblingStop {
  const own = new AbortController();
  const composed = anySignal([outer, own.signal]);
  return {
    signal: composed.signal,
    stop: (failedBranch) => own.abort(new BranchStoppedError(failedBranch)),
    release: composed.dispose,
  };
}

/** The signal that stops work on `context`: its fan-out's (which follows the run's too), else the run's. */
export function stopSignalOf(context: StageContext, run: AbortSignal | undefined): AbortSignal | undefined {
  return context.stopSignal ?? run;
}

/** What a stopped stage fails with: the signal's own reason, as an `Error`. */
export function stopReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(signal.reason ?? 'Aborted');
}

/** Refuse to go on once `signal` has aborted. */
export function refuseStopped(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw stopReason(signal);
}

/** Refuse to go on in a branch whose sibling failed. A cancelled run is not that, and passes. */
export function refuseFailedFanOut(signal: AbortSignal | undefined): void {
  if (signal?.reason instanceof BranchStoppedError) throw signal.reason;
}
