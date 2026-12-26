/** Everything AI reads costs tokens, so everything it has read lands on a pile. At the end both piles stand side by side: the old way in grey, the new one in gold. */
import { Group } from 'three';
import { matter, put, slab, solid, words } from '../../film/look.ts';
import { ease, lerp, rng, win } from '../../film/math.ts';
import { FIRST_READ, LOOKS, PILE, SIDE_BY_SIDE, landsAt } from '../plan.ts';
import { T } from '../script.ts';
import { board, pop, size, type Act } from './stage.ts';

const THICK = 0.19;
const FLAT = -Math.PI / 2;
/** At the end the sheets drop on the two piles, from a little above them: higher up are the words. */
const drops = (at: number, t: number) => {
  const down = win(at, at + 0.35, t);
  return { grown: win(0, 0.3, down), above: (1 - ease.out(down)) * 2.2 };
};

export function piles(to: Group, there: Group): Act {
  const random = rng(31);
  const paints = { file: matter('old', { roughness: 0.8, metalness: 0 }), log: matter('oldDark', { roughness: 0.7 }), flow: matter('gold', { roughness: 0.6, metalness: 0 }) };
  const shape = slab(3.1, 2, THICK * 0.86, { round: 0.08 });
  const one = (where: Group, kind: keyof typeof paints) => {
    const sheet = put(where, new Group());
    solid(sheet, shape, paints[kind]).rotation.x = FLAT;
    return sheet;
  };
  const old = LOOKS.map((look, i) => ({ look, i, grows: one(there, look.kind), stands: one(to, look.kind), turn: (random() - 0.5) * 0.35, x: (random() - 0.5) * 0.3, z: (random() - 0.5) * 0.24 }));
  const first = FIRST_READ.map((text, i) => {
    const sheet = one(to, 'flow');
    const print = words(sheet, text, 0.5, [0, 0.012, 0], { role: 'onGold', weight: 700, from: 'middle' });
    print.rotation.x = FLAT;
    return { i, sheet, turn: (random() - 0.5) * 0.2 };
  });
  const names = [
    board(to, ['the old way'], [SIDE_BY_SIDE.old.x, 0.32, SIDE_BY_SIDE.old.z + 2.5], { role: 'oldBox', lean: -0.4 }),
    board(to, ['the new way'], [SIDE_BY_SIDE.first.x, 0.32, SIDE_BY_SIDE.first.z + 2.5], { role: 'gold', lean: -0.4 }),
  ];

  const soFar = board(there, ['read so far'], [PILE.x - 0.1, 0.3, PILE.z + 2], { role: 'oldBox', lean: -0.5, high: 0.42 });

  return (t) => {
    size(soFar, pop(t, landsAt(LOOKS[0]!) + 0.3, T.turn + 0.3));
    const leaves = 1 - win(T.rise + 0.4, T.rise + 0.9, t);
    for (const { look, i, grows, stands, turn, x, z } of old) {
      const [high, from] = [THICK * (i + 1), landsAt(look)];
      // from where it was read to the top of the pile
      const flown = win(from, from + 0.42, t);
      const cleared = win(T.turn + 0.3 + (LOOKS.length - i) * 0.02, T.turn + 1.2 + (LOOKS.length - i) * 0.02, t);
      grows.visible = flown > 0 && cleared < 1;
      const far = ease.inOut(flown);
      grows.position.set(lerp(look.x, PILE.x + x, far), lerp(0.5, high, far) + Math.sin(Math.PI * flown) * 2.4 + cleared ** 2 * 18, lerp(look.z, PILE.z + z, far));
      grows.rotation.y = lerp(0.6, turn, far);
      grows.scale.setScalar(lerp(0.5, 1, far));
      const { grown, above } = drops(T.piles + 0.35 + i * 0.1, t);
      size(stands, grown * leaves);
      stands.position.set(SIDE_BY_SIDE.old.x + x, high + above, SIDE_BY_SIDE.old.z + z);
      stands.rotation.y = turn;
    }
    for (const { i, sheet, turn } of first) {
      const { grown, above } = drops(T.piles + 0.6 + i * 0.5, t);
      size(sheet, grown * leaves);
      sheet.position.set(SIDE_BY_SIDE.first.x, THICK * (i + 1) + above, SIDE_BY_SIDE.first.z);
      sheet.rotation.y = turn;
    }
    names.forEach((name, i) => size(name, pop(t, T.piles + 0.3 + i * 0.2, T.rise + 0.8)));
  };
}
