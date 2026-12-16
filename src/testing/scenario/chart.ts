import { flowChart } from '../../index.js';
import type { DriverContext, DriverState } from './context.js';
import { inspectStage, routeStage } from './inspect/stage.js';
import { resumeStage } from './resume/stage.js';
import { startStage } from './start/stage.js';

/** Wiring only; the subject chart is never changed or decorated. */
export function scenarioChart(context: DriverContext) {
  return flowChart<void, DriverState>('Start subject', startStage(context), 'start')
    .addFunction('Inspect leg', inspectStage(context), 'inspect')
    .addDeciderFunction('Resume or finish', routeStage, 'route')
    .addFunctionBranch('resume', 'Resume subject', resumeStage(context), 'resume', { loopTo: 'inspect' })
    .addFunctionBranch('done', 'Finished subject', () => undefined, 'done')
    .end()
    .build();
}
