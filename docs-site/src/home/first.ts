/** The first flow a visitor sees as code. The page shows what is between the marks, and runs the same lines while it is built. */
import { decide, flowChart, narrative } from 'footprintjs';

// #region draw
const chart = flowChart<{ tier: string; ship: string }>('Set tier', (scope) => {
  const { total } = scope.$getArgs<{ total: number }>();
  scope.tier = total > 100 ? 'premium' : 'standard';
}, 'tier')
  .addDeciderFunction('Pick shipping', (scope) => decide(scope, [
    { when: { tier: { eq: 'premium' } }, then: 'express', label: 'Premium order' },
  ], 'standard'), 'pick')
  .addFunctionBranch('express', 'Express', (scope) => { scope.ship = 'by air'; })
  .addFunctionBranch('standard', 'Standard', (scope) => { scope.ship = 'by road'; })
  .end()
  .build();
// #endregion

/** Runs it, and gives what it prints to `print`. */
export async function first(print: (line: string) => void): Promise<void> {
  const console = { log: print };
  // #region run
  const story = narrative();
  await chart.recorder(story).run({ input: { total: 149 } });
  // #endregion
  // #region read
  for (const { text } of story.getEntries()) console.log(text);
  // #endregion
}
