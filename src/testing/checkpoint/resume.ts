import type { FlowchartCheckpoint, FlowChartExecutor } from '../../index.js';
import { admitDetachedCheckpoint } from './admit.js';

/** Admission belongs to the optional kit; native resume retains its errors and result. */
export async function resumeDetachedCheckpoint(
  executor: Pick<FlowChartExecutor, 'resume'>,
  checkpoint: unknown,
  answer: unknown,
  options?: Parameters<FlowChartExecutor['resume']>[2],
) {
  const admission = admitDetachedCheckpoint(checkpoint);
  if (admission.status === 'unavailable') return admission;
  const result = await executor.resume(admission.checkpoint as unknown as FlowchartCheckpoint, answer, options);
  return { status: 'resumed' as const, result };
}
