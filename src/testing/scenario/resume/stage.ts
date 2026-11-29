import type { FlowchartCheckpoint } from '../../../index.js';
import { callPort } from '../../call.js';
import { resumeDetachedCheckpoint } from '../../checkpoint/resume.js';
import { ScenarioUnavailableError } from '../../policy.js';
import type { DriverContext } from '../context.js';

export function resumeStage(context: DriverContext) {
  return async () => {
    const raw = context.checkpoint!;
    // This is the native-owned trusted checkpoint wire, as in the existing tests.
    // Foreign detached inputs enter through resumeDetachedCheckpoint directly.
    const checkpoint: FlowchartCheckpoint = context.mode === 'cross' ? JSON.parse(JSON.stringify(raw)) : raw;
    context.checkpoints.push(checkpoint);
    context.pauses += 1;
    const answer = await callPort(context.options.answer, context.pauses, checkpoint);
    const resumeOptions = context.options.resumeOptions;
    const options = await resumeOptions?.(context.pauses, checkpoint);
    if (context.mode === 'same') {
      await context.executor!.resume(checkpoint, answer, options);
    } else {
      context.executor = context.freshExecutor(await callPort(context.options.fresh));
      const result = await resumeDetachedCheckpoint(context.executor, checkpoint, answer, options);
      if (result.status === 'unavailable') throw new ScenarioUnavailableError(result.reason);
    }
  };
}
