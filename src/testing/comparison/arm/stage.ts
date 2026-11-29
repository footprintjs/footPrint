import { callPort } from '../../call.js';
import { runOwnedScenario } from '../../scenario.js';
import type { ComparisonContext } from '../context.js';

export function armStage<T>(context: ComparisonContext<T>, arm: 'direct' | 'pause') {
  return async () => {
    const modes = { direct: 'direct' as const, pause: context.mode };
    context.runs[arm] = await runOwnedScenario(
      {
        ...context.scenario,
        mode: modes[arm],
        maxPauses: context.maxPauses,
        fresh: () => callPort(context.scenario.fresh, arm),
      },
      context.seen,
    );
  };
}
