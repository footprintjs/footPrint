/** What is said in the film, and the results that hang over the chart. */
import { Group } from 'three';
import type { Step } from '../../order/record.ts';
import { put, type V } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { LAST_X, floats, reaches } from '../plan.ts';
import { T, type Runs } from '../script.ts';
import { board, pop, size, type Act } from './stage.ts';

const LOW = -0.5; // for the eye at the start, which is lower

export function talk(to: Group, there: Group, { before, after }: Runs): Act {
  const said = (step: Step) => step.writes[0]!.join(' ');
  const [slow, fast] = [before.steps[5]!, after.steps[5]!];
  const total = before.steps[0]!.writes[0]![1];
  const result = (where: Group, step: Step, at: V) => board(where, [said(step)], at, { role: 'gold', high: 0.6 });
  // [what, from when, until when]
  const boards: readonly (readonly [Group, number, number])[] = [
    [board(to, [`Orders of ${total} or more`, 'ship fast.'], [23, 4.7, -0.4], { lean: LOW, tail: 1.2 }), T.say, 6.4],
    [board(to, ['Let’s draw', 'the flow first.'], [15.4, 6.6, -5.6], { lean: LOW, tail: 0 }), T.nod, 6.4],
    [result(to, slow, [LAST_X - 0.4, 2.2, -0.9]), reaches('before', 5) + 0.2, T.fix + 0.4],
    [board(to, [`I paid exactly ${total}.`, `Why ${slow.writes[0]![1].replace('in ', '')}?`], [24.4, 4.7, 0], { tail: 0.2 }), T.ask, T.fix],
    [result(there, slow, [21, 1.6, -0.9]), T.dig + 0.2, T.call + 0.6],
    [board(there, ['why?'], [22, 3.1, -1.1], { role: 'green', high: 0.5 }), T.dig + 0.5, T.call + 0.6],
    [result(to, fast, [LAST_X - 0.4, 2.2, -0.9]), reaches('after', 5) + 0.2, T.piles - 0.2],
    [board(to, ['Thank you!'], [24.6, 4.2, 0.1], { tail: 0, high: 0.54 }), T.redone + 0.3, T.piles - 0.2],
  ];
  // what the helper says goes where the helper goes
  const helper: readonly (readonly [Group, number, number, V])[] = [
    [board(to, ['new session'], [0, 0, 0], { role: 'panel', high: 0.44 }), T.reset - 0.05, T.reset + 0.95, [2.6, 1.1, -0.2]],
    [board(to, [`The total is exactly ${total}.`, `The code says more than ${total}.`], [0, 0, 0], { tail: -1.6 }), T.tell, T.fix - 0.05, [2.6, 2, -0.5]],
    [board(to, ['Fixed.'], [0, 0, 0], { tail: -0.4, high: 0.54 }), T.shut - 0.1, T.rerun + 0.5, [1.4, 1.9, -0.4]],
  ];
  // the call goes from the helper to the last box, and the path comes back as one short answer
  const call = board(to, [`causalChain(log, '${slow.id}',`, 'reads, { controlDeps })'], [0, 0, 0], { role: 'panel', high: 0.42, mono: true });
  const rule = before.fork.matched ? before.fork.rule : 'no rule matched';
  const answer = board(to, [[said(slow), 'ink'], [`← ${said(before.steps[4]!)}`, 'ink'], [`← ${rule}`, 'wrote'], [`← ${said(before.steps[1]!)}`, 'ink'], [`← ${said(before.steps[0]!)}`, 'read']], [0, 0, 0], { high: 0.56 });

  return (t, clock) => {
    boards.forEach(([one, from, until], i) => {
      size(one, pop(t, from, until));
      one.rotation.z = Math.sin(clock * 1.5 + i * 2) * 0.012;
    });
    const { x, y, z } = floats(t);
    for (const [one, from, until, [dx, dy, dz]] of helper) {
      size(one, pop(t, from, until));
      one.position.set(x + dx, y + dy, z + dz);
    }
    const goes = ease.inOut(win(T.call + 1.7, T.trace, t));
    size(call, pop(t, T.call + 0.4, T.trace + 0.1) * lerp(1, 0.4, goes));
    call.position.set(lerp(x - 1, LAST_X, goes), lerp(y + 2, 0.7, goes), lerp(z, 0, goes));
    const comes = ease.out(win(T.found, T.found + 0.6, t));
    size(answer, pop(t, T.found, T.open + 0.2) * lerp(0.3, 1, comes));
    answer.position.set(lerp(0, 12.6, comes), lerp(0.6, 3.2, comes), lerp(0, -4.4, comes));
  };
}
/** Where the usual way lies: its own part of the table. */
export const place = (to: Group, x: number) => put(to, new Group(), [x, 0, 0]);
