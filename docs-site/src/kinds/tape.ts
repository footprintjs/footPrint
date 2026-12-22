/** What the library's recorders heard while a chart ran. The pictures take their names, values and order from here. */
import { FlowChartExecutor } from 'footprintjs';
import type { CombinedNarrativeEntry, CombinedRecorder, FlowChart } from 'footprintjs';
import { HOOK_NAMES } from '../../../src/lib/recorder/hooks.ts';
import { time } from './clock.ts';

export interface Heard {
  /** The name of the hook, such as `onWrite`. */
  readonly hook: string;
  /** The step, as the record names it, such as `tier#1`. */
  readonly id: string;
  readonly key?: string;
  readonly value?: string;
}
export interface Tape {
  readonly heard: readonly Heard[];
  readonly said: readonly CombinedNarrativeEntry[];
  /** What the flow became while it waited, when it paused. */
  readonly kept?: string;
}

export const written = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value) ?? '');

/** Runs a chart with a recorder on every hook the library has, and with `others` beside it. A pause gets the `answer`. */
export async function tape(chart: FlowChart<any, any>, { input = {}, answer, others = [] }: { input?: object; answer?: unknown; others?: readonly CombinedRecorder[] } = {}): Promise<Tape> {
  const heard: Heard[] = [];
  const executor = new FlowChartExecutor(chart, {
    streamHandlers: { onToken: (id, value) => void heard.push({ hook: 'onToken', id, value }) },
  });
  executor.enableNarrative();
  const listen = (hook: string) => (event: { runtimeStageId?: string; traversalContext?: { runtimeStageId?: string }; key?: string; value?: unknown }) => {
    heard.push({ hook, id: event.runtimeStageId ?? event.traversalContext?.runtimeStageId ?? '', ...(event.key && { key: event.key, value: written(event.value) }) });
  };
  executor.attachCombinedRecorder({ id: 'tape', ...Object.fromEntries(HOOK_NAMES.map((hook) => [hook, listen(hook)])) } as CombinedRecorder);
  for (const other of others) executor.attachCombinedRecorder(other);
  await time.run(() => executor.run({ input }));
  if (!executor.isPaused()) return { heard, said: executor.getNarrativeEntries() };
  // as an app would: the paused run goes away as text, and comes back with the answer
  const kept = JSON.stringify(executor.getCheckpoint());
  await time.run(() => executor.resume(JSON.parse(kept), answer));
  return { heard, said: executor.getNarrativeEntries(), kept };
}

const stage = (id: string) => id.split('#')[0]!;
/** What a step wrote under a key, once for each time it ran. */
export const wrote = ({ heard }: Tape, step: string, key: string): string[] => heard.filter((one) => one.hook === 'onWrite' && stage(one.id) === step && one.key === key).map(({ value }) => value!);
/** The steps in the order in which one hook heard them. */
export const order = ({ heard }: Tape, hook: string): string[] => heard.filter((one) => one.hook === hook).map(({ id }) => stage(id));
/** The sentence the narrative wrote about a step. */
export function sentence({ said }: Tape, type: CombinedNarrativeEntry['type'], step?: string, nth = 0): string {
  const found = said.filter((one) => one.type === type && (!step || stage(one.runtimeStageId ?? '') === step))[nth];
  if (!found) throw new Error(`The record has no ${type} sentence${step ? ` for ${step}` : ''}.`);
  return found.text.trim().replace(/^\[[^\]]+\]: /, '');
}
/** A picture shows one certain run. When the run no longer looks like it, the build stops. */
export function sure(picture: string, told: boolean): void {
  if (!told) throw new Error(`The picture "${picture}" no longer agrees with its recorded run.`);
}
