/** The AI of the film: a small helper that floats, reads, guesses, builds and walks back. And the flow it keeps in its head. */
import { AdditiveBlending, ConeGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { colour, fade, glow, matter, patch, put, slab, solid, tube, words, type V } from '../../film/look.ts';
import { clamp, ease, lerp, rng, win } from '../../film/math.ts';
import { FILLS, SHEETS, againAt, filledAt, floats, readAt, reading } from '../plan.ts';
import { T } from '../script.ts';
import type { Act } from './stage.ts';

const SIZE = 1.18;

export function helper(to: Group): Act {
  const one = put(to, new Group());
  const head = put(one, new Group());
  const shell = matter('paper', { roughness: 0.35 });
  const ball = solid(head, new SphereGeometry(0.72, 40, 28), shell);
  ball.scale.set(1.12, 0.94, 0.9);
  const visor = put(head, new Group(), [0, 0.02, 0.7]);
  solid(visor, slab(1.14, 0.66, 0.3, { round: 0.31 }), matter('slot', { roughness: 0.2, metalness: 0.3 }), [0, 0, 0], false);
  const eyes = [-0.24, 0.24].map((x) => solid(visor, slab(0.17, 0.3, 0.04, { round: 0.08 }), glow('blue', 1.1), [x, 0, 0.03], false));
  for (const side of [-1, 1]) solid(head, slab(0.34, 0.34, 0.14, { round: 0.16 }), matter('line'), [side * 0.8, 0, 0]).rotation.y = (side * Math.PI) / 2;
  solid(head, tube([[0, 0.62, 0], [0.02, 0.82, 0], [0.1, 0.98, 0]], 0.035, 8), shell);
  const tip = solid(head, new SphereGeometry(0.1, 16, 12), glow('gold', 0.9), [0.12, 1.04, 0], false);

  // the light it reads with, and the glow it throws on the table
  const beam = put(to, new Mesh(new ConeGeometry(1.75, 2.5, 40, 1, true).translate(0, -1.25, 0), new MeshBasicMaterial({ color: colour.blue, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, toneMapped: false })));
  const under = put(to, patch('blue', 4.4));
  under.rotation.x = -Math.PI / 2;

  return (t, clock) => {
    const now = floats(t);
    const soon = floats(t + 0.12);
    const [dx, dz] = [soon.x - now.x, soon.z - now.z];
    const sheet = reading(t);
    const looksUp = win(T.rise + 0.8, T.rise + 2.4, t);
    // it kicks back a little with each sheet it throws, and with each box it fills
    const kicks = [...SHEETS.map(({ at }) => at), ...FILLS.map((box) => filledAt(box) - 0.1)];
    const kick = kicks.reduce((most, at) => Math.max(most, t >= at ? 1 - win(at, at + 0.22, t) : 0), 0);
    one.position.set(now.x, now.y + Math.sin(clock * 2.1) * 0.1 + kick * 0.22, now.z);
    one.scale.setScalar(SIZE * lerp(1, 1.25, looksUp));
    const lost = win(T.forget, T.forget + 0.15, t) * (1 - win(T.forget + 1.1, T.forget + 1.35, t));
    const puzzled = win(T.guess, T.guess + 0.3, t) * (1 - win(T.wind, T.wind + 0.4, t));
    const down = sheet >= 0 ? 0.55 : win(T.drop - 0.3, T.drop, t) * (1 - win(T.built, T.built + 0.3, t)) * 0.4;
    one.rotation.set(lerp(-0.42 + down, -0.95, looksUp), clamp(dx * 0.45, -0.65, 0.65) + lost * Math.sin(clock * 22) * 0.12, clamp(-dx * 0.16, -0.3, 0.3) + puzzled * Math.sin(clock * 2.6) * 0.16);
    const blink = Math.abs(((clock * 0.31) % 1) - 0.5) < 0.018 ? 0.12 : 1;
    const wide = 1 - lost * 0.85;
    eyes.forEach((eye, i) => {
      eye.position.x = (i ? 0.24 : -0.24) + clamp(dx * 0.1, -0.09, 0.09) + (sheet >= 0 ? Math.sin(t * 9) * 0.07 : 0);
      eye.position.y = clamp(-dz * 0.06, -0.06, 0.06) + looksUp * 0.09 - down * 0.08;
      eye.scale.y = blink * wide * (puzzled > 0.5 && i ? 0.6 : 1);
    });
    tip.scale.setScalar(1 + Math.sin(clock * 5) * 0.14 + kick * 0.8);

    const reads = sheet >= 0 ? SHEETS[sheet]! : undefined;
    const lit = beam.material as MeshBasicMaterial;
    lit.opacity += ((reads ? 0.17 : 0) - lit.opacity) * 0.3;
    beam.visible = lit.opacity > 0.01;
    beam.position.copy(one.position);
    if (reads) beam.rotation.x = -Math.atan2(reads.z - now.z, now.y) * 0.8;
    under.position.set(now.x, 0.03, now.z + 0.4);
    fade(under, 0.34 * (1 - win(T.rise, T.rise + 0.8, t)));
  };
}

/** The flow in its head: a box for each sheet it has read, some of them only a guess. Then the session ends, and it is empty again. */
const NODES: readonly (readonly [text: string, x: number, y: number, fork?: true])[] = [['total', -4, 0], ['tier', -2.45, 0], ['note?', -0.9, 0], ['pick', 0.68, 0, true], ['express', 2.35, 0.62], ['standard?', 2.35, -0.62], ['day?', 4, 0]];
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [3, 5], [4, 6], [5, 6]] as const;
export function mind(to: Group): Act {
  const one = put(to, new Group(), [19.6, 4.2, -7.9]);
  one.rotation.x = -0.74;
  const base = matter('panel', { transparent: true, roughness: 0.7 });
  solid(one, slab(10.4, 2.7, 0.1, { round: 0.7 }), base, [0, 0, 0], false);
  const edge = glow('line', 0.5);
  solid(one, slab(10.52, 2.82, 0.06, { round: 0.76 }), edge, [0, 0, -0.06], false);
  const random = rng(4);
  const nodes = NODES.map(([text, x, y, fork]) => {
    const box = put(one, new Group(), [x, y, 0.1]);
    const paint = glow('tile', 0.12);
    solid(box, slab(1.3, 0.72, 0.08, { round: 0.14 }), paint, [0, 0, 0], false);
    const rim = glow(text.endsWith('?') ? 'warn' : 'line', 0.7);
    solid(box, slab(1.4, 0.82, 0.05, { round: 0.18 }), rim, [0, 0, -0.04], false);
    const name = words(box, text, fork ? 0.31 : 0.27, [0, 0, 0.012], { from: 'middle', weight: 700 });
    return { box, paint, rim, name, x, y, spin: (random() - 0.5) * 3, late: random() * 0.25 };
  });
  const links = LINKS.map(([a, b]) => {
    const [from, on] = [NODES[a]!, NODES[b]!];
    const paint = glow('line', 0.5);
    solid(one, tube([[from[1] + 0.66, from[2], 0.06], [on[1] - 0.66, on[2], 0.06]], 0.035, 4), paint, [0, 0, 0], false);
    return { paint, after: Math.max(a, b) };
  });
  const over = words(one, 'new session', 0.62, [0, 0, 0.12], { role: 'dim', weight: 700, from: 'middle' });
  const dots = [0.16, 0.22, 0.3].map((r) => solid(to, new SphereGeometry(r, 20, 14), glow('line', 0.5), [0, 0, 0], false));

  return (t) => {
    const shown = ease.back(win(T.read + 0.3, T.read + 0.8, t)) * (1 - win(T.run - 0.5, T.run - 0.1, t));
    one.visible = shown > 0.01;
    for (const dot of dots) dot.visible = one.visible;
    if (!one.visible) return;
    one.scale.setScalar(Math.max(0.001, shown));
    base.opacity = 0.9;
    const { x, y, z } = floats(t);
    dots.forEach((dot, i) => {
      const far = [0.2, 0.42, 0.66][i]!;
      const end: V = [Math.min(16.6, Math.max(x, 15)), 3.4, -7.4];
      dot.position.set(lerp(x + 0.5, end[0], far), lerp(y + 1.2, end[1], far) + Math.sin(far * Math.PI) * 0.6, lerp(z, end[2], far));
      dot.scale.setScalar(Math.max(0.001, shown));
    });
    // read once, lost, and read again from the first sheet
    const falls = win(T.forget, T.forget + 0.7, t);
    const again = t > againAt(0) - 0.3;
    const known = (n: number) => (again ? win(againAt(n) + 0.35, againAt(n) + 0.6, t) : win(readAt(n) + 0.35, readAt(n) + 0.6, t));
    nodes.forEach(({ box, paint, rim, name, x: homeX, y: homeY, spin, late }, n) => {
      const fall = again ? 0 : win(late, 1, falls);
      const much = ease.back(known(n));
      box.visible = much > 0.01 && fall < 0.99;
      box.scale.setScalar(Math.max(0.001, much));
      box.position.set(homeX, homeY - fall * fall * 4.5, 0.1 + fall * 1.4);
      box.rotation.z = fall * spin;
      paint.opacity = rim.opacity = 1 - fall;
      fade(name, 1 - fall);
    });
    for (const { paint, after } of links) paint.opacity = known(after) * (again ? 1 : 1 - win(0, 0.3, falls));
    fade(over, win(T.forget + 0.45, T.forget + 0.7, t) * (1 - win(T.forget + 1.25, T.forget + 1.5, t)));
  };
}
