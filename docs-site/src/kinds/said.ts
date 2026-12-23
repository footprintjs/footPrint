/** One recorded run of each kind of flow, and what the narrative wrote about it. The build stops when a run is no longer what the page says about it. */
import { again, aside, ask, each, fork, inside, loop, several, steps, stream, together } from './charts.ts';
import type { KindId } from './kinds.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';

/** A sentence without the number of its step. */
const plain = (text: string) => text.replace(/^Step \d+: /, '').replace(/^Stage \d+: /, '');

const TELL: Readonly<Record<KindId, () => Promise<readonly string[]>>> = {
  async steps() {
    const run = await tape(steps, { input: { prices: [99, 50] } });
    return ['add', 'tier', 'day'].map((id, i) => plain(sentence(run, 'step', id, i ? 1 : 0)));
  },
  async together() {
    const run = await tape(together);
    sure('together', order(run, 'onStageEnd').join() === 'order,stock,address,card,confirm');
    return [sentence(run, 'fork'), plain(sentence(run, 'stage', 'confirm'))];
  },
  async several() {
    const run = await tape(several);
    return [sentence(run, 'selector')];
  },
  async each() {
    const run = await tape(each);
    sure('each', order(run, 'onSubflowExit').join() === 'pack~1,pack~2,pack~0');
    return [sentence(run, 'fork'), plain(sentence(run, 'step', 'send', 1))];
  },
  async loop() {
    const run = await tape(loop);
    sure('loop', wrote(run, 'check', 'score').join() === '4,7,9' && order(run, 'onBreak').length === 1);
    return [sentence(run, 'loop', 'check'), sentence(run, 'loop', 'check', 1), sentence(run, 'break')];
  },
  async ask() {
    const run = await tape(ask, { answer: { approved: true } });
    const kept = JSON.parse(run.kept ?? '{}') as { pausedStageId?: string; pauseData?: { question: string } };
    sure('ask', kept.pausedStageId === 'person' && wrote(run, 'pay', 'refund')[0] === 'sent');
    return [sentence(run, 'pause'), sentence(run, 'resume')];
  },
  async inside() {
    const run = await tape(inside);
    const ran = order(run, 'onStageStart');
    sure('inside', ran.join() === 'add,pay/check,pay/charge,send');
    return [sentence(run, 'subflow', 'pay'), sentence(run, 'subflow', 'pay', 1)];
  },
  async again() {
    let calls = 0;
    const run = await tape(again(async () => { if ((calls += 1) < 3) throw new Error('the bank did not answer'); return true; }));
    const tries = order(run, 'onAttempt').length;
    sure('again', tries === calls && wrote(run, 'charge', 'paid').join() === 'true');
    return Array.from({ length: tries }, (_, i) => sentence(run, 'attempt', 'charge', i).replace(/ in \d+ms(?= \(|\.)/, ''));
  },
  async fork() {
    const run = await tape(fork, { input: { total: 149 } });
    return [sentence(run, 'condition')];
  },
  async aside() {
    const run = await tape(aside);
    sure('aside', order(run, 'onStageStart').join() === 'take,mail,thanks');
    return [plain(sentence(run, 'stage', 'mail')), plain(sentence(run, 'stage', 'thanks'))];
  },
  async stream() {
    const run = await tape(stream);
    const words = run.heard.filter(({ hook }) => hook === 'onToken').map(({ value }) => value!);
    sure('stream', words.length === 4 && words.join('') === wrote(run, 'answer', 'answer')[0]);
    return [plain(sentence(run, 'stage', 'answer')), plain(sentence(run, 'step', 'answer'))];
  },
};

const known = new Map<KindId, Promise<readonly string[]>>();
/** The sentences that the narrative wrote during the run. */
export const said = (id: KindId): Promise<readonly string[]> => known.get(id) ?? known.set(id, TELL[id]()).get(id)!;
