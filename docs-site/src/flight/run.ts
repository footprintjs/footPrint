/** One flight: a run with four recorders on board. Every event in order, who hears it, and what each recorder has after it. */
import { decide, flowChart, FlowChartExecutor, type CombinedRecorder } from 'footprintjs';
import { metrics, narrative } from 'footprintjs/recorders';
import { QualityRecorder } from 'footprintjs/trace';
import { clock } from '../kinds/clock.ts';
import { sure, written } from '../kinds/tape.ts';
import { own } from './alarm.ts';

/** The hooks this run can call. */
const HOOKS = ['onRunStart', 'onStageStart', 'onRead', 'onWrite', 'onStageEnd', 'onCommit', 'onDecision', 'onAttempt', 'onStageRetry', 'onStageExecuted', 'onNext', 'onRunEnd'] as const;
/** How long the courier thinks before each answer, in ms. The page says that this is our doing. */
const THINKS = 40;

export interface Moment {
  readonly hook: string;
  /** The step it happens in, and the name of that step. The run itself has none. */
  readonly step: string;
  readonly name: string;
  /** What happened, in a few words. */
  readonly what: string;
  /** For each recorder: does it have this hook? */
  readonly hears: readonly boolean[];
}
/** Something a recorder has from one event on. */
export interface Note { readonly after: number; readonly text: string }
export interface Flown {
  readonly moments: readonly Moment[];
  readonly log: readonly Note[];
  readonly checks: readonly Note[];
  /** For each count: its values, each from an event on. */
  readonly counts: Readonly<Record<'reads' | 'writes' | 'commits', readonly Note[]>>;
  readonly alarms: readonly Note[];
}

type Event = {
  stageName?: string; runtimeStageId?: string; key?: string; value?: unknown; to?: string; chosen?: string;
  record?: { attempt: number; outcome: string }; traversalContext?: { runtimeStageId?: string; stageName?: string };
};

/** The order from the top of the page is on its way. Express asks a courier, and may ask twice. */
interface Shipping { tier: string; ship: string }
const plan = (courier: (how: string) => Promise<string>) => flowChart<Shipping>('Set tier', (scope) => {
  const { total } = scope.$getArgs<{ total: number }>();
  scope.tier = total > 100 ? 'premium' : 'standard';
}, 'tier')
  .addDeciderFunction('Pick shipping', (scope) => decide(scope, [
    { when: { tier: { eq: 'premium' } }, then: 'express', label: 'Premium' },
  ], 'standard'), 'pick')
    .addFunctionBranch('express', 'Express', async (scope) => {
      scope.ship = await courier('by air');
    }, undefined, { retry: { attempts: 2 } })
    .addFunctionBranch('standard', 'Standard', (scope) => {
      scope.ship = 'by road';
    })
    .setDefault('standard')
    .end()
  .build();

/** What each step has to touch, or it did not do its work. The rule is ours: a check knows what the app is for. */
const NEEDS: Readonly<Record<string, string>> = { tier: 'tier', pick: 'tier', express: 'ship' };

export async function flown(): Promise<Flown> {
  const time = clock();
  const texts: string[] = [];
  const [log, counts] = [narrative(), metrics()];
  const check = new QualityRecorder((_, { stageId, keysRead, keysWritten }) => ({ score: [...keysRead, ...keysWritten].includes(NEEDS[stageId]!) ? 1 : 0 }));
  const recorders = [log, check, counts, own(({ message }) => void texts.push(message))] as CombinedRecorder[];
  let asked = 0;
  const executor = new FlowChartExecutor(plan(async (how) => {
    await time.wait(THINKS);
    if ((asked += 1) === 1) throw new Error('The courier does not answer');
    return how;
  }));
  for (const recorder of recorders) executor.attachCombinedRecorder(recorder);

  const moments: Moment[] = [];
  const has = { log: [] as Note[], checks: [] as Note[], alarms: [] as Note[], reads: [] as Note[], writes: [] as Note[], commits: [] as Note[] };
  const steps: string[] = [];
  const keep = (notes: Note[], all: readonly string[]) => all.slice(notes.length).forEach((text) => notes.push({ after: moments.length - 1, text }));
  const count = (notes: Note[], value: number) => { if (notes.at(-1)?.text !== String(value)) notes.push({ after: Math.max(0, moments.length - 1), text: String(value) }); };
  const says = (hook: string, name: string, { key, value, to, chosen, record }: Event) => {
    if (key) return `${key} = ${written(value)}`;
    if (hook === 'onRunStart') return 'it starts';
    if (hook === 'onRunEnd') return 'it is over';
    if (hook === 'onNext') return `then ${to}`;
    if (hook === 'onDecision') return `takes ${chosen}`;
    if (hook === 'onAttempt') return `try ${record!.attempt} ${record!.outcome === 'ok' ? 'worked' : 'failed'}`;
    return hook === 'onStageRetry' ? 'tries again' : name;
  };
  // plugged in last, so it finds the others when they are done with the event
  const last = (hook: string) => (event: Event) => {
    const id = event.runtimeStageId ?? event.traversalContext?.runtimeStageId ?? '';
    const run = !id || id.startsWith('__root__');
    const [step, name] = run ? ['', 'the run'] : [id, event.stageName ?? event.traversalContext?.stageName ?? ''];
    moments.push({ hook, step, name, what: says(hook, name, event), hears: recorders.map((one) => typeof (one as unknown as Record<string, unknown>)[hook] === 'function') });
    if (step && !steps.includes(step)) steps.push(step);
    keep(has.log, log.getEntries().map(({ text }) => text));
    keep(has.checks, steps.flatMap((one) => {
      const found = check.getByKey(one);
      return found ? [`${found.score ? '✓' : '✗'} ${found.stageName} ${found.keysWritten.length ? `wrote ${found.keysWritten.join(', ')}` : `read ${found.keysRead.join(', ')}`}`] : [];
    }));
    keep(has.alarms, texts);
    count(has.reads, counts.reads());
    count(has.writes, counts.writes());
    count(has.commits, counts.commits());
  };
  for (const notes of [has.reads, has.writes, has.commits]) count(notes, 0);
  executor.attachCombinedRecorder({ id: 'last', ...Object.fromEntries(HOOKS.map((hook) => [hook, last(hook)])) } as CombinedRecorder);
  await time.run(() => executor.run({ input: { total: 149 } }));
  sure('flight', moments.length === 23 && has.alarms.length === 1 && has.checks.length === 3 && has.checks.every(({ text }) => text.startsWith('✓')) && has.log.length > 8);
  return { moments, log: has.log, checks: has.checks, alarms: has.alarms, counts: { reads: has.reads, writes: has.writes, commits: has.commits } };
}
