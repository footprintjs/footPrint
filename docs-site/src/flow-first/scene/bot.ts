/** The AI of the film: a small helper that floats, reads, builds, and finds out. And the flow it keeps in its head. */
import { AdditiveBlending, ConeGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { colour, fade, glow, matter, patch, put, slab, solid, tube, words, type V } from '../../film/look.ts';
import { clamp, ease, lerp, rng, win } from '../../film/math.ts';
import { FILES, FILLS, LOOKS, NODES, OLD, READS, filledAt, floats, reading, writtenAt } from '../plan.ts';
import { T } from '../script.ts';
import { pop, type Act } from './stage.ts';

const SIZE = 1.18;

export function helper(to: Group): Act {
  const one = put(to, new Group());
  const head = put(one, new Group());
  const shell = matter('paper', { roughness: 0.35 });
  const ball = solid(head, new SphereGeometry(0.72, 40, 28), shell);
  ball.scale.set(1.12, 0.94, 0.9);
  const visor = put(head, new Group(), [0, 0.02, 0.7]);
  solid(visor, slab(1.14, 0.66, 0.3, { round: 0.31 }), matter('slot', { roughness: 0.55, metalness: 0.1 }), [0, 0, 0], false);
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
    const read = reading(t);
    const looksUp = win(T.rise + 0.8, T.rise + 2.4, t);
    // it kicks back a little with each sheet it writes and each box it fills
    const kick = [...FILES.map((_, i) => writtenAt(i)), ...FILLS.map(filledAt)].reduce((most, at) => Math.max(most, t >= at - 0.1 ? 1 - win(at - 0.1, at + 0.12, t) : 0), 0);
    one.position.set(now.x, now.y + Math.sin(clock * 2.1) * 0.1 + kick * 0.22, now.z);
    one.scale.setScalar(SIZE * lerp(1, 1.25, looksUp));
    // a new session: for a moment it knows nothing
    const lost = Math.max(...[T.forget, T.reset].map((at) => win(at, at + 0.12, t) * (1 - win(at + 0.5, at + 0.7, t))));
    const puzzled = win(T.dig + 1, T.dig + 1.3, t) * (1 - win(T.turn + 0.4, T.turn + 0.8, t));
    const proud = ease.inOut(win(T.done - 0.1, T.done + 0.6, t)) * Math.PI * 2; // once round, when it has written it all
    // the eye is low at the start and at the end, so it holds its head up there
    const low = Math.max(1 - win(T.read - 0.5, T.read, t), win(T.piles - 0.3, T.piles + 0.3, t));
    const down = read ? 0.55 : win(T.drop - 0.3, T.drop, t) * (1 - win(T.built, T.built + 0.3, t)) * 0.4;
    one.rotation.set(lerp(lerp(-0.42, -0.2, low) + down, -0.95, looksUp), clamp(dx * 0.45, -0.65, 0.65) + lost * Math.sin(clock * 22) * 0.12 + proud, clamp(-dx * 0.16, -0.3, 0.3) + puzzled * Math.sin(clock * 2.6) * 0.16);
    const blink = Math.abs(((clock * 0.31) % 1) - 0.5) < 0.018 ? 0.12 : 1;
    const wide = 1 - lost * 0.85;
    eyes.forEach((eye, i) => {
      eye.position.x = (i ? 0.24 : -0.24) + clamp(dx * 0.1, -0.09, 0.09) + (read ? Math.sin(t * 9) * 0.07 : 0);
      eye.position.y = clamp(-dz * 0.06, -0.06, 0.06) + looksUp * 0.09 - down * 0.08;
      eye.scale.y = blink * wide * (puzzled > 0.5 && i ? 0.6 : 1);
    });
    tip.scale.setScalar(1 + Math.sin(clock * 5) * 0.14 + kick * 0.8);

    beam.visible = read !== undefined;
    (beam.material as MeshBasicMaterial).opacity = (read?.lit ?? 0) * 0.17;
    beam.position.copy(one.position);
    if (read) beam.rotation.x = -Math.atan2(read.z - now.z, now.y) * 0.8;
    under.position.set(now.x, 0.03, now.z + 0.4);
    fade(under, 0.34 * (1 - win(T.rise, T.rise + 0.8, t)));
  };
}

/** The flow in its head: a box for each sheet it has read, some of them only a guess. Then the session ends, and it is empty again. */
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [3, 5], [4, 6], [5, 6]] as const;
export function mind(to: Group): Act {
  const [base, edge] = [matter('oldDark', { transparent: true, opacity: 0.9, roughness: 0.7 }), glow('oldBox', 0.5)];
  /** A cloud, large or small. It is dark with a thin edge, so that words in front of it can be read. */
  const cloud = (at: V, wide: number, high: number, round: number) => {
    const made = put(to, new Group(), at);
    made.rotation.x = -0.74;
    solid(made, slab(wide, high, 0.1, { round }), base, [0, 0, 0], false);
    solid(made, slab(wide + 0.12, high + 0.12, 0.06, { round: round + 0.06 }), edge, [0, 0, -0.06], false);
    return made;
  };
  const one = cloud([22.3, 4.2, -7.9], 10.4, 2.7, 0.7);
  const random = rng(4);
  const nodes = NODES.map(([text, x, y, fork]) => {
    const box = put(one, new Group(), [x, y, 0.1]);
    const paint = glow('oldBox', 0.05);
    solid(box, slab(1.3, 0.72, 0.08, { round: 0.14 }), paint, [0, 0, 0], false);
    const rim = glow(text.endsWith('?') ? 'alarm' : 'old', 0.4);
    solid(box, slab(1.4, 0.82, 0.05, { round: 0.18 }), rim, [0, 0, -0.04], false);
    const name = words(box, text, fork ? 0.31 : 0.27, [0, 0, 0.012], { from: 'middle', weight: 700 });
    return { box, paint, rim, name, x, y, spin: (random() - 0.5) * 3, late: random() * 0.25 };
  });
  const links = LINKS.map(([a, b]) => {
    const [from, on] = [NODES[a]!, NODES[b]!];
    const paint = glow('old', 0.3);
    solid(one, tube([[from[1] + 0.66, from[2], 0.06], [on[1] - 0.66, on[2], 0.06]], 0.035, 4), paint, [0, 0, 0], false);
    return { paint, after: Math.max(a, b) };
  });
  const over = words(one, 'new session', 0.62, [0, 0, 0.12], { role: 'oldWords', weight: 700, from: 'middle' });
  const dots = [0.34, 0.46, 0.62].map((wide) => cloud([0, 0, 0], wide, wide, wide / 2));

  const [once, more] = [LOOKS.slice(0, READS.length), LOOKS.slice(READS.length)];
  return (t) => {
    const shown = pop(t, T.read + 0.2, T.asks);
    one.visible = shown > 0.01;
    for (const dot of dots) dot.visible = one.visible;
    if (!one.visible) return;
    one.scale.setScalar(Math.max(0.001, shown));
    const { y, z, ...now } = floats(t);
    const x = now.x - OLD;
    dots.forEach((dot, i) => {
      const far = [0.2, 0.42, 0.66][i]!;
      const end: V = [Math.min(19.4, Math.max(x, 17.7)), 3.4, -7.4];
      dot.position.set(lerp(x + 0.5, end[0], far), lerp(y + 1.2, end[1], far) + Math.sin(far * Math.PI) * 0.6, lerp(z, end[2], far));
      dot.scale.setScalar(Math.max(0.001, shown));
    });
    // read once, lost, and read again from the first sheet
    const falls = win(T.forget, T.forget + 0.7, t);
    const again = t > more[0]!.at - 0.2;
    // a box for each sheet it has read. It does not come so far the second time
    const known = (n: number) => {
      const read = again ? (n < 5 ? more[n]! : undefined) : once[n]!;
      return read ? win(read.at + read.long * 0.5, read.at + read.long * 0.9, t) : 0;
    };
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
    fade(over, win(T.forget + 0.25, T.forget + 0.45, t) * (1 - win(T.forget + 0.95, T.forget + 1.15, t)));
  };
}
