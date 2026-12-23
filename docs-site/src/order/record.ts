/** One run of the order, and what the library's own readers say about it. Nothing here is worked out by the page. */
import { FlowChartExecutor } from 'footprintjs';
import { controlDepRecorder } from 'footprintjs/trace';
import { causalChain, findLastWriter, flattenCausalDAG, keysReadFromExecutionTree, timeTravel } from 'foottrace';
import { order } from './order.ts';

type Pair = readonly [key: string, value: string];
export interface Step {
  /** The engine's own name for this execution, such as `add#0`. */
  readonly id: string;
  readonly stage: string;
  readonly name: string;
  readonly reads: readonly Pair[];
  readonly writes: readonly Pair[];
  /** What the narrative listener wrote while the step ran. */
  readonly says: readonly string[];
  /** The state right after this step, rebuilt from the log. */
  readonly state: readonly Pair[];
}
/** One join of the walk back: `from` came out as it did because of `to`. */
export interface Because {
  readonly from: string;
  readonly to: string;
  readonly kind: 'data' | 'control';
  /** The key that was read, or the label of the rule that matched. Empty when the default was taken. */
  readonly key: string;
}
export interface Run {
  readonly prices: readonly number[];
  readonly steps: readonly Step[];
  /** The first fork: the way it took, the name of its rule, the value the rule wanted, and the value it saw. */
  readonly fork: { readonly id: string; readonly took: string; readonly rule: string; readonly key: string; readonly wants: string; readonly value: string; readonly matched: boolean };
  readonly why: readonly Because[];
  /** Where the walk back could not follow, in the library's words: the step, and what it also used. */
  readonly gaps: readonly { readonly id: string; readonly used: string }[];
}

const RESULT = 'arrives';
const pairs = (state: object): Pair[] => Object.entries(state).map(([key, value]) => [key, String(value)]);

export async function record(prices: readonly number[], chart = order): Promise<Run> {
  const executor = new FlowChartExecutor(chart);
  const control = controlDepRecorder();
  const reads = new Map<string, Pair[]>();
  executor.enableNarrative();
  executor.attachCombinedRecorder(control);
  executor.attachCombinedRecorder({
    id: 'reads',
    onRead: ({ runtimeStageId, key, value }) => {
      if (key) reads.set(runtimeStageId, [...(reads.get(runtimeStageId) ?? []), [key, String(value)]]);
    },
  });
  await executor.run({ input: { prices: [...prices] } });

  const snapshot = executor.getSnapshot();
  const { commitLog } = snapshot;
  const told = executor.getNarrativeEntries();
  const time = timeTravel(snapshot);
  const steps = commitLog.map(({ runtimeStageId: id, stageId, stage, overwrite }) => {
    time.jumpTo(id);
    return {
      id, stage: stageId, name: stage,
      reads: reads.get(id) ?? [],
      writes: pairs(overwrite),
      says: told.filter((entry) => entry.runtimeStageId === id).map(({ text }) => text),
      state: pairs(time.stateAt().state as object),
    };
  });

  const [decision] = control.getDecisions();
  const rule = decision?.evidence?.rules[0];
  const asked = rule?.type === 'filter' ? rule.conditions[0] : undefined;
  if (!decision || !rule || !asked) throw new Error('The order: the fork kept no evidence.');

  const last = findLastWriter(commitLog, RESULT);
  const chain = last && causalChain(commitLog, last.runtimeStageId, keysReadFromExecutionTree(snapshot.executionTree).lookup, { controlDeps: control.asLookup() });
  if (!chain) throw new Error(`The order: no walk back from "${RESULT}".`);
  const nodes = flattenCausalDAG(chain);
  return {
    prices, steps,
    fork: { id: decision.deciderRuntimeStageId, took: String(decision.chosen), rule: rule.label ?? '', key: asked.key, wants: String(asked.threshold), value: asked.actualSummary.replaceAll('"', ''), matched: rule.matched },
    why: nodes.flatMap((node) => (node.parentEdges ?? []).map(({ parent, kind, key }) => ({ from: node.runtimeStageId, to: parent.runtimeStageId, kind: kind as Because['kind'], key: key ?? '' }))),
    gaps: nodes.flatMap((node) => (node.incompleteSources ?? []).map((used) => ({ id: node.runtimeStageId, used }))),
  };
}
