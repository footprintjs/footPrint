/** One small checkout, and what else can be done with it. All that the page shows here comes from these calls. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
import { narrative } from 'footprintjs/recorders';
import { fileSink, readRecordFile } from 'footprintjs/sinks';
import { controlDepRecorder } from 'footprintjs/trace';
import { causalChain, findLastWriter, flattenCausalDAG, keysReadFromExecutionTree, readStoredRecord } from 'foottrace';
import { sure } from '../shapes/tape.ts';

interface Checkout { amount: number; card: string; paid: boolean; way: string }
const INPUT = { total: 149, cardNumber: '4242 4242 4242 4242' } as const;
interface Parts {
  /** Does each step have a time limit? Those are for the sum: a run on a busy computer must not depend on them. */
  readonly timed?: boolean;
  /** Gets the card number that the step itself reads. */
  readonly pays?: (card: string) => void;
  /** Happens while the step that picks the way is at work. */
  readonly inShip?: () => Promise<void>;
}
function checkout({ timed = false, pays, inShip }: Parts = {}) {
  const limit = (timeoutMs: number, more = {}) => (timed ? { retry: { attempts: 1, timeoutMs, ...more } } : {});
  return flowChart<Checkout>('Order', (scope) => {
    const { total, cardNumber } = scope.$getArgs<typeof INPUT>();
    scope.amount = total;
    scope.card = cardNumber;
  }, 'order', { description: 'Take the order', ...limit(100) })
    .addFunction('Charge', (scope) => {
      pays?.(scope.card);
      scope.paid = true;
    }, 'charge', 'Ask the bank for the money').retry(limit(1000, { attempts: 3, backoffMs: 200 }).retry ?? { attempts: 3 })
    .addDeciderFunction('Ship', async (scope) => {
      await inShip?.();
      return decide(scope, [{ when: { amount: { gt: 100 } }, then: 'air', label: 'Big order' }], 'road');
    }, 'ship', 'Pick the way', limit(100))
    .addFunctionBranch('air', 'By air', (scope) => { scope.way = 'by air'; }, 'Fly', limit(500))
    .addFunctionBranch('road', 'By road', (scope) => { scope.way = 'by road'; }, 'Drive', limit(300))
    .end()
    .contract({ input: { type: 'object', properties: { total: { type: 'number' }, cardNumber: { type: 'string' } }, required: ['total', 'cardNumber'] } })
    .build();
}
const chart = checkout();

/** The lines of the story about the card, without a rule and with one. */
async function secret(): Promise<{ open: string[]; hidden: string[] }> {
  const told = async (rule: boolean) => {
    const story = narrative();
    let read = '';
    const executor = new FlowChartExecutor(checkout({ pays: (card) => { read = card; } }));
    executor.attachCombinedRecorder(story);
    if (rule) executor.setRedactionPolicy({ keys: ['card', 'cardNumber'] });
    await executor.run({ input: INPUT });
    sure('box', read === INPUT.cardNumber); // the step itself reads the real one
    return story.getEntries().map(({ text }) => text.replace(/^Step \d+: /, '')).filter((text) => /^(Write|Read) (amount|card|paid)/.test(text)).slice(0, 4);
  };
  return { open: await told(false), hidden: await told(true) };
}

/** The slowest way through the chart, step by step. */
function time() {
  const { criticalPath, worstCaseMs, unbounded } = checkout({ timed: true }).timeBudget();
  sure('box', unbounded.length === 0);
  let from = 0;
  const steps = criticalPath.map(({ stageId, attempts, timeoutMs, backoffMs, worstMs }) => {
    const step = { name: { order: 'Order', charge: 'Charge', ship: 'Ship', air: 'By air' }[stageId]!, tries: attempts, limit: timeoutMs!, waits: backoffMs, worst: worstMs!, from };
    from += worstMs!;
    return step;
  });
  sure('box', from === worstCaseMs);
  return { steps, whole: from };
}

/** What an AI gets to know about the chart, and what it gets when it calls it. */
async function tool() {
  const { name, description, inputSchema } = chart.toMCPTool();
  const executor = new FlowChartExecutor(chart);
  await executor.run({ input: INPUT });
  const { way, paid } = executor.getSnapshot().sharedState as unknown as Checkout;
  return { name, description: description.split('\n').filter((line) => /^\d+\./.test(line)), input: inputSchema as { properties: Record<string, { type: string }> }, asks: INPUT, answer: { paid, way } };
}

/** What is in the file at the moment the third step is at work, which is all that a crash at that moment leaves. */
async function crash() {
  const folder = await mkdtemp(join(tmpdir(), 'footprint-'));
  const file = join(folder, 'orders.jsonl');
  try {
    const sink = fileSink(file);
    let kept: readonly unknown[] = [];
    const inShip = async () => { await sink.flush?.(); kept = readRecordFile(file).entries; };
    await new FlowChartExecutor(checkout({ inShip }), { sink }).run({ input: INPUT });
    await sink.close();
    const [log] = readStoredRecord(kept).logs.values();
    sure('box', log?.complete === false && readRecordFile(file).entries.length > kept.length);
    return (kept as { kind: string; bundle?: { stage: string; overwrite: object } }[]).filter(({ kind }) => kind !== 'note').map(({ kind, bundle }) => ({ kind, step: bundle?.stage ?? '', wrote: Object.keys(bundle?.overwrite ?? {}) }));
  } finally {
    await rm(folder, { recursive: true });
  }
}

/** The steps behind the value `way`, from the last one to the first one, and why each one is there. */
async function back() {
  const [executor, control] = [new FlowChartExecutor(chart), controlDepRecorder()];
  executor.attachCombinedRecorder(control);
  await executor.run({ input: INPUT });
  const { commitLog, executionTree } = executor.getSnapshot();
  const last = findLastWriter(commitLog, 'way')!;
  const nodes = flattenCausalDAG(causalChain(commitLog, last.runtimeStageId, keysReadFromExecutionTree(executionTree).lookup, { controlDeps: control.asLookup() })!);
  const steps = nodes.map(({ stageId }) => stageId);
  sure('box', steps.join() === 'air,ship,order');
  return { steps, why: nodes.flatMap(({ parentEdges = [] }) => parentEdges.map(({ kind, key }) => (kind === 'control' ? 'because of the rule' : `because of ${key}`))) };
}

export async function box() {
  return { secret: await secret(), time: time(), tool: await tool(), drawing: chart.toMermaid().split('\n'), crash: await crash(), back: await back() };
}
