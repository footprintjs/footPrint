/** Shows the take-off with real paper and real metal, in the light of the picture behind it. */
import { Group } from 'three';
import { win } from '../film/math.ts';
import { air } from '../real/scene/air.ts';
import { folded, strip } from '../real/scene/paper.ts';
import { rings, type Joint } from '../real/scene/steel.ts';
import { hole, type Piece } from './chain.ts';
import { NAMES, solid } from './fold.ts';
import { noted, plan as print, RED, WHITE, YELLOW, type Note } from './prints.ts';
import type { Show } from './soar.ts';
import { GONE, heightAt, onGround, type Layout } from './takeoff.ts';

const turned = (degrees: number) => (degrees * Math.PI) / 180;
/** The ring from one piece to the next: the two holes it goes through. */
const between = (one: Piece, next: Piece, [out, into]: Layout['sides']): Pick<Joint, 'from' | 'to'> => ({ from: hole(one, next, out, into), to: hole(next, one, into, out) });
const long = ({ from, to }: Pick<Joint, 'from' | 'to'>) => Math.hypot(from[0] - to[0], from[1] - to[1]);

export function real(canvas: HTMLCanvasElement, notes: readonly Note[]): Show {
  const world = air(canvas, innerWidth <= innerHeight ? 1536 : 2048);
  const sheet = folded(print(NAMES), YELLOW);
  const joints = rings(notes.length - 1);
  const strips = notes.map((note) => { const { map, write } = noted(note); return { ...strip(map, note.bad ? RED : WHITE), write }; });
  world.scene.add(new Group().add(sheet.mesh, joints.all, ...strips.map(({ mesh }) => mesh)));

  return ({ size, plan: { cell, rows, sides }, t, paper: pose, notes: held, cover }) => {
    const { wide, high } = size;
    if (world.size.wide !== wide || world.size.high !== high) world.resize(wide, high, Math.min(devicePixelRatio, wide <= high ? 2 : 1.75));
    const middle = ([x, y]: readonly [number, number]) => [x - wide / 2, high / 2 - y] as const;
    sheet.set(solid(pose), size);
    sheet.mesh.position.z = heightAt(size, t);
    // the shadow on the page ends where the paper is torn
    if (onGround(t)) world.ground('stone'); else if (cover > 0) world.ground('paper', cover + 12); else world.sky();
    const chain: Piece[] = [];
    strips.forEach(({ mesh, bend, write }, i) => {
      const { x, y, r, s, o, laid, up, tips, bent } = held[i]!;
      mesh.visible = o > 0;
      if (!o) return;
      if (t >= GONE) chain.push({ x, y, r, wide: cell.wide * s, high: cell.high * s, loose: 1 - win(0.5, 1, s) });
      write(cell.wide, cell.high, laid > 0.5);
      bend(bent, i % 3 - 1);
      mesh.position.set(...middle([x, y]), up);
      mesh.rotation.set(turned(tips[0]), turned(tips[1]), turned(-r), 'ZXY');
      mesh.scale.set(cell.wide * s, cell.high * s, s);
    });
    // a ring closes when the next piece has come so near that it is not much longer than it will be
    const lies = (i: number): Piece => { const [x, y, r] = rows[i]!; return { x, y, r, ...cell }; };
    joints.set(chain.slice(1).map((piece, i): Joint => {
      const [now, then] = [between(chain[i]!, piece, sides), between(lies(i), lies(i + 1), sides)];
      return { ...now, s: 1 - win(1.25, 1.9, long(now) / long(then)) };
    }), middle);
    world.draw();
  };
}
