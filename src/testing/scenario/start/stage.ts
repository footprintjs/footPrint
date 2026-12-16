import { guardPort } from '../../call.js';
import type { DriverContext } from '../context.js';

/** Initial run arguments belong to this arm's factory; never shared between arms. */
export function startStage(context: DriverContext) {
  return async () => {
    const arm = await guardPort(context.options.fresh);
    context.executor = context.freshExecutor(arm);
    await context.executor.run(arm.options);
  };
}
