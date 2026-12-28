/** A recorder of your own. What is between the marks is what the page shows. */
import type { FlowRecorder } from 'footprintjs';

export function own(callTheTeam: (failure: { readonly message: string }) => void): FlowRecorder {
  // #region alarm
  const alarm: FlowRecorder = {
    id: 'alarm',
    onStageRetry: callTheTeam,
    onError: callTheTeam,
  };
  // #endregion
  return alarm;
}
