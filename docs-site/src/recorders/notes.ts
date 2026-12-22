/** What each recorder of the library wrote about the long order. All of it comes from the recorders themselves. */
import { metrics, narrative, windowed } from 'footprintjs/recorders';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { steps as chart } from '../kinds/charts.ts';
import { sure } from '../kinds/tape.ts';
import { recorded } from '../long-order/run.ts';

/** How to plug in two recorders and read them. The page shows it, and it runs here. */
async function plug(): Promise<void> {
  const input = { prices: [149] };
  // #region plug
  const story = narrative();
  const counts = metrics();

  await chart
    .recorder(story)
    .recorder(counts)
    .run({ input });

  story.getEntries(); // the run, told in sentences
  counts.writes(); // how often it wrote
  // #endregion
  sure('the notes', story.getEntries().length > 3 && counts.writes() === 3);
}

/** What `windowed(3)` keeps of a loop with 40 rounds. */
async function long(): Promise<string[]> {
  const rounds = flowChart<{ round: number }>('Try', (scope) => {
    scope.round = (scope.round ?? 0) + 1;
    if (scope.round === 40) scope.$break();
  }, 'try').loopTo('try').build();
  const short = windowed(3);
  const executor = new FlowChartExecutor(rounds);
  executor.attachFlowRecorder(short);
  await executor.run();
  return short.getSentences().filter((text) => /pass|omitted/.test(text));
}

/** The turns of the story, without the small steps between them. */
const TURNS = ['fork', 'selector', 'condition', 'loop', 'pause', 'resume', 'attempt', 'emit'];
const plain = (text: string) => text.trim().replace(/^\[[^\]]+\]: /, '').replace(/ in \d+ms(?= \(|\.)/, '');
/** A small object as a person would write it in code. */
const code = (value: unknown) => JSON.stringify(value).replace(/"(\w+)":/g, '$1: ').replaceAll(',', ', ').replace(/^\{/, '{ ').replace(/\}$/, ' }');

async function read() {
  await plug();
  const { calls: { all }, story, counts, reasons, tries, doors, map, rung } = await recorded();
  const said = story.getEntries();

  const [reason] = reasons.getDecisions();
  const [rule] = reason!.evidence!.rules;
  const [saw] = rule!.type === 'filter' ? rule!.conditions : [];
  sure('the reasons', reason!.chosen === 'Express' && Boolean(rule?.matched) && Boolean(saw));

  const [target] = tries.byTarget().values();
  const { attempts } = tries.series(all.find(({ hook }) => hook === 'onAttempt')!.id);
  sure('the tries', attempts.length === target!.count);

  const pay = doors.getBoundaries().filter(({ subflowName }) => subflowName === 'Pay');
  sure('the doors', pay.length === 2);

  const ways = new Map<string, string[]>();
  for (const { id, name } of map.getTopology().nodes) {
    // the inner flows are nodes too, but their branches already stand for them
    const [, kind, step] = /^(fork|decision|attempts)-(.+#\d+)/.exec(id) ?? [];
    if (kind && step) ways.set(kind + step, [...(ways.get(kind + step) ?? []), name.replace(/^.*\//, '').replace(/^Pack each /, '')]);
  }

  return {
    story: said.filter(({ type }) => TURNS.includes(type)).map(({ text }) => plain(text)),
    sentences: said.length,
    counts: { reads: counts.reads(), writes: counts.writes(), commits: counts.commits() },
    reasons: [`Shipping chose ${reason!.chosen}`, `because “${rule!.label}”`, `${saw!.key} ${saw!.actualSummary} ${saw!.op} ${String(saw!.threshold)} ✓`],
    tries: [target!.target, ...attempts.map(({ attempt, outcome, category, next }) => `try ${attempt} ${outcome}${category ? ` (${category})` : ''}, next: ${next}`), `${target!.count} tries, ${target!.retries} retry, ${target!.gaveUp} gave up`],
    doors: pay.map(({ phase, payload }) => `${phase === 'entry' ? 'in ' : 'out'} ${code(payload)}`),
    map: [...ways.values()],
    long: await long(),
    rung,
  };
}

let once: ReturnType<typeof read> | undefined;
export const notes = () => (once ??= read());
