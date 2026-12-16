import { commitValueAtWithBasis, stateAt } from 'foottrace';

import { assertObserved } from '../../assertion.js';
import type { ReadbackContext } from '../types.js';

export function compareReadback(context: ReadbackContext) {
  return async () => {
    const root = context.root!;
    const live = context.options.live;
    const savedLog = [...root.commitLog];
    for (const query of context.options.queries) {
      if (query.kind !== 'value' && query.kind !== 'state') {
        context.rows.push({
          name: query.name,
          status: 'unavailable',
          reason:
            query.kind === 'sentences' ? 'plain-record-has-no-narrative-recorder-snapshot' : 'query-kind-unavailable',
        });
        continue;
      }
      const savedAnswer =
        query.kind === 'value'
          ? commitValueAtWithBasis(savedLog, savedLog.length - 1, query.key, { initialState: root.initialState })
          : stateAt(root.source(), root.commitLog.length - 1);
      const liveAnswer =
        query.kind === 'value'
          ? commitValueAtWithBasis(live.commitLog, live.commitLog.length - 1, query.key, {
              initialState: live.initialState,
            })
          : stateAt(live, live.commitLog.length - 1);
      await assertObserved(context.options.assertEqual, savedAnswer, liveAnswer);
      context.rows.push({ name: query.name, status: 'checked', live: liveAnswer, saved: savedAnswer });
    }
  };
}
