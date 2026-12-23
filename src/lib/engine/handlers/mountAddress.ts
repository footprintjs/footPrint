/** mountAddress — where a mount writes. */
import { mergeFrameOf } from '../../memory/mergeFrame.js';
import type { StageContext } from '../../memory/StageContext.js';

/**
 * What a mount writes lands where its parent writes. The frame of a branch or a fork child can have an address of its
 * own, which the steps after the fan-out do not read.
 */
export function writeWhereParentDoes(mount: StageContext): void {
  const target = mergeFrameOf(mount);
  if (target !== mount) mount.useAddressOf(target);
}
