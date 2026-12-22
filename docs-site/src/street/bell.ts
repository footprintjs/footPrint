/** A recorder of your own, with one hook. What is between the marks is what the page shows. */
import type { CombinedRecorder } from 'footprintjs';

export function bell(ring: (total: unknown) => void): CombinedRecorder {
  // #region bell
  const bell: CombinedRecorder = {
    id: 'bell',
    onWrite({ key, value }) {
      if (key === 'total') ring(value);
    },
  };
  // #endregion
  return bell;
}
