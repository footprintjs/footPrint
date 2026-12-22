/** What each recorder wrote about the order, and when. All of it comes from the recorders themselves. */
import { metrics, narrative, windowed } from 'footprintjs/recorders';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import type { HookName } from '../../../src/lib/recorder/hooks.ts';
import { Track } from '../motion/track.ts';
import { steps as chart } from '../shapes/charts.ts';
import type { ShapeId } from '../shapes/shapes.ts';
import { sure } from '../shapes/tape.ts';
import { recorded } from '../street/run.ts';
import { roll } from '../street/roll.ts';

/** Tally marks: four strokes side by side, and the fifth one across them. Sizes in the units of their drawing. */
export const TALLY = { stroke: 5, group: 30, high: 17 } as const;

/** Seconds for one column of the run, for reading what was written, and for clearing the pages. */
const [BEAT, REST, CLEAR] = [0.1, 8, 0.5];

/** A line in a notebook: when it is written, and which part of the street it is about. */
export interface Line { readonly at: number; readonly text: string; readonly part?: ShapeId | undefined }
/** A place on the map: its name, where it is, and when the run came to it. */
export interface Spot { readonly name: string; readonly x: number; readonly y: number; readonly at: number; readonly part: ShapeId | undefined }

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
  sure('books', story.getEntries().length > 3 && counts.writes() === 3);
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

export async function books() {
  await plug();
  const { calls: { all }, story, counts, reasons, tries, doors, map, rung } = await recorded();
  const run = roll(all, BEAT);
  const nth = (hook: HookName, id: string, skip = 0): number => {
    const found = all.flatMap((call, i) => (call.hook === hook && call.id === id ? [i] : []))[skip];
    if (found === undefined) throw new Error(`The order has no ${hook} at ${id}.`);
    return found;
  };
  const line = (text: string, hook: HookName, id: string, skip = 0): Line => { const i = nth(hook, id, skip); return { at: run.at(i), text, part: run.part(i) }; };

  // the story: its turns, without the small steps between them
  const HOOK: Readonly<Record<string, HookName>> = { stage: 'onStageStart', fork: 'onFork', selector: 'onSelected', condition: 'onDecision', loop: 'onLoop', pause: 'onPause', resume: 'onResume', attempt: 'onAttempt', emit: 'onEmit' };
  const said = story.getEntries();
  const seen = new Map<string, number>();
  const turns = said.flatMap(({ type, text, runtimeStageId: id }, i) => {
    const hook = HOOK[type];
    if (!hook || !id || (type === 'stage' && i > 0)) return [];
    const skip = seen.get(`${type} ${id}`) ?? 0;
    seen.set(`${type} ${id}`, skip + 1);
    return [line(text.trim().replace(/^\[[^\]]+\]: /, '').replace(/^Stage \d+: /, '').replace(/ in \d+ms(?= \(|\.)/, ''), hook, id, skip)];
  });

  // the counts: how each number grew
  const grows = (hook: HookName, whole: number) => {
    const at = all.flatMap((call, i) => (call.hook === hook ? [run.at(i)] : []));
    sure('books', at.length === whole);
    return { whole, at };
  };
  const { reads, writes, commits } = { reads: grows('onRead', counts.reads()), writes: grows('onWrite', counts.writes()), commits: grows('onCommit', counts.commits()) };

  const [reason] = reasons.getDecisions();
  const [rule] = reason!.evidence!.rules;
  sure('books', reason!.chosen === 'Express' && Boolean(rule?.matched));
  const [saw] = rule!.type === 'filter' ? rule!.conditions : [];
  const because = [`Shipping chose ${reason!.chosen}`, `because "${rule!.label}"`, `${saw!.key} ${saw!.actualSummary} ${saw!.op} ${String(saw!.threshold)} ✓`]
    .map((text, i): Line => { const one = line(text, 'onDecision', reason!.deciderRuntimeStageId); return { ...one, at: one.at + i * 0.3 }; });

  const [target] = tries.byTarget().values();
  const { attempts: rows } = tries.series(all.find(({ hook }) => hook === 'onAttempt')!.id);
  const ended = all.flatMap((call, i) => (call.hook === 'onAttempt' ? [run.at(i)] : []));
  sure('books', rows.length === target!.count && rows.length === ended.length);
  const tried = rows.map(({ attempt, outcome, category, next }, i) => ({ at: ended[i]!, good: outcome === 'ok', text: `try ${attempt} ${outcome}${category ? ` (${category})` : ''}, next: ${next}` }));

  const pay = doors.getBoundaries().filter(({ subflowName }) => subflowName === 'Pay');
  const shown = (value: unknown) => JSON.stringify(value).replace(/"(\w+)":/g, '$1: ').replaceAll(',', ', ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
  const through = pay.map(({ phase, payload }) => line(`${phase === 'entry' ? 'in ' : 'out'} ${shown(payload)}`, phase === 'entry' ? 'onSubflowEntry' : 'onSubflowExit', 'pay#22'));
  sure('books', through.length === 2);

  const end = run.end;
  const seconds = Math.ceil((end + REST + CLEAR + 0.1) * 10) / 10;
  return {
    seconds,
    /** All of it is written. */
    still: end + 1,
    run,
    calls: all,
    /** A line goes from pencil to ink, from the left to the right, and back to pencil at the end. */
    written: (at: number, long = 0.4): Track => new Track({ ink: 0 }).to(at, long, { ink: 1 }, 'even').to(end + REST, CLEAR, { ink: 0 }),
    /** A road is drawn from the left to the right, and goes at the end. */
    drawn: (at: number, long = 0.4): Track => new Track({ open: 0 }).to(at, long, { open: 1 }, 'even').to(end + REST, CLEAR, { o: 0 }),
    /** A thing that pops up. */
    pops: (at: number): Track => new Track({ o: 0, s: 0.4 }).to(at, 0.3, { o: 1, s: 1 }, 'back').to(end + REST, CLEAR, { o: 0 }),
    /** Uncovers one tally mark at each of these moments: the strokes, and what goes across four of them. */
    tallied: (at: readonly number[], across: boolean): Track => {
      const wide = Math.ceil(at.length / 5) * TALLY.group;
      return at.reduce((track, one, i) => {
        const [group, nth] = [Math.floor(i / 5), i % 5];
        if (across !== (nth === 4)) return track;
        return track.to(one, 0.05, { open: (group * TALLY.group + (across ? TALLY.group - 3 : (nth + 1) * TALLY.stroke + 1)) / wide });
      }, new Track({ open: 0 })).to(end + REST, CLEAR, { o: 0 });
    },
    played: run.over('open', 1, REST, CLEAR),
    head: run.over('pan', -100, REST, CLEAR),
    turns,
    sentences: said.length,
    counted: [['reads', reads], ['writes', writes], ['commits', commits]] as const,
    because,
    tries: { of: target!.target, tried, count: target!.count, retries: target!.retries, gaveUp: target!.gaveUp },
    through,
    map: spots(map.getTopology(), nth, run),
    long: await long(),
    rung: rung.map((text) => line(text, 'onWrite', 'order#0', 1)),
  };
}

/** The map: the places where the way splits or picks, from the left to the right in the order of the run. */
function spots({ nodes }: { nodes: readonly { readonly id: string; readonly name: string }[] }, nth: (hook: HookName, id: string) => number, run: ReturnType<typeof roll>) {
  const HOOK: Readonly<Record<string, HookName>> = { fork: 'onFork', decision: 'onDecision', attempts: 'onAttempt' };
  const groups = new Map<string, { at: number; part: ShapeId | undefined; names: string[] }>();
  for (const { id, name } of nodes) {
    const [, kind, step] = /^(fork|decision|attempts)-(.+#\d+)/.exec(id) ?? [];
    if (!kind || !step) continue; // the inner flows themselves, which their branches already stand for
    const i = nth(HOOK[kind]!, step);
    const group = groups.get(kind + step) ?? groups.set(kind + step, { at: run.at(i), part: run.part(i), names: [] }).get(kind + step)!;
    group.names.push(name.replace(/^.*\//, '').replace(/^Pack each /, ''));
  }
  const inOrder = [...groups.values()].sort((a, b) => a.at - b.at);
  return inOrder.map(({ at, part, names }, i) => ({
    at,
    x: i,
    spots: names.map((name, k): Spot => ({ name, x: i, y: k - (names.length - 1) / 2, at: at + 0.15 + k * 0.08, part })),
  }));
}
