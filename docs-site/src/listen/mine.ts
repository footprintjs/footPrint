/** A recorder of your own. What is between the marks is what the page shows. */
import type { CombinedRecorder } from 'footprintjs';

export function own(text: (message: string) => void): CombinedRecorder {
  // #region mine
  const mine: CombinedRecorder = {
    id: 'phone',
    onWrite({ key, value }) {
      if (key !== 'ship') return;
      text(`It goes ${value}.`);
    },
  };
  // #endregion
  return mine;
}
