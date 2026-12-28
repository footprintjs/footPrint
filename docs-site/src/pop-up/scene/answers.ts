/** What the record says on the way back, one sign at each step that led to the answer. And the one rule that is changed. */
import { Group, type Object3D } from 'three';
import type { Runs } from '../runs.ts';
import { ease, win } from '../../film/math.ts';
import { put } from '../../film/things.ts';
import { BECAUSE, houseOf, landsAt, reached } from '../plan.ts';
import { T } from '../script.ts';
import { CREAM, oblong, sheet, size, stick, words, type Act } from './cut.ts';

/** A sign on a stick, above a house. */
function sign(to: Object3D, lines: readonly (readonly [text: string, high: number, mono: boolean])[], color: string) {
  const one = put(to, new Group());
  stick(one, 1.6, [0, 0, -0.1], 0.1);
  const all = lines.reduce((sum, [, high]) => sum + high * 1.4, 0);
  let y = 1.5 + all + 0.2;
  const made = lines.map(([text, high, mono]) => { y -= high * 1.4; return words(one, text, high, [0, y + high * 0.7, 0.04], { mono, weight: mono ? 700 : undefined }); });
  const wide = Math.max(...made.map((each) => each.wide)) + 1.1;
  sheet(one, oblong(wide + 0.3, all + 0.75, 0.5, 1.5 + all / 2 + 0.2), CREAM, [0, 0, -0.04], { thick: 0.08 });
  sheet(one, oblong(wide, all + 0.45, 0.4, 1.5 + all / 2 + 0.2), color, [0, 0, 0.02], { thick: 0.06 });
  return one;
}
export function answers(to: Object3D, { before }: Runs): Act {
  const wrote = (step: number) => before.steps[step]!.writes[0]!;
  const says: Readonly<Record<(typeof BECAUSE)[number], string>> = {
    day: wrote(5)[1], standard: `ship: ${wrote(4)[1]}`, pick: before.fork.matched ? before.fork.rule : 'no rule matched', tier: `${wrote(1)[0]}: ${wrote(1)[1]}`, add: `${wrote(0)[0]}: ${wrote(0)[1]}`,
  };
  const signs = BECAUSE.map((id) => {
    const { x, z, high, deep } = houseOf(id);
    const one = sign(to, [[says[id], 1.25, id !== 'day' && id !== 'pick']], '#9be8bd');
    one.position.set(x, high, z - deep / 2 + 0.3); // at the back, so that the feet are in front of it
    return { id, one };
  });
  // the walk back leaves this step out: the record knows that nothing of it was used
  const note = houseOf('note');
  const none = sign(to, [['had no part in it', 0.9, false]], '#ece4d2');
  none.position.set(note.x, note.high, note.z - note.deep / 2 + 0.3);
  const passed = (landsAt('pick') + landsAt('tier')) / 2;
  // the rule of the one step: what it was, and what it is after the change
  const { x, z, high, deep } = houseOf('tier');
  const rule = put(to, new Group(), [x, high + 0.1, z + deep / 2 - 0.2]);
  stick(rule, 1.4, [-3, 0, -0.1], 0.1);
  stick(rule, 1.4, [3, 0, -0.1], 0.1);
  sheet(rule, oblong(10.8, 4.5, 0.4, 3.4), CREAM, [0, 0, 0], { thick: 0.08 });
  sheet(rule, oblong(10.4, 4.1, 0.3, 3.4), '#22100a', [0, 0, 0.06], { thick: 0.06, edge: '#22100a' });
  words(rule, 'tier =', 0.86, [-4.7, 4.65, 0.09], { mono: true, color: '#fff3ea', from: 'left' });
  words(rule, 'total ', 0.86, [-4.7, 3.4, 0.09], { mono: true, color: '#fff3ea', from: 'left' });
  const [old, now] = ['>', '>='].map((sign_, i) => {
    const one = put(rule, new Group(), [-0.9, 3.4, 0.1]);
    sheet(one, oblong(1.75, 1.25, 0.25), i ? '#4fd58a' : '#ff6a5e', [0, 0, 0.03], { thick: 0.05 });
    words(one, sign_, 1.05, [0, 0.02, 0.05], { weight: 800 });
    return one;
  }) as [Group, Group];
  words(rule, '100', 0.86, [0.35, 3.4, 0.09], { mono: true, color: '#fff3ea', from: 'left' });
  words(rule, "? 'premium' : 'standard'", 0.62, [-4.7, 2.15, 0.09], { mono: true, color: '#ffd9a8', from: 'left' });
  return (t) => {
    // each sign goes when the next one is there
    signs.forEach(({ id, one }, i) => { const next = BECAUSE[i + 1]; const until = next ? landsAt(next) + 0.02 : T.opens - 0.12; size(one, reached(t, id) * (1 - win(until, until + 0.1, t))); });
    size(none, ease.back(win(passed - 0.08, passed + 0.02, t)) * (1 - win(T.traced - 0.02, T.traced + 0.08, t)));
    size(rule, ease.back(win(T.opens, T.opens + 0.12, t)) * (1 - win(T.again + 0.05, T.again + 0.16, t)));
    const swap = win(T.fix, T.fixed, t);
    old.position.set(-0.9, 3.4 - ease.inOut(swap) * 7, 0.1 + Math.sin(Math.PI * swap) * 3);
    old.rotation.z = swap * 1.6;
    old.visible = swap < 0.98;
    size(now, ease.back(win(T.fix + 0.05, T.fixed, t)));
  };
}
