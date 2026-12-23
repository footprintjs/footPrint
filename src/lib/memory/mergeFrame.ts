/** mergeFrame — the frame whose place a mount's results go to. */
import type { StageContext } from './StageContext.js';

/**
 * A mount that is a branch of a fork or selector has a namespace of its own, which the steps after the fan-out do not
 * read. What it brings back lands where its fan-out writes: at the frame that dispatched it. Any other mount's lands
 * where the mount itself writes.
 */
export function mergeFrameOf(mount: StageContext): StageContext {
  return mount.dispatchedFrom ?? ((mount.branchId && mount.parent) || mount);
}
