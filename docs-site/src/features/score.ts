/** The whole order as a score: a row for each hook, and a mark for each call, in the order in which the calls came. */
import { HOOK_NAMES, type HookName } from '../../../src/lib/recorder/hooks.ts';
import { Track } from '../motion/track.ts';
import type { ShapeId } from '../shapes/shapes.ts';
import type { Call } from '../street/calls.ts';
import { roll } from '../street/roll.ts';

/** All hooks of the library, and when the flow calls each of them. */
export const GROUPS: readonly { readonly name: string; readonly hooks: readonly (readonly [hook: HookName, when: string])[] }[] = [
  { name: 'The run', hooks: [['onRunStart', 'a run begins, or goes on'], ['onPause', 'it stops and waits'], ['onResume', 'the answer is here'], ['onRunEnd', 'it came to its end'], ['onRunFailed', 'it ended with an error']] },
  { name: 'A step', hooks: [['onStageStart', 'a step begins'], ['onStageEnd', 'its function is done'], ['onStageExecuted', 'the step is over'], ['onNext', 'the next step comes'], ['onBreak', 'a step called $break()']] },
  { name: 'Its data', hooks: [['onRead', 'a step read a value'], ['onWrite', 'a step wrote a value'], ['onCommit', 'its changes are in the log']] },
  { name: 'The way', hooks: [['onDecision', 'a fork picked its way'], ['onSelected', 'several ways were picked'], ['onFork', 'the way splits'], ['onLoop', 'back for another round'], ['onSubflowEntry', 'into an inner flow'], ['onSubflowExit', 'and out of it again'], ['onSubflowRegistered', 'a flow joined while it ran']] },
  { name: 'Trouble', hooks: [['onAttempt', 'one try ended, good or bad'], ['onStageRetry', 'it will be tried again'], ['onThrottled', 'a service said "slow down"'], ['onError', 'a step failed']] },
  { name: 'Your own', hooks: [['onEmit', 'a step called $emit()']] },
];

/** The space between two groups, in rows. */
export const GAP = 0.5;
/** Seconds for one column, after the last one, and for the way back. */
const [BEAT, REST, BACK] = [0.13, 2.4, 0.6];

export interface Score {
  readonly seconds: number;
  readonly still: number;
  readonly columns: number;
  readonly rows: number;
  /** The marks of each part of the street, as one path. */
  readonly marks: readonly { readonly id: ShapeId | undefined; readonly d: string }[];
  /** Where the night is, in columns. */
  readonly night: readonly [from: number, to: number];
  readonly counts: ReadonlyMap<HookName, number>;
  readonly lights: ReadonlyMap<HookName, Track>;
  /** The name of the part that the head is in. */
  readonly parts: readonly { readonly id: ShapeId | undefined; readonly light: Track }[];
  /** Uncovers what was played, moves the head over the roll, and moves the roll under the head on a small window. */
  readonly played: Track;
  readonly head: Track;
  readonly roll: Track;
  readonly code: readonly (readonly [at: number, text: string])[];
}

/** Some calls tell more than others. The caption shows the ones that tell the most, and each one long enough to be seen. */
const TELLS: Readonly<Partial<Record<HookName, number>>> = { onWrite: 1, onSubflowEntry: 1, onFork: 2, onSelected: 3, onDecision: 3, onLoop: 3, onPause: 3, onResume: 3, onAttempt: 2, onStageRetry: 3, onEmit: 3, onRunEnd: 3 };
const SHOWN = 0.6;

export function score(calls: readonly Call[]): Score {
  const hooks = GROUPS.flatMap((group) => group.hooks.map(([hook]) => hook));
  if ([...hooks].sort().join() !== [...HOOK_NAMES].sort().join()) throw new Error('The score does not have the hooks of the library, each of them once.');
  const row = new Map<HookName, number>();
  GROUPS.reduce((top, group) => group.hooks.reduce((y, [hook]) => (row.set(hook, y), y + 1), top) + GAP, 0);

  const played = roll(calls, BEAT);
  const { at, column, end } = played;
  const sleeps = calls.findLastIndex(({ hook }) => hook === 'onPause');

  const marks = new Map<ShapeId | undefined, string>();
  const spans = new Map<ShapeId | undefined, [number, number][]>();
  const heard = new Map<HookName, [number, number][]>(HOOK_NAMES.map((hook) => [hook, []]));
  let code: { at: number; text: string; tells: number }[] = [];
  calls.forEach((call, i) => {
    const id = played.part(i);
    marks.set(id, `${marks.get(id) ?? ''}M${column(i) + 0.14} ${row.get(call.hook)! + 0.16}h.72v.68h-.72z`);
    const mine = spans.get(id) ?? spans.set(id, []).get(id)!;
    const ends = i === sleeps ? at(i + 1) - BEAT / 2 : at(i) + BEAT / 2;
    if (mine.at(-1) && at(i) - mine.at(-1)![1] < BEAT) mine.at(-1)![1] = ends;
    else mine.push([at(i) - BEAT / 2, ends]);
    heard.get(call.hook)!.push([at(i) - 0.02, at(i) + 0.12]);
    const tells = TELLS[call.hook] ?? 0;
    if (!tells) return;
    if (code.length && at(i) - code.at(-1)!.at < SHOWN) {
      if (tells <= code.at(-1)!.tells) return;
      code = code.slice(0, -1);
    }
    code.push({ at: at(i), text: call.code, tells });
  });

  const seconds = Math.ceil((end + REST + BACK + 0.1) * 10) / 10;
  return {
    seconds,
    still: at(sleeps) + 0.4,
    columns: played.columns,
    rows: hooks.length + (GROUPS.length - 1) * GAP,
    marks: [...marks].map(([id, d]) => ({ id, d })),
    night: played.night,
    counts: new Map([...heard].map(([hook, all]) => [hook, all.length])),
    lights: new Map([...heard].map(([hook, all]) => [hook, Track.spans(all, { on: 0.04, off: 0.22 })])),
    parts: [...spans].map(([id, all]) => ({ id, light: Track.spans(all, { on: 0.05, off: 0.05 }) })),
    played: played.over('open', 1, REST, BACK),
    head: played.over('pan', -100, REST, BACK),
    roll: played.over('pan', 100, REST, BACK),
    code: code.map((one) => [one.at, one.text] as const),
  };
}
