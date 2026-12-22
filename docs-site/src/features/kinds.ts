/** What the Features page adds to each kind of flow: one more thing that it can do, and where its guide is. */
import type { ShapeId } from '../shapes/shapes.ts';

export interface More {
  readonly also: string;
  /** The page of its guide, and what the link says. */
  readonly guide: readonly [path: string, name: string];
}

export const MORE: Readonly<Record<ShapeId, More>> = {
  steps: { also: 'You just write `scope.tier = …`. Each read and each write is in the record.', guide: ['guides/building-blocks/stages/#adding-sequential-stages', 'Steps'] },
  together: { also: 'If one fails, the others still finish. With `failFast: true` the first error ends the run.', guide: ['guides/building-blocks/stages/#many-steps-at-once', 'Many steps at once'] },
  several: { also: '`select()` writes down each rule it asked, also the ones that did not match.', guide: ['guides/building-blocks/decisions/#select--multi-match-parallel-fan-out', 'Pick several'] },
  each: { also: 'Items beyond `maxBranches` do not run, and the record says so.', guide: ['guides/building-blocks/stages/#one-branch-for-each-item', 'One branch for each item'] },
  loop: { also: 'A loop that never ends is stopped after 1,000 rounds, or after your own `maxIterations`.', guide: ['guides/patterns/loops-and-retry/#basic-loop', 'Loops'] },
  ask: { also: '`interrupt(scope, question)` asks in the middle of a step.', guide: ['guides/features/pause-resume/', 'Pause and resume'] },
  inside: { also: '`addLazySubFlowChartNext()` gets the inner flow only when the walk comes to it.', guide: ['guides/building-blocks/subflows/', 'Flows in flows'] },
  again: { also: '`timeoutMs` ends a slow try, and `retryOn` says which errors deserve another one.', guide: ['guides/patterns/loops-and-retry/#retry-with-backoff', 'Try again'] },
  fork: { also: '`decide()` writes down each rule it asked, and the value that the rule saw.', guide: ['guides/building-blocks/decisions/#decide--first-match-branching', 'Decisions'] },
  aside: { also: '`addDetachAndJoinLater()` gives you a handle, so that you can wait for it later.', guide: ['guides/patterns/detach/', 'Flows on the side'] },
  stream: { also: 'The words go straight to your own handler. What the step writes at the end goes into the record.', guide: ['guides/features/streaming/', 'Streaming'] },
};

/** Marks `code` in one of the sentences above. */
export const marked = (text: string): string => text.replace(/`([^`]+)`/g, '<code>$1</code>');
