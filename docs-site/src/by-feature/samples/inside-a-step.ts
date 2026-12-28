// #region code
import { flowChart } from 'footprintjs';

interface Order { items: string[]; note?: string; total: number }

const chart = flowChart<Order>('Take the order', (scope) => {
  const { basket } = scope.$getArgs<{ basket: string[] }>(); // the input
  scope.items = basket; // write: as with any object
  scope.note = 'ring twice';
}, 'take')
  .addFunction('Add a gift', (scope) => {
    scope.$update('items', ['card']); // one more for the list
    scope.$delete('note');
    scope.total = scope.items.length; // read: as with any object
  }, 'gift')
  .build();

const { state } = await chart.run({ input: { basket: ['cup', 'book'] } });
// #endregion

export const answer = { title: 'The state at the end, as JSON', lines: JSON.stringify(state, null, 2).split('\n') };
/** For the picture. */
export { chart };
