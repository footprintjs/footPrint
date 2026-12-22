/** A child chart in a file of its own, for `() => import(...)` (see ../lazy-import.test.ts). */
import { flowChart } from '../../../../../src/index.js';

export const greetingChart = flowChart<{ name: string; text: string }>(
  'Greet',
  (scope) => {
    scope.text = `Hello ${scope.$getArgs<{ name: string }>().name}`;
  },
  'greet',
).build();
