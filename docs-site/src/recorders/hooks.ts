/** All that a recorder can hear: the hooks of the library, the moment each of them is for, and how often it came in the long order. */
import { HOOK_NAMES, HOOKS, type HookName } from '../../../src/lib/recorder/hooks.ts';
import type { Call } from '../long-order/calls.ts';

export const GROUPS: readonly { readonly name: string; readonly hooks: readonly (readonly [hook: HookName, when: string])[] }[] = [
  { name: 'The run', hooks: [['onRunStart', 'a run begins, or goes on'], ['onPause', 'it stops and waits'], ['onResume', 'the answer is here'], ['onRunEnd', 'it came to its end'], ['onRunFailed', 'it ended with an error']] },
  { name: 'A step', hooks: [['onStageStart', 'a step begins'], ['onStageEnd', 'its function is done'], ['onStageExecuted', 'the step is over'], ['onNext', 'the next step comes'], ['onBreak', 'a step called $break()']] },
  { name: 'Its data', hooks: [['onRead', 'a step read a value'], ['onWrite', 'a step wrote a value'], ['onCommit', 'its changes are in the log']] },
  { name: 'The way', hooks: [['onDecision', 'a fork picked its way'], ['onSelected', 'several ways were picked'], ['onFork', 'the way splits'], ['onLoop', 'back for another round'], ['onSubflowEntry', 'into an inner flow'], ['onSubflowExit', 'and out of it again'], ['onSubflowRegistered', 'a flow joined while it ran']] },
  { name: 'Trouble', hooks: [['onAttempt', 'one try ended, good or bad'], ['onStageRetry', 'it will be tried again'], ['onThrottled', 'a service said “slow down”'], ['onError', 'a step failed']] },
  { name: 'Your own', hooks: [['onEmit', 'a step called $emit()']] },
];

/** The hooks with their numbers. It stops the build when the library has another set of hooks than the page. */
export function heard(calls: readonly Call[]) {
  const named = GROUPS.flatMap(({ hooks }) => hooks.map(([hook]) => hook));
  if ([...named].sort().join() !== [...HOOK_NAMES].sort().join()) throw new Error('The page does not have the hooks of the library, each of them once.');
  // two channels tell the full recorder about a pause, its answer and an error, each on its own: that is one moment
  const count = (hook: HookName) => {
    const ids = calls.filter((call) => call.hook === hook).map(({ id }) => id);
    return Object.keys(HOOKS[hook].on).length > 1 ? new Set(ids).size : ids.length;
  };
  return { all: named.length, groups: GROUPS.map(({ name, hooks }) => ({ name, hooks: hooks.map(([hook, when]) => ({ hook, when, count: count(hook) })) })) };
}
