// #region code
import { flowChart } from 'footprintjs';

const chart = flowChart<{ total: number; ship: string }>('Add up', (scope) => {
  scope.total = 149;
}, 'add')
  .addDeciderFunction('Pick shipping', (scope) => (scope.total > 100 ? 'air' : 'road'), 'pick')
    .addFunctionBranch('air', 'By air', (scope) => { scope.ship = 'by air'; })
    .addFunctionBranch('road', 'By road', (scope) => { scope.ship = 'by road'; })
    .end()
  .build();

const drawing = chart.toMermaid(); // GitHub and many other tools draw it
// #endregion

export const answer = { title: 'The drawing, as text', lines: drawing.split('\n') };
/** For the picture. */
export { chart, drawing };
