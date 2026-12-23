/** The kinds of flow, in the order of the Features page: what each one does, what to call for it, and where its guide is. */
export type KindId = 'steps' | 'fork' | 'several' | 'together' | 'each' | 'loop' | 'again' | 'ask' | 'inside' | 'aside' | 'stream';
export interface Kind {
  readonly id: KindId;
  readonly name: string;
  readonly what: string;
  /** What to call for it. */
  readonly call: string;
  /** One more thing that it can do. */
  readonly also: string;
  /** The page of its guide, and what the link says. */
  readonly guide: readonly [path: string, name: string];
}

export const KINDS: readonly Kind[] = [
  {
    id: 'steps', name: 'Step by step', call: 'addFunction()',
    what: 'One step hands over to the next. Each one leaves what it wrote.',
    also: 'You just write `scope.tier = …`, and it is in the record.',
    guide: ['guides/building-blocks/stages/#adding-sequential-stages', 'Steps'],
  },
  {
    id: 'fork', name: 'Fork', call: 'addDeciderFunction()',
    what: 'The first rule that matches picks the way. A recorder keeps the rule, and what it saw.',
    also: '`decide()` writes down each rule it asked, and the value that the rule saw.',
    guide: ['guides/building-blocks/decisions/#decide--first-match-branching', 'Decisions'],
  },
  {
    id: 'several', name: 'Pick several', call: 'addSelectorFunction()',
    what: 'Every rule that matches gets its way, and all of them run at the same time.',
    also: '`select()` writes down each rule it asked, also the ones that did not match.',
    guide: ['guides/building-blocks/decisions/#select--multi-match-parallel-fan-out', 'Pick several'],
  },
  {
    id: 'together', name: 'Many at once', call: 'addListOfFunction()',
    what: 'Steps that do not need each other start together. The next one waits for the last of them.',
    also: 'If one fails, the others still finish. With `failFast: true` the first error ends the run.',
    guide: ['guides/building-blocks/stages/#many-steps-at-once', 'Many steps at once'],
  },
  {
    id: 'each', name: 'One for each', call: 'addParallelForEach()',
    what: 'Every item gets its own branch, up to the limit you set. The results come back in order.',
    also: 'Items beyond `maxBranches` do not run, and the snapshot of the run says so.',
    guide: ['guides/building-blocks/stages/#one-branch-for-each-item', 'One branch for each item'],
  },
  {
    id: 'loop', name: 'Loop', call: 'loopTo()',
    what: 'Go round until it is good enough. Every pass has its own place in the record.',
    also: 'A loop that never ends is stopped after 1,000 rounds, or after your own `maxIterations`.',
    guide: ['guides/patterns/loops-and-retry/#basic-loop', 'Loops'],
  },
  {
    id: 'again', name: 'Try again', call: 'retry()',
    what: 'Say how often, and how long to wait. The failed tries are in the record too.',
    also: '`timeoutMs` ends a slow try, and `retryOn` says which errors deserve another one.',
    guide: ['guides/patterns/loops-and-retry/#retry-with-backoff', 'Try again'],
  },
  {
    id: 'ask', name: 'Ask a person', call: 'addPausableFunction()',
    what: 'The flow stops. Its state, and the place where it waits, become one piece of JSON. Keep it for a minute or a month.',
    also: '`interrupt(scope, question)` asks in the middle of a step.',
    guide: ['guides/features/pause-resume/', 'Pause and resume'],
  },
  {
    id: 'inside', name: 'A flow in a flow', call: 'addSubFlowChartNext()',
    what: 'Put a whole flow into one step of another one. It keeps a record of its own.',
    also: '`addLazySubFlowChartNext()` gets the inner flow only when the walk comes to it.',
    guide: ['guides/building-blocks/subflows/', 'Flows in flows'],
  },
  {
    id: 'aside', name: 'On the side', call: 'addDetachAndForget()',
    what: 'Start another flow and do not wait for it.',
    also: '`addDetachAndJoinLater()` gives you a handle, so that you can wait for it later.',
    guide: ['guides/patterns/detach/', 'Flows on the side'],
  },
  {
    id: 'stream', name: 'Stream', call: 'addStreamingFunction()',
    what: 'Hand over words while the step is still at work, as a chat does.',
    also: 'The words go straight to your own handler. What the step writes at the end goes into the record.',
    guide: ['guides/features/streaming/', 'Streaming'],
  },
];

/** Marks `code` in one of the sentences above. */
export const marked = (text: string): string => text.replace(/`([^`]+)`/g, '<code>$1</code>');
