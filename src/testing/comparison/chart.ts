import { flowChart } from '../../index.js';
import { armStage } from './arm/stage.js';
import { assertionStage } from './assert/stage.js';
import type { ComparisonContext, ComparisonState } from './context.js';
import { propagateOriginal, verdictStage } from './verdict/stage.js';

export function comparisonChart<T>(context: ComparisonContext<T>) {
  return flowChart<void, ComparisonState>('Unpaused reference', armStage(context, 'direct'), 'direct')
    .addFunction('Paused arm', armStage(context, 'pause'), 'pause')
    .addFunction('Check declared observation', assertionStage(context), 'assert')
    .addDeciderFunction('Assertion established or unknown', verdictStage, 'verdict')
    .addFunctionBranch('checked', 'Checked observation', () => undefined, 'checked')
    .addFunctionBranch('unverified', 'Propagate original rejection', propagateOriginal(context), 'unverified')
    .end()
    .build();
}
