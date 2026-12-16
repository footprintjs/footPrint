import { decide } from '../../../index.js';
import { guardPort } from '../../call.js';
import { ScenarioUnavailableError } from '../../policy.js';
import type { DriverContext, DriverState } from '../context.js';

export function inspectStage(context: DriverContext) {
  return async (scope: DriverState) => {
    const executor = context.executor!;
    if (context.options.collectLegs !== false) context.legs.push(executor.getSnapshot());
    scope.pending = executor.isPaused();
    if (!scope.pending) return;
    if (context.mode === 'direct') throw new ScenarioUnavailableError('direct-arm-paused');
    if (context.pauses >= context.maxPauses) throw new ScenarioUnavailableError('declared-pause-limit-reached');
    const checkpoint = executor.getCheckpoint();
    if (!checkpoint) throw new ScenarioUnavailableError('paused-without-checkpoint');
    if ((await guardPort(context.options.acceptPause, checkpoint, context.pauses + 1)) !== true)
      throw new ScenarioUnavailableError('undeclared-pause-occurrence');
    context.checkpoint = checkpoint;
  };
}
export function routeStage(scope: DriverState) {
  return decide(scope, [{ when: { pending: { eq: true } }, then: 'resume', label: 'Subject is actually paused' }], {
    branch: 'done',
    label: 'Subject leg completed without a pause',
  });
}
