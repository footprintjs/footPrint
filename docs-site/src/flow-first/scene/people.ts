/** The two people of the film, as pieces of a board game: the one who owns the flow, and a customer. */
import { Group, LatheGeometry, SphereGeometry, Vector2 } from 'three';
import { matter, put, slab, solid, type Role } from '../../film/look.ts';
import { ease, lerp, win } from '../../film/math.ts';
import { T } from '../script.ts';
import { size, type Act } from './stage.ts';

const BODY = [[0, 0], [0.74, 0], [0.78, 0.1], [0.72, 0.24], [0.5, 0.42], [0.34, 0.86], [0.26, 1.3], [0.4, 1.38], [0.4, 1.46], [0.2, 1.5], [0, 1.5]] as const;

function piece(to: Group, role: Role): Group {
  const one = put(to, new Group());
  const paint = matter(role, { roughness: 0.35 });
  solid(one, new LatheGeometry(BODY.map(([x, y]) => new Vector2(x, y)), 40), paint);
  const head = put(one, new Group(), [0, 1.92, 0]);
  solid(head, new SphereGeometry(0.52, 36, 24), paint);
  for (const x of [-0.17, 0.17]) solid(head, slab(0.1, 0.19, 0.05, { round: 0.05 }), matter('slot'), [x, 0.04, 0.53], false);
  return one;
}

/** A hop when it begins to speak. */
const hop = (t: number, at: number) => Math.sin(Math.PI * win(at, at + 0.4, t)) * 0.5;

export function people(to: Group): Act {
  const owner = piece(to, 'gold');
  const customer = piece(to, 'warn');
  return (t, clock) => {
    // the owner is there when the flow is drawn, and at the end, beside the small pile
    const end = t > T.piles - 0.4;
    size(owner, t < T.read + 0.4 || end ? 1 - win(T.rise + 0.4, T.rise + 0.9, t) : 0);
    owner.position.set(end ? 17.4 : 24.4, hop(t, T.say) + hop(t, T.piles + 2.9), end ? 9.6 : 0.6);
    owner.rotation.y = end ? -0.3 : lerp(-0.35, -0.6, win(T.nod, T.nod + 0.3, t)) + Math.sin(clock * 0.8) * 0.05;
    owner.rotation.z = Math.sin(clock * 1.3) * 0.02;
    const comes = ease.out(win(T.ask - 1.4, T.ask - 0.2, t));
    size(customer, comes > 0 && t < T.piles - 0.3 ? 1 : 0);
    customer.position.set(lerp(33, 24.6, comes), hop(t, T.ask) + hop(t, T.redone + 0.2) + hop(t, T.redone + 0.65), 0.7);
    customer.rotation.y = -0.4;
    customer.rotation.z = Math.sin(comes * 22) * 0.06 * (1 - comes);
  };
}
