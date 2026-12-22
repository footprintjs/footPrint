/**
 * One recorded run of each kind of flow: the names in its picture, and what the record says about it. `said` stops the
 * build when a run no longer looks like its picture.
 */
import { frames, shows, type Label, type Scene, type Walked } from '../model/places.ts';
import { again, aside, ask, each, fork, inside, loop, several, steps, stream, together } from './charts.ts';
import type { KindId } from './kinds.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';

export interface Said {
  readonly scene: Scene;
  /** What the picture shows, for readers who cannot see it. */
  readonly labels: readonly Label[];
  /** Sentences that the narrative wrote during the run. */
  readonly lines: readonly string[];
}

interface Node { readonly id: string; readonly name: string; readonly next?: Node; readonly children?: readonly Node[]; readonly subflowStructure?: Node }
/** The names of all steps of a chart, from the chart itself. */
function namesOf(chart: { readonly buildTimeStructure: unknown }): Map<string, string> {
  const names = new Map<string, string>();
  const visit = (node?: Node) => {
    if (!node || names.has(node.id)) return;
    names.set(node.id, node.name);
    visit(node.subflowStructure);
    node.children?.forEach(visit);
    visit(node.next);
  };
  visit(chart.buildTimeStructure as Node);
  return names;
}

/** How often each step ran, as one hook counted it. */
const count = (ids: readonly string[]): Walked => Object.fromEntries([...new Set(ids)].map((id) => [id, ids.filter((one) => one === id).length]));
/** A sentence without the number of its step. */
const plain = (text: string) => text.replace(/^Step \d+: /, '').replace(/^Stage \d+: /, '');

type Tell = () => Promise<Omit<Said, 'labels'> & { readonly names: ReadonlyMap<string, string>; readonly sides?: Readonly<Record<string, Label['side']>>; readonly says?: Readonly<Record<string, string>> }>;
const TELL: Readonly<Record<KindId, Tell>> = {
  async steps() {
    const run = await tape(steps, { input: { prices: [99, 50] } });
    shows('steps', count(order(run, 'onStageEnd')));
    return { scene: 'steps', names: namesOf(steps), lines: ['add', 'tier', 'day'].map((id, i) => plain(sentence(run, 'step', id, i ? 1 : 0))) };
  },
  async together() {
    const run = await tape(together);
    shows('together', count(order(run, 'onStageEnd')));
    sure('together', order(run, 'onStageEnd').join() === 'order,stock,address,card,confirm');
    return { scene: 'together', names: namesOf(together), lines: [sentence(run, 'fork'), plain(sentence(run, 'stage', 'confirm'))] };
  },
  async several() {
    const run = await tape(several);
    shows('several', count(order(run, 'onStageStart')));
    return { scene: 'several', names: namesOf(several), sides: { read: 'above', extras: 'corner' }, says: { cool: 'not taken' }, lines: [sentence(run, 'selector')] };
  },
  async each() {
    const run = await tape(each);
    const items = JSON.parse(wrote(run, 'open', 'items')[0]!) as string[];
    shows('each', { ...count(order(run, 'onStageStart').filter((id) => id === 'open' || id === 'send')), pack: items.length });
    sure('each', order(run, 'onSubflowExit').join() === 'pack~1,pack~2,pack~0');
    return { scene: 'each', names: namesOf(each), lines: [sentence(run, 'fork'), plain(sentence(run, 'step', 'send', 1))] };
  },
  async loop() {
    const run = await tape(loop);
    shows('loop', count(order(run, 'onStageStart')));
    sure('loop', wrote(run, 'check', 'score').join() === '4,7,9' && order(run, 'onBreak').length === 1);
    return { scene: 'loop', names: namesOf(loop), lines: [sentence(run, 'loop', 'check'), sentence(run, 'loop', 'check', 1), sentence(run, 'break')] };
  },
  async ask() {
    const run = await tape(ask, { answer: { approved: true } });
    const kept = JSON.parse(run.kept ?? '{}') as { pausedStageId?: string; pauseData?: { question: string } };
    sure('ask', kept.pausedStageId === 'person' && wrote(run, 'pay', 'refund')[0] === 'sent');
    // the picture is the moment while it waits: the last step has not run
    const before = run.heard.slice(0, run.heard.findIndex(({ hook }) => hook === 'onPause'));
    shows('ask', count(order({ ...run, heard: before }, 'onStageStart')));
    return { scene: 'ask', names: namesOf(ask), says: { person: `“${kept.pauseData!.question}”`, pay: 'waits' }, lines: [sentence(run, 'pause'), sentence(run, 'resume')] };
  },
  async inside() {
    const run = await tape(inside);
    const ran = order(run, 'onStageStart');
    sure('inside', ran.join() === 'add,pay/check,pay/charge,send');
    shows('inside', { add: 1, pay: ran.filter((id) => id.startsWith('pay/')).length, send: 1 });
    const names = namesOf(inside);
    return { scene: 'inside', names, says: { pay: 'a flow of its own' }, lines: [sentence(run, 'subflow', 'pay'), sentence(run, 'subflow', 'pay', 1)] };
  },
  async again() {
    let calls = 0;
    const run = await tape(again(async () => { if ((calls += 1) < 3) throw new Error('the bank did not answer'); return true; }));
    const tries = order(run, 'onAttempt').length;
    sure('again', tries === calls && wrote(run, 'charge', 'paid').join() === 'true');
    shows('again', { add: 1, charge: [tries, 1] });
    return { scene: 'again', names: namesOf(again(async () => true)), says: { charge: `${tries} tries` }, lines: Array.from({ length: tries }, (_, i) => sentence(run, 'attempt', 'charge', i).replace(/ in \d+ms(?= \(|\.)/, '')) };
  },
  async fork() {
    const run = await tape(fork, { input: { total: 149 } });
    shows('fork', count(order(run, 'onStageStart')));
    return { scene: 'fork', names: namesOf(fork), sides: { tier: 'above', pick: 'corner' }, says: { standard: 'not taken' }, lines: [sentence(run, 'condition')] };
  },
  async aside() {
    const run = await tape(aside);
    shows('aside', { take: 1, mail: 1, thanks: 1 });
    sure('aside', order(run, 'onStageStart').join() === 'take,mail,thanks');
    return { scene: 'aside', names: namesOf(aside), sides: { take: 'above', thanks: 'above' }, lines: [plain(sentence(run, 'stage', 'mail')), plain(sentence(run, 'stage', 'thanks'))] };
  },
  async stream() {
    const run = await tape(stream);
    shows('stream', count(order(run, 'onStageStart')));
    const words = run.heard.filter(({ hook }) => hook === 'onToken').map(({ value }) => value!);
    sure('stream', words.length === 4 && words.join('') === wrote(run, 'answer', 'answer')[0]);
    return { scene: 'stream', names: namesOf(stream), lines: [plain(sentence(run, 'stage', 'answer')), plain(sentence(run, 'step', 'answer'))] };
  },
};

const known = new Map<KindId, Promise<Said>>();
export function said(id: KindId): Promise<Said> {
  const tell = async (): Promise<Said> => {
    const { scene, names, lines, sides = {}, says = {} } = await TELL[id]();
    const labels = Object.entries(frames(scene)).map(([at, { prints }]): Label => {
      const name = names.get(at);
      if (!name) throw new Error(`The chart of "${id}" has no step "${at}".`);
      return { at, side: sides[at] ?? 'below', name, quiet: !prints, ...(says[at] && { says: says[at] }) };
    });
    return { scene, labels, lines };
  };
  return known.get(id) ?? known.set(id, tell()).get(id)!;
}
