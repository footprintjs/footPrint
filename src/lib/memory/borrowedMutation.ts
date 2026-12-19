/**
 * The refusal text for a write that reached a frame AFTER its stage committed.
 * A scope, and every proxy read out of it, is bound to the stage it was handed
 * to; kept past that stage's commit it has no frame to land in, so the write
 * would sit in a buffer nothing ever commits — no trace row, state unchanged.
 * The throw surfaces in the stage that made the write (the engine's error
 * path names it); this text names the stage the handle came from.
 */
export function deadFrameMessage(stageName: string, runtimeStageId: string | undefined, key: string): string {
  const from = runtimeStageId ? `"${stageName}" (${runtimeStageId})` : `"${stageName}"`;
  return (
    `[footprint] Stage ${from} has already committed — its scope is dead, and a write to \`${key}\` ` +
    'just reached it from a later stage (this error is raised in that stage). A scope, and anything read ' +
    'out of it (`scope.k`, `scope.k.arr[0]`), belongs to the stage it was handed to; held past that ' +
    "stage's commit it has no frame to land in, so the write would vanish with no trace row. " +
    "Read the key again through the CURRENT stage's scope and write there."
  );
}

/**
 * The refusal raised in an attempt that has ENDED (P1b) — timed out, aborted or
 * failed — when the function behind it touches its scope anyway. The engine
 * stopped waiting for it; whatever it does now would land beside a later
 * attempt (or after the stage's commit), so it is refused. A write or emit is
 * recorded on the stage (`StageSnapshot.lateWrites`) before this is thrown.
 */
export function lateAttemptMessage(stageName: string, series: string, attempt: number, key: string): string {
  return (
    `[footprint] Stage "${stageName}" (${series}): attempt ${attempt} has already ended, and \`${key}\` was ` +
    'touched through its scope afterwards — refused. The engine stopped waiting for this attempt (its cap, the ' +
    "run's deadline, a cancellation, or its own error); its work must not land beside a later attempt. Pass " +
    '`scope.$attempt().signal` to the calls it makes, so they stop when the attempt does.'
  );
}
