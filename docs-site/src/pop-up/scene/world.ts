/** The paper world: the sheet with the houses of the steps on it, the roads, the hills, an order that walks, and who waits for it. */
import type { Object3D } from 'three';
import { trails, walker } from '../plan.ts';
import type { Runs } from '../runs.ts';
import { customer, order } from './folk.ts';
import { ground } from './ground.ts';
import { houses } from './houses.ts';
import { fork, prints, road } from './road.ts';
import { scenery } from './scenery.ts';

export function world(to: Object3D, runs: Runs): (t: number, clock: number, grey: number) => void {
  const [lies, stand, lay, shut, rise, walks, marks, waits] = [ground(to), houses(to).act, road(to), fork(to), scenery(to), order(to, runs), prints(to), customer(to, runs)];
  return (t, clock, grey) => {
    lies(t, clock, grey);
    for (const act of [stand, lay, shut, rise, waits]) act(t, clock);
    const now = walker(t, clock);
    walks(now, now.loops || now.way === 'express' ? 'all' : 'last');
    marks(trails(t, clock));
  };
}
