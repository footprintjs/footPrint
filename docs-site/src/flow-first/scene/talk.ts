/** What is said in the film, and the results that hang over the chart. */
import type { Group } from 'three';
import type { Step } from '../../order/record.ts';
import type { V } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { SAYS } from '../cast.ts';
import { LAST_X, floats, reaches } from '../plan.ts';
import { T, type Runs } from '../script.ts';
import { board, pop, size, type Act } from './stage.ts';

const LOW = -0.5; // where the eye is lower

export function talk(to: Group, { before, after }: Runs): Act {
  const said = (step: Step) => step.writes[0]!.join(' ');
  const [slow, fast] = [before.steps[5]!, after.steps[5]!];
  const total = before.steps[0]!.writes[0]![1];
  const result = (step: Step) => board(to, [said(step)], [LAST_X - 0.4, 2.2, -0.9], { role: 'gold', high: 0.6 });
  const asks = [`I paid exactly ${total}.`, `Why ${slow.writes[0]![1].replace('in ', '')}?`];
  const { owner, customer } = SAYS;
  // [what, from when, until when]
  const boards: readonly (readonly [Group, ...(readonly [number, number])])[] = [
    [board(to, [`Orders of ${total} or more`, 'ship fast.'], [22.6, 6, 0], { lean: LOW, tail: 0.9 }), ...owner.wish],
    [board(to, ['One small change,', 'please.'], [22.6, 5.6, 0.2], { tail: 0.9 }), ...owner.change],
    [board(to, asks, [22.7, 5.6, -1.9], { tail: 1.5 }), ...customer.asks],
    [board(to, ['Hello?', asks[1]!], [23.2, 5.6, -1.9], { tail: 1 }), ...customer.waits],
    [board(to, ['I can read this!'], [22.9, 5.6, 0.2], { lean: LOW, tail: 0.6, high: 0.54 }), ...owner.reads],
    [result(slow), reaches('before', 5) + 0.2, T.fix + 0.4],
    [board(to, asks, [24.3, 5.3, 0], { tail: 0.2 }), ...customer.again],
    [board(to, [`I said ${total} or more!`], [13.4, 5.3, -3.1], { tail: 0.6, high: 0.5 }), ...owner.meant],
    [result(fast), reaches('after', 5) + 0.2, T.piles - 0.2],
    [board(to, ['Thank you!'], [24.6, 5.2, 0.1], { tail: 0, high: 0.54 }), ...customer.thanks],
  ];
  // what the helper says goes where the helper goes
  const helper: readonly (readonly [Group, number, number, V])[] = [
    [board(to, ['On it!'], [0, 0, 0], { lean: LOW, tail: -0.4, high: 0.54 }), T.nod, T.write + 1.5, [1.5, 1.9, -0.4]],
    [board(to, ['Done!'], [0, 0, 0], { lean: LOW, tail: -0.4, high: 0.54 }), T.done + 0.1, T.read - 0.2, [1.5, 1.9, -0.4]],
    [board(to, ['new session'], [0, 0, 0], { role: 'panel', high: 0.44 }), T.reset - 0.05, T.reset + 0.95, [2.6, 1.1, -0.2]],
    [board(to, [`The total is exactly ${total}.`, `The code says more than ${total}.`], [0, 0, 0], { tail: -1.6 }), T.tell, T.rule - 0.1, [2.2, 2.2, -0.5]],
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
    answer.position.set(lerp(0, 12.6, comes), lerp(0.6, 3.2, comes), lerp(0, -4.4, comes ** 2)); // under the words, then up
  };
}
