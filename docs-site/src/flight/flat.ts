/** Shows the take-off as a drawing, with nothing but the page itself. It is there first, and wherever there is no 3D. */
import { win } from '../film/math.ts';
import { rings, type Piece } from './chain.ts';
import { painter } from './paint.ts';
import type { Show } from './soar.ts';
import { GONE } from './takeoff.ts';
import { inkOf } from './way.ts';

export function flat(root: HTMLElement): Show {
  const [svg, group] = [root.querySelector<SVGSVGElement>('.aloft')!, root.querySelector<SVGGElement>('.aloft .paper-plane')!];
  const [notes, joints] = [[...root.querySelectorAll<HTMLElement>('.loose li')], [...root.querySelectorAll('.ring')]];
  const paint = painter(group);
  return ({ size, plan, t, paper, notes: held }) => {
    svg.setAttribute('viewBox', `0 0 ${size.wide} ${size.high}`);
    paint(paper, inkOf(paper.size));
    const chain: Piece[] = [];
    notes.forEach((note, i) => {
      const { x, y, r, s, o, laid } = held[i]!;
      if (o && t >= GONE) chain.push({ x, y, r, wide: plan.cell.wide * s, high: plan.cell.high * s, loose: 1 - win(0.5, 1, s) });
      note.style.visibility = o ? 'visible' : 'hidden';
      if (!o) return;
      note.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${r.toFixed(2)}deg) scale(${s.toFixed(3)})`;
      note.style.opacity = o.toFixed(2);
      note.style.setProperty('--laid', laid.toFixed(3));
    });
    const joined = rings(chain, plan.sides);
    for (const joint of joints) joint.setAttribute('d', joined);
  };
}
