import type { FlowchartCheckpoint } from '../../../index.js';
import { guardPort } from '../../call.js';
import { resumeDetachedCheckpoint } from '../../checkpoint/resume.js';
import { ScenarioUnavailableError } from '../../policy.js';
import type { DriverContext } from '../context.js';

export function resumeStage(context: DriverContext) {
  return async () => {
    const raw = context.checkpoint!;
    // Cross starts with a JSON wire from the subject, but callbacks below can modify it.
    // Post-callback admission isolates native resume from the retained checkpoint evidence.
    const checkpoint: FlowchartCheckpoint = context.mode === 'cross' ? JSON.parse(JSON.stringify(raw)) : raw;
    context.checkpoints.push(checkpoint);
    context.pauses += 1;
    const answer = await guardPort(context.options.answer, context.pauses, checkpoint);
    const resumeOptions = context.options.resumeOptions;
    const options = resumeOptions ? await guardPort(resumeOptions, context.pauses, checkpoint) : undefined;
    if (context.mode === 'same') {
      await context.executor!.resume(checkpoint, answer, options);
    } else {
      context.executor = context.freshExecutor(await guardPort(context.options.fresh));
      const result = await resumeDetachedCheckpoint(context.executor, checkpoint, answer, options);
      if (result.status === 'unavailable') throw new ScenarioUnavailableError(result.reason);
    }
  };
}
