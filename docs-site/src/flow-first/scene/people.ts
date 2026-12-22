/** The two people of the film: the one who owns the flow, with a shop, and a customer, at home. */
import { BoxGeometry, CapsuleGeometry, ConeGeometry, Group, MeshStandardMaterial, type Mesh, SphereGeometry, TorusGeometry } from 'three';
import { put, slab, solid } from '../../film/look.ts';
import { lerp, win } from '../../film/math.ts';
import { SAYS, THERE, stands, type Who } from '../cast.ts';
import { pop, size, type Act } from './stage.ts';

const paint = (color: string, lit = 0) => new MeshStandardMaterial({ color, roughness: 0.62, emissive: color, emissiveIntensity: lit });
interface Look { readonly skin: string; readonly hair: string; readonly top: string; readonly legs: string; readonly apron?: string; readonly bun?: boolean; readonly holds: 'list' | 'phone' }
interface Person { readonly all: Group; readonly arms: readonly [Group, Group]; readonly head: Group; readonly mouth: Mesh; readonly brows: readonly [Mesh, Mesh] }

function person(to: Group, { skin, hair, top, legs, apron, bun, holds }: Look): Person {
  const all = put(to, new Group());
  const [flesh, cloth, dark, locks] = [paint(skin), paint(top), paint('#1a1f3d'), paint(hair)];
  for (const x of [-0.2, 0.2]) {
    solid(all, new CapsuleGeometry(0.17, 0.42, 6, 14), paint(legs), [x, 0.42, 0]);
    solid(all, new SphereGeometry(0.2, 18, 12), dark, [x, 0.12, 0.08]).scale.set(1, 0.62, 1.4);
  }
  solid(all, new CapsuleGeometry(0.43, 0.42, 10, 26), cloth, [0, 1.16, 0]).scale.z = 0.78;
  if (apron) solid(all, slab(0.6, 0.86, 0.08, { round: 0.14 }), paint(apron), [0, 1.02, 0.4]);
  const arm = (side: 1 | -1) => {
    const one = put(all, new Group(), [side * 0.46, 1.48, 0]);
    solid(one, new CapsuleGeometry(0.13, 0.5, 6, 14), cloth, [0, -0.32, 0]);
    solid(one, new SphereGeometry(0.14, 16, 12), flesh, [0, -0.7, 0]);
    return one;
  };
  const arms = [arm(-1), arm(1)] as const;
  if (holds === 'phone') solid(arms[1], slab(0.26, 0.46, 0.06, { round: 0.06 }), paint('#8fd0ff', 0.7), [0, -0.86, 0.12]);
  else solid(arms[1], slab(0.46, 0.6, 0.05, { round: 0.05 }), paint('#f7f1df'), [0, -0.86, 0.14]);
  const head = put(all, new Group(), [0, 2.22, 0]);
  solid(head, new SphereGeometry(0.5, 32, 24), flesh);
  solid(head, new SphereGeometry(0.55, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.52), locks, [0, 0.03, -0.05]).rotation.x = -0.5;
  if (bun) solid(head, new SphereGeometry(0.3, 22, 16), locks, [0, 0.52, -0.16]);
  else solid(head, new SphereGeometry(0.5, 28, 16, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.34), locks, [0, 0, 0.035]);
  for (const x of [-0.17, 0.17]) solid(head, new SphereGeometry(0.062, 14, 10), dark, [x, 0.04, 0.47], false);
  solid(head, new SphereGeometry(0.06, 12, 10), flesh, [0, -0.07, 0.52], false);
  // half a ring, upside down: as it gets flat and turns over, a smile becomes a frown
  const mouth = solid(head, new TorusGeometry(0.15, 0.034, 8, 18, Math.PI).rotateZ(Math.PI), paint('#6b1f22'), [0, -0.2, 0.46], false);
  mouth.rotation.x = 0.3;
  const brows = [-1, 1].map((side) => solid(head, new CapsuleGeometry(0.034, 0.14, 4, 8).rotateZ(Math.PI / 2), locks, [side * 0.18, 0.17, 0.465], false)) as [Mesh, Mesh];
  return { all, arms, head, mouth, brows };
}

/** The shop of the owner: a wall, a lit window, and a roof in stripes. */
function shop(to: Group): Group {
  const one = put(to, new Group());
  solid(one, new BoxGeometry(5, 3, 1.6), paint('#e9dcc0'), [0, 1.5, 0]);
  solid(one, slab(1.9, 1.3, 0.1), paint('#ffd98a', 0.75), [-1.1, 1.5, 0.86]);
  solid(one, slab(1.1, 2, 0.1, { round: 0.1 }), paint('#2b3f8f'), [1.3, 1, 0.86]);
  for (let i = 0; i < 8; i++) solid(one, slab(0.65, 1.2, 0.1, { round: 0.12 }), paint(i % 2 ? '#fff6e2' : '#ffb81f'), [-2.27 + i * 0.65, 2.6, 1.2]).rotation.x = -0.9;
  return one;
}
/** The home of the customer: a lit window, a door and a roof. */
function home(to: Group): Group {
  const one = put(to, new Group());
  solid(one, new BoxGeometry(3.6, 2.2, 2.4), paint('#f0e4da'), [0, 1.1, 0]);
  const roof = solid(one, new ConeGeometry(3, 1.5, 4), paint('#c8553d'), [0, 2.95, 0]);
  roof.rotation.y = Math.PI / 4;
  roof.scale.z = 0.8;
  solid(one, slab(0.8, 1.5, 0.1, { round: 0.1 }), paint('#7a4a2b'), [0.8, 0.75, 1.26]);
  solid(one, slab(1, 0.9, 0.1, { round: 0.1 }), paint('#ffd98a', 0.8), [-0.8, 1.2, 1.26]);
  return one;
}

export function people(to: Group): Act {
  const cast: Readonly<Record<Who, Person>> = {
    owner: person(to, { skin: '#c98a5e', hair: '#2a1a14', top: '#ffb81f', legs: '#2c3a78', apron: '#2447b5', holds: 'list' }),
    customer: person(to, { skin: '#8d5637', hair: '#3a1d14', top: '#ff7f50', legs: '#3a2f63', bun: true, holds: 'phone' }),
  };
  const [store, house] = [shop(to), home(to)];
  store.position.set(22.8, 0, -4.6);
  store.rotation.y = -0.2;
  house.position.set(27, 0, -3.4);
  house.rotation.y = -0.32;
  const there = (who: keyof typeof THERE, t: number) => Math.max(...THERE[who].map(([from, until]) => pop(t, from, until)));

  return (t, clock) => {
    size(store, there('shop', t) * 1.12);
    size(house, there('home', t) * 1.1);
    for (const who of Object.keys(cast) as Who[]) {
      const { all, arms, head, mouth, brows } = cast[who];
      size(all, there(who, t) * 1.25);
      if (!all.visible) continue;
      const { x, z, turn, mood, arms: [leftFore, leftOut, rightFore, rightOut], walks } = stands(who, t);
      const said = Object.values(SAYS[who]);
      const speaks = said.some(([from]) => t > from && t < from + 1.5);
      // a hop when it begins to speak, and small jumps while both arms are up
      const hop = said.reduce((most, [at]) => Math.max(most, Math.sin(Math.PI * win(at, at + 0.4, t))), 0);
      const jumps = win(2.2, 2.6, Math.min(-leftOut!, rightOut!)) * Math.abs(Math.sin(clock * 6));
      all.position.set(x, (hop + jumps) * 0.3 + walks * Math.abs(Math.sin(t * 14)) * 0.16, z);
      all.rotation.set(0, turn, walks * Math.sin(t * 14) * 0.07);
      const sway = Math.sin(clock * 2.2) * 0.05;
      arms[0].rotation.set(leftFore!, 0, leftOut! + sway);
      arms[1].rotation.set(rightFore!, 0, rightOut! - sway);
      // the eye is above, so they look up. Who worries lets the head hang a little, and shakes it
      head.rotation.set(-0.52 + Math.max(0, -mood) * 0.12, Math.max(0, -mood) * Math.sin(clock * 2.6) * 0.16, Math.sin(clock * 1.3) * 0.04);
      mouth.position.y = -0.2 - Math.max(0, -mood) * 0.14;
      mouth.scale.set(1, (Math.abs(mood) < 0.12 ? 0.12 : mood) * (speaks ? 1 + Math.sin(clock * 21) * 0.55 : 1), 1);
      brows.forEach((brow, i) => {
        brow.rotation.z = (i ? -1 : 1) * lerp(0.12, 0.5, Math.max(0, -mood));
        brow.position.y = 0.17 + Math.max(0, mood) * 0.05;
      });
    }
  };
}
