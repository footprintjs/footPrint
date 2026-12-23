/** A recorder that writes down each call it gets as a line of code. The score of the order is made from it. */
import type { CombinedRecorder } from 'footprintjs';
import { HOOK_NAMES, type HookName } from '../../../src/lib/recorder/hooks.ts';

export interface Call {
  readonly hook: HookName;
  /** The step, as the record names it, such as `pay/charge#23`. */
  readonly id: string;
  /** The call as code, with some of what the recorder got. */
  readonly code: string;
}

/** What to show of an event. The rest of it is left out with dots. */
const TELLS: Readonly<Partial<Record<HookName, readonly string[]>>> = {
  onRead: ['key', 'value'],
  onWrite: ['key', 'value'],
  onNext: ['from', 'to'],
  onDecision: ['decider', 'chosen'],
  onFork: ['parent', 'children'],
  onSelected: ['parent', 'selected'],
  onSubflowEntry: ['name'],
  onSubflowExit: ['name'],
  onLoop: ['target', 'iteration'],
  onStageRetry: ['stageName', 'attempt', 'delayMs'],
  onRunStart: [],
  onRunEnd: [],
  onEmit: ['name', 'payload'],
};

/** A value as a person would write it in code. What is deep inside is left out. */
function literal(value: unknown, deep = 0): string {
  if (typeof value === 'string') return `'${value}'`;
  if (Array.isArray(value)) return `[${value.map((one) => literal(one, deep + 1)).join(', ')}]`;
  if (value && typeof value === 'object') return deep ? '{ … }' : `{ ${Object.entries(value).map(([key, one]) => `${key}: ${literal(one, deep + 1)}`).join(', ')} }`;
  return String(value);
}

export function calls(): CombinedRecorder & { readonly all: readonly Call[] } {
  const all: Call[] = [];
  const listen = (hook: HookName) => (event: Readonly<Record<string, unknown>> & { runtimeStageId?: string; traversalContext?: { runtimeStageId?: string } }) => {
    const told = (TELLS[hook] ?? ['stageName']).filter((field) => event[field] !== undefined).map((field) => `${field}: ${literal(event[field])}, `);
    all.push({ hook, id: event.runtimeStageId ?? event.traversalContext?.runtimeStageId ?? '', code: `${hook}({ ${told.join('')}… })` });
  };
  return { id: 'calls', all, ...Object.fromEntries(HOOK_NAMES.map((hook) => [hook, listen(hook)])) } as CombinedRecorder & { all: Call[] };
}
