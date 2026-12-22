/**
 * The order on the How it works page, as a real chart. The page runs it while the site is built, and the film draws
 * what that run recorded. The live part of the page runs the same chart again in the browser.
 */
import { decide, flowChart } from 'footprintjs';

interface Order {
  total: number;
  tier: string;
  note: string;
  ship: string;
  arrives: string;
}

export const order = flowChart<Order>('Add up', (scope) => {
  const { prices } = scope.$getArgs<{ prices: number[] }>();
  scope.total = prices.reduce((sum, price) => sum + price, 0);
}, 'add')
  .addFunction('Set tier', (scope) => {
    scope.tier = scope.total > 100 ? 'premium' : 'standard';
  }, 'tier')
  .addFunction('Write note', (scope) => {
    scope.note = 'Thank you!';
  }, 'note')
  .addDeciderFunction('Pick shipping', (scope) => decide(scope, [
    { when: { tier: { eq: 'premium' } }, then: 'express', label: 'Premium order' },
  ], 'standard'), 'pick')
    .addFunctionBranch('express', 'Express', (scope) => {
      scope.ship = 'express';
    })
    .addFunctionBranch('standard', 'Standard', (scope) => {
      scope.ship = 'standard';
    })
    .setDefault('standard')
    .end()
  .addFunction('Promise a day', (scope) => {
    scope.arrives = scope.ship === 'express' ? 'tomorrow' : 'in 5 days';
  }, 'day')
  .build();
