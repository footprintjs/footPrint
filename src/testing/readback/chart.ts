import { flowChart } from '../../index.js';
import { compareReadback } from './compare/stage.js';
import { loadStage, routeReadback } from './load/stage.js';
import type { ReadbackContext, ReadbackState } from './types.js';

export function readbackChart(context: ReadbackContext) {
  return flowChart<void, ReadbackState>('Read saved root', loadStage(context), 'load')
    .addDeciderFunction('Available or unknown', routeReadback, 'available')
    .addFunctionBranch('compare', 'Compare named public queries', compareReadback(context), 'compare')
    .addFunctionBranch('unavailable', 'Keep named gap', () => undefined, 'unavailable')
    .end()
    .build();
}
