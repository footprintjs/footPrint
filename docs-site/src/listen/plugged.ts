/** One run with four recorders plugged in: every event in order, who hears it, and what each recorder has after it. */
import { FlowChartExecutor, type CombinedRecorder } from 'footprintjs';
import { metrics, narrative } from 'footprintjs/recorders';
import { controlDepRecorder } from 'footprintjs/trace';
import { fork } from '../shapes/charts.ts';
import { sure, written } from '../shapes/tape.ts';
import { own } from './mine.ts';

/** The hooks this run can call. */
const HOOKS = ['onRunStart', 'onStageStart', 'onRead', 'onWrite', 'onStageEnd', 'onCommit', 'onDecision', 'onStageExecuted', 'onNext', 'onRunEnd'] as const;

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
export interface Plugged {
  readonly moments: readonly Moment[];
  readonly story: readonly Note[];
  readonly reasons: readonly Note[];
  readonly mine: readonly Note[];
  /** For each count: its values, each from an event on. */
  readonly counts: Readonly<Record<'reads' | 'writes' | 'commits', readonly Note[]>>;
}

type Event = { stageName?: string; runtimeStageId?: string; key?: string; value?: unknown; from?: string; to?: string; chosen?: string; traversalContext?: { runtimeStageId?: string; stageName?: string } };

/** What the matching rule saw: each key, and the value it had. */
const matched = (evidence: unknown): string => {
  const { rules } = evidence as { rules: { matched: boolean; conditions?: { key: string; actualSummary: string; result: boolean }[] }[] };
  return rules.filter((rule) => rule.matched).flatMap(({ conditions = [] }) => conditions.map(({ key, actualSummary, result }) => `${key} was ${actualSummary} ${result ? '✓' : '✗'}`)).join(', ');
};

export async function plugged(input: object): Promise<Plugged> {
  const [story, counts, reasons] = [narrative(), metrics(), controlDepRecorder()];
  const texts: string[] = [];
  const recorders = [story, counts, reasons, own((message) => void texts.push(message))] as CombinedRecorder[];
  const executor = new FlowChartExecutor(fork);
  for (const recorder of recorders) executor.attachCombinedRecorder(recorder);

  const moments: Moment[] = [];
  const has = { story: [] as Note[], reasons: [] as Note[], mine: [] as Note[], reads: [] as Note[], writes: [] as Note[], commits: [] as Note[] };
  const ran = new Set<string>();
  const keep = (notes: Note[], all: readonly string[]) => all.slice(notes.length).forEach((text) => notes.push({ after: moments.length - 1, text }));
  const count = (notes: Note[], value: number) => { if (notes.at(-1)?.text !== String(value)) notes.push({ after: Math.max(0, moments.length - 1), text: String(value) }); };
  // plugged in last, so it finds the others when they are done with the event
  const last = (hook: string) => (event: Event) => {
    const id = event.runtimeStageId ?? event.traversalContext?.runtimeStageId ?? '';
    const run = !id || id.startsWith('__root__');
    const [step, name] = run ? ['', 'the run'] : [id, event.stageName ?? event.traversalContext?.stageName ?? ''];
    const what = event.key ? `${event.key} = ${written(event.value)}` : hook === 'onNext' ? `then ${event.to}` : hook === 'onDecision' ? `takes ${event.chosen}` : name;
    moments.push({ hook, step, name, what, hears: recorders.map((one) => typeof (one as unknown as Record<string, unknown>)[hook] === 'function') });
    if (step) ran.add(step);
    keep(has.story, story.getEntries().map(({ text }) => text));
    keep(has.reasons, [
      ...reasons.getDecisions().flatMap(({ deciderRuntimeStageId, chosen, ruleLabel, evidence }) => [
        `${deciderRuntimeStageId} chose ${chosen}.`,
        `The rule: ${ruleLabel}. ${matched(evidence)}`,
      ]),
      ...[...ran].flatMap((one) => { const why = reasons.lookup(one); return why ? [`${one} ran because of ${why.deciderId}.`] : []; }),
    ]);
    keep(has.mine, texts);
    count(has.reads, counts.reads());
    count(has.writes, counts.writes());
    count(has.commits, counts.commits());
  };
  count(has.reads, 0);
  count(has.writes, 0);
  count(has.commits, 0);
  executor.attachCombinedRecorder({ id: 'last', ...Object.fromEntries(HOOKS.map((hook) => [hook, last(hook)])) } as CombinedRecorder);
  await executor.run({ input });
  sure('plugged', moments.length === 19 && has.reasons.length === 3 && has.mine.length === 1 && has.story.length > 5);
  return { moments, story: has.story, reasons: has.reasons, mine: has.mine, counts: { reads: has.reads, writes: has.writes, commits: has.commits } };
}
