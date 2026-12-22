/** The result, and the question about it. Both stay until the walk back has found the cause. */
import { Group } from 'three';
import type { Run } from '../../order/record.ts';
import { glow, put, slab, solid, words, type V } from '../../film/look.ts';
import { clamp, ease, lerp, win } from '../../film/math.ts';
import { LAST_X } from '../plan.ts';
import { T } from '../script.ts';
import { FACING, type Act } from './stage.ts';

export function question(to: Group, run: Run): Act {
  const [key, value] = run.steps.at(-1)!.writes[0]!;
  const [x, total] = [LAST_X, run.steps[0]!.writes[0]!];
  const make = (text: string, role: 'gold' | 'green' | 'blue', at: V, high: number) => {
    const one = put(to, new Group(), at);
    one.rotation.x = FACING;
    const print = words(one, text, high, [0, 0, 0.02], { role: 'onGold', weight: 750, from: 'middle' });
    solid(one, slab(print.wide + high * 1.5, high * 2.1, 0.18, { round: high * 0.55 }), glow(role, 0.3));
    return one;
  };
  const answer = make(`${key} ${value}`, 'gold', [x, 1.6, -0.9], 0.62);
  const why = make('why?', 'blue', [x + 1, 3.1, -1.1], 0.5);
  const cause = make(`because ${total[0]} = ${total[1]}`, 'green', [0, 2.6, -0.9], 0.54);
  return (t, clock) => {
    const down = win(T.run + 1, T.run + 1.7, t);
    const leaves = win(T.rise, T.rise + 0.6, t);
    // while the pieces lie about, the answer lies among them; when the chart is there it stands over the last box
    const lifted = ease.inOut(win(T.stood - 0.8, T.stood, t));
    const away = win(T.wind + 0.4, T.wind + 1, t) * (1 - win(T.stood - 0.9, T.stood - 0.6, t));
    const show = (one: Group, much: number, y: number) => {
      one.visible = much > 0.01;
      one.scale.setScalar(Math.max(0.001, much));
      one.position.y = y + Math.sin(clock * 1.7 + one.position.x) * 0.06;
    };
    show(answer, clamp(down * 3) * (1 - leaves) * (1 - away), lerp(1.6, 2.5, lifted) + (1 - ease.out(down)) * 9);
    const asked = Math.max(win(T.ask, T.ask + 0.3, t) * (1 - win(T.wind + 0.3, T.wind + 0.7, t)), win(T.back - 0.3, T.back, t));
    show(why, ease.back(asked) * (1 - leaves), lerp(3.1, 4, lifted));
    show(cause, ease.back(win(T.found, T.found + 0.3, t)) * (1 - leaves), 2.6);
  };
}
