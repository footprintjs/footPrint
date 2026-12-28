/**
 * The features of the library, in the order of the menu, and the API of each one. The Features page and the docs both read
 * their names, words and colours from the same place: `../kinds/kinds.ts` for the kinds of flow, and this list for the rest.
 */
import { KINDS, type KindId } from '../kinds/kinds.ts';
import type { World } from '../motion/iso.ts';
import { WORLDS } from '../shapes/worlds.ts';

/** One name of the library, as a reader writes it: `.retry()`, `scope.$break()`, `RetryPolicy`. */
export interface Api {
  readonly call: string;
  /** What the card says in place of the name, when the name alone does not tell where it goes. */
  readonly as?: string;
  /** The types whose fields are the options of this call. Without it, its parameters are. */
  readonly of?: readonly string[];
  /** The options that most people need, and all that nobody can leave out. The others stand behind "more options". */
  readonly first?: readonly string[];
  /** Has it a long tail of special cases? Then the page of this type tells about the others. */
  readonly rest?: string;
}
export type Group = 'Ways a flow can go' | 'Write it, run it' | 'And more';
export interface Feature {
  /** Its address: `/features/<slug>/`. */
  readonly slug: string;
  readonly name: string;
  readonly what: string;
  readonly group: Group;
  readonly world: World;
  /** It is about what happens while a flow runs, so its page is in the real world (../real/README.md), and not on paper. */
  readonly real?: true;
  /** The kind of flow whose picture, code and record it shows. */
  readonly kind?: KindId;
  readonly api: readonly Api[];
  /** The guides that tell more, by their place on this site, or a whole address. */
  readonly deeper: readonly (readonly [name: string, path: string])[];
}

export const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '-');

/** A kind without its API does not compile. */
const FLOWS: Readonly<Record<KindId, Pick<Feature, 'api' | 'deeper'>>> = {
  steps: {
    api: [
      { call: 'flowChart()', first: ['name', 'fn', 'id'] },
      { call: '.addFunction()', first: ['name', 'fn', 'id'] },
      { call: '.tag()' },
      { call: '.build()' },
    ],
    deeper: [['Steps and flowcharts', 'guides/building-blocks/stages/'], ['flowChart() and its builder', 'api/flowchart/']],
  },
  fork: {
    api: [
      { call: '.addDeciderFunction()', first: ['name', 'fn', 'id'] },
      { call: 'decide()', of: ['DecideRule'], first: ['scope', 'when', 'then', 'label', 'defaultBranch'] },
      { call: 'FilterOps', first: ['eq', 'gt', 'lt', 'in'] },
      { call: 'DeciderList.addFunctionBranch', first: ['id', 'name', 'fn'] },
      { call: 'DeciderList.addSubFlowChartBranch', first: ['id', 'subflow'] },
      { call: 'DeciderList.addLazySubFlowChartBranch', first: ['id', 'resolver'] },
      { call: 'DeciderList.addPausableFunctionBranch', first: ['id', 'name', 'handler'] },
      { call: 'DeciderList.loopTo' },
      { call: 'DeciderList.setDefault' },
      { call: 'DeciderList.end' },
      { call: 'decideFromFacts()' },
    ],
    deeper: [['Decisions', 'guides/building-blocks/decisions/#decide--first-match-branching'], ['decide() and select()', 'api/decide/']],
  },
  several: {
    api: [
      { call: '.addSelectorFunction()', first: ['name', 'fn', 'id', 'failFast'] },
      { call: 'select()', of: ['DecideRule'], first: ['scope', 'when', 'then', 'label'] },
      { call: 'SelectorFnList.addFunctionBranch', first: ['id', 'name', 'fn'] },
      { call: 'SelectorFnList.addSubFlowChartBranch', first: ['id', 'subflow'] },
      { call: 'SelectorFnList.addLazySubFlowChartBranch', first: ['id', 'resolver'] },
      { call: 'SelectorFnList.addPausableFunctionBranch', first: ['id', 'name', 'handler'] },
      { call: 'SelectorFnList.end' },
      { call: 'flowChartSelector()', first: ['name', 'fn', 'id'] },
    ],
    deeper: [['Several ways at once', 'guides/building-blocks/decisions/#select--multi-match-parallel-fan-out'], ['decide() and select()', 'api/decide/#select']],
  },
  together: {
    api: [{ call: '.addListOfFunction()', of: ['SimplifiedParallelSpec'], first: ['id', 'name', 'fn', 'failFast'] }],
    deeper: [['Many steps at once', 'guides/building-blocks/stages/#many-steps-at-once']],
  },
  each: {
    api: [{ call: '.addParallelForEach()', of: ['ParallelForEachConfig'], first: ['name', 'items', 'branch', 'id', 'maxBranches', 'into'] }],
    deeper: [['One branch for each item', 'guides/building-blocks/stages/#one-branch-for-each-item']],
  },
  loop: {
    api: [
      { call: '.loopTo()' },
      { call: 'scope.$break()' },
      { call: 'RunOptions.maxIterations', as: 'run({ maxIterations })' },
      { call: 'windowed()' },
      { call: 'milestone()' },
      { call: 'adaptive()' },
    ],
    deeper: [['Loops', 'guides/patterns/loops-and-retry/#basic-loop'], ['The story of a long loop', 'guides/patterns/loops-and-retry/#narrative-strategies-for-loops']],
  },
  again: {
    api: [
      { call: '.retry()', of: ['RetryPolicy'], first: ['attempts', 'backoffMs', 'timeoutMs'] },
      { call: 'exponentialBackoff()', of: ['BackoffSpec'], first: ['baseDelayMs', 'maxDelayMs', 'jitter'] },
      { call: 'statedWaitFirst()' },
      { call: 'scope.$call()', first: ['target', 'fn', 'policy'] },
      { call: 'scope.$attempt()' },
      { call: '.touches()' },
      { call: '.addRetryLoop()', of: ['RetryLoopOptions'], first: ['id', 'attempt', 'reconcile', 'idempotencyKey', 'touches', 'retry'] },
      { call: 'attempt()', of: ['AttemptOptions'], first: ['fn', 'policy', 'deadline', 'onAttempt'] },
      { call: 'FlowRecorder.onAttempt', as: 'recorder.onAttempt' },
    ],
    deeper: [['Try again, and wait longer each time', 'guides/patterns/loops-and-retry/#retry-with-backoff']],
  },
  ask: {
    api: [
      { call: '.addPausableFunction()', of: ['PausableHandler'], first: ['name', 'execute', 'resume', 'id'] },
      { call: 'interrupt()', of: ['InterruptPayload'], first: ['scope', 'reason'] },
      { call: 'executor.isPaused()' },
      { call: 'executor.getCheckpoint()' },
      { call: 'executor.resume()', first: ['checkpoint', 'resumeInput'] },
    ],
    deeper: [['Pause and resume', 'guides/features/pause-resume/']],
  },
  inside: {
    api: [
      { call: '.addSubFlowChartNext()', of: ['SubflowMountOptions'], first: ['id', 'subflow', 'inputMapper', 'outputMapper'] },
      { call: '.addSubFlowChart()', first: ['id', 'subflow'] },
      { call: '.addLazySubFlowChartNext()', first: ['id', 'resolver'] },
      { call: '.addLazySubFlowChart()', first: ['id', 'resolver'] },
      { call: 'getSubtreeSnapshot()', first: ['snapshot', 'path'] },
      { call: 'listSubflowPaths()' },
    ],
    deeper: [['Flows in flows', 'guides/building-blocks/subflows/'], ['Reading the record of an inner flow', 'api/contract/#getsubtreesnapshot']],
  },
  aside: {
    api: [
      { call: '.addDetachAndForget()', first: ['id', 'child', 'driver', 'inputMapper'] },
      { call: '.addDetachAndJoinLater()', first: ['id', 'child', 'driver', 'onHandle'] },
      { call: 'scope.$detachAndForget()' },
      { call: 'scope.$detachAndJoinLater()' },
      { call: 'executor.detachAndForget()' },
      { call: 'executor.detachAndJoinLater()' },
      { call: 'microtaskBatchDriver' },
      { call: 'setImmediateDriver' },
      { call: 'setTimeoutDriver' },
      { call: 'immediateDriver' },
      { call: 'flushAllDetached()', of: ['FlushOptions'] },
    ],
    deeper: [['Flows on the side', 'guides/patterns/detach/']],
  },
  stream: {
    api: [
      { call: '.addStreamingFunction()', first: ['name', 'fn', 'id'] },
      { call: 'FlowChartExecutorOptions.streamHandlers', as: 'new FlowChartExecutor(chart, { streamHandlers })', of: ['StreamHandlers'], first: ['onToken', 'onStart', 'onEnd'] },
    ],
    deeper: [['Streaming', 'guides/features/streaming/']],
  },
};

const OTHERS: readonly Omit<Feature, 'slug'>[] = [
  {
    name: 'Inside a step', group: 'Write it, run it', world: WORLDS.steps,
    what: 'Read and write the state as if it were an object. For the rest there is a small set of tools, all with a $.',
    api: [
      { call: 'scope.$getArgs()' },
      { call: 'scope.$update()', first: ['key', 'value'] },
      { call: 'scope.$setValue()', first: ['key', 'value'] },
      { call: 'scope.$getValue()' },
      { call: 'scope.$read()' },
      { call: 'scope.$delete()', first: ['key'] },
      { call: 'scope.$batchArray()' },
      { call: 'scope.$emit()' },
      { call: 'scope.$log()' },
      { call: 'scope.$debug()' },
      { call: 'scope.$error()' },
      { call: 'scope.$metric()' },
      { call: 'scope.$eval()' },
      { call: 'scope.$getEnv()' },
    ],
    deeper: [['Key concepts', 'getting-started/key-concepts/']],
  },
  {
    name: 'Run a flow', group: 'Write it, run it', world: WORLDS.together, real: true,
    what: 'Give it an input, and wait for the end. Then ask it for the state and the whole record.',
    api: [
      { call: 'executor.run()', of: ['RunOptions'], first: ['input', 'timeoutMs', 'signal'] },
      { call: 'FlowChartExecutor.constructor', of: ['FlowChartExecutorOptions'], first: ['flowChart', 'streamHandlers', 'sink'], rest: 'FlowChartExecutorOptions' },
      { call: 'executor.getSnapshot()' },
      { call: 'RunnableFlowChart.run' },
      { call: 'RunnableFlowChart.recorder' },
    ],
    deeper: [['FlowChartExecutor', 'api/executor/'], ['Quick start', 'getting-started/quick-start/']],
  },
  {
    name: 'Recorders', group: 'Write it, run it', world: WORLDS.aside, real: true,
    what: 'Plug in as many as you like. They all listen to the same run, and each one writes down only what it cares about.',
    api: [
      { call: 'executor.attachCombinedRecorder()', of: ['AttachRecorderOptions'], first: ['recorder', 'delivery'] },
      { call: 'executor.attachScopeRecorder()' },
      { call: 'executor.attachFlowRecorder()' },
      { call: 'executor.attachEmitRecorder()' },
      { call: 'executor.detachCombinedRecorder()' },
      { call: 'narrative()', of: ['CombinedNarrativeRecorderOptions'], first: ['includeValues', 'maxValueLength'] },
      { call: 'executor.enableNarrative()' },
      { call: 'executor.getNarrativeEntries()' },
      { call: 'metrics()', of: ['MetricRecorderOptions'], first: ['stageFilter'] },
      { call: 'attempts()', of: ['AttemptRecorderOptions'], first: ['maxRows'] },
      { call: 'debug()', of: ['DebugRecorderOptions'], first: ['verbosity'] },
      { call: 'topologyRecorder()' },
      { call: 'controlDepRecorder()' },
      { call: 'inOutRecorder()' },
      { call: 'manifest()' },
      { call: 'CombinedRecorder' },
      { call: 'CompositeRecorder' },
      { call: 'QualityRecorder' },
      { call: 'workerRecorder()', of: ['WorkerRecorderOptions'], first: ['id', 'worker', 'hooks'] },
      { call: 'executor.drainObservers()' },
    ],
    deeper: [['Recorders', 'guides/features/recorders/'], ['How they are connected', 'guides/features/observer-architecture/'], ['Where a recorder of your own keeps its notes', 'guides/features/recorder-storage-primitives/']],
  },
  {
    name: 'When something fails', group: 'Write it, run it', world: WORLDS.again, real: true,
    what: 'run() gives you the error itself, and the record keeps all that happened before it.',
    api: [
      { call: '.catchError()', of: ['CatchErrorConfig'] },
      { call: 'executor.getFailureContext()' },
      { call: 'errorCategory()' },
      { call: 'extractErrorInfo()' },
      { call: 'InputValidationError' },
      { call: 'FlowRecorder.onError', as: 'recorder.onError' },
    ],
    deeper: [['Error handling', 'guides/patterns/error-handling/']],
  },
  {
    name: 'Keep secrets out of the notes', group: 'And more', world: WORLDS.each, real: true,
    what: 'Name the keys. The story, the log and the file get a placeholder. The step itself still reads the real value.',
    api: [
      { call: 'executor.setRedactionPolicy()', of: ['RedactionPolicy'], first: ['keys', 'patterns', 'fields'] },
      { call: 'RunnableFlowChart.redact' },
      { call: 'executor.getRedactionReport()' },
    ],
    deeper: [['Secrets and personal data', 'guides/features/redaction/']],
  },
  {
    name: 'Know how long it may take', group: 'And more', world: WORLDS.together,
    what: 'Give each step a time limit. The chart adds up the slowest way through it, before it runs. A limit cannot stop a step that keeps JavaScript busy.',
    api: [
      { call: 'RunnableFlowChart.timeBudget', of: ['TimeBudgetOptions'], first: ['budgetMs', 'assume'] },
      { call: '.budget()' },
      { call: 'RetryPolicy.timeoutMs', as: '.retry({ timeoutMs })' },
      { call: 'RunOptions.timeoutMs', as: 'run({ timeoutMs })' },
      { call: 'RunOptions.deadline', as: 'run({ deadline })' },
    ],
    deeper: [['Try again, and wait longer each time', 'guides/patterns/loops-and-retry/#retry-with-backoff']],
  },
  {
    name: 'Hand it to an AI as a tool', group: 'And more', world: WORLDS.loop,
    what: 'The chart describes itself. An AI reads what it does, and calls it. Your API docs come from the same place.',
    api: [
      { call: '.contract()', first: ['input', 'output', 'mapper'] },
      { call: 'RunnableFlowChart.toMCPTool' },
      { call: 'RunnableFlowChart.toOpenAPI', of: ['ChartOpenAPIOptions'], first: ['path', 'title', 'description', 'version'] },
      { call: 'describeChart()' },
    ],
    deeper: [['Flows that describe themselves', 'guides/features/self-describing/'], ['The contract of a chart', 'api/contract/']],
  },
  {
    name: 'Get the drawing for free', group: 'And more', world: WORLDS.fork,
    what: 'It is made from the chart itself, so it is never out of date.',
    api: [
      { call: 'RunnableFlowChart.toMermaid', of: ['ChartMermaidOptions'] },
      { call: '.toSpec()' },
      { call: 'listMounts()' },
      { call: '.attachStructureRecorder()' },
    ],
    deeper: [['The shape of a chart, for your own tools', 'guides/features/observer-architecture/#channel-1--structure-build-time-chart-shape']],
  },
  {
    name: 'The record outlives the program', group: 'And more', world: WORLDS.inside, real: true,
    what: 'Each step goes to a file as soon as it is done. If the program is killed, you can still read every step that reached the file.',
    api: [
      { call: 'fileSink()', of: ['FileSinkOptions'], first: ['path', 'maxBytes'] },
      { call: 'FlowChartExecutorOptions.sink', as: 'new FlowChartExecutor(chart, { sink })' },
      { call: 'readRecordFile()' },
      { call: 'executor.flushRecord()' },
    ],
    deeper: [['Write a record without a flow', 'api/write/']],
  },
  {
    name: 'Walk back from any value', group: 'And more', world: WORLDS.again,
    what: 'Ask where a value came from. You get the steps whose values were read on the way to it, and the rules that picked the way.',
    api: [
      { call: 'controlDepRecorder()' },
      { call: 'derive()' },
      { call: 'qualityTrace()' },
    ],
    deeper: [['See it at work', 'how-it-works/'], ['foottrace, the library that reads the record', 'https://footprintjs.github.io/foottrace/']],
  },
];

export const FEATURES: readonly Feature[] = [
  ...KINDS.map(({ id, name, what }): Feature => ({ slug: slugOf(name), name, what, group: 'Ways a flow can go', world: WORLDS[id], kind: id, ...FLOWS[id] })),
  ...OTHERS.map((one): Feature => ({ slug: slugOf(one.name), ...one })),
];
export const hrefOf = ({ slug }: Pick<Feature, 'slug'>) => `/footPrint/features/${slug}/`;
