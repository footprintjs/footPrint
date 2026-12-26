/** What the parts of the home page film share. */
import { AdditiveBlending, CanvasTexture, Group, Sprite, SpriteMaterial, type Object3D } from 'three';
import { colour, glow, matter, put, slab, solid, words, type Role, type V } from '../../film/look.ts';
import { ease, win } from '../../film/math.ts';

/** Draws one part as it is at `t`. `clock` goes on for what moves by itself. */
export type Act = (t: number, clock: number) => void;
/** How far a card on the table leans back to face the eye. */
export const FACING = -0.62;
/** A soft point of light, or one with four rays. */
export function shine(rays: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext('2d')!;
  const ball = pen.createRadialGradient(128, 128, 0, 128, 128, rays ? 70 : 128);
  for (const [stop, much] of [[0, 1], [0.12, 0.9], [0.3, 0.25], [1, 0]] as const) ball.addColorStop(stop, `rgb(255 255 255 / ${much})`);
  pen.fillStyle = ball;
  pen.fillRect(0, 0, 256, 256);
  if (rays) {
    pen.globalCompositeOperation = 'lighter';
    for (const turn of [0, Math.PI / 2]) {
      pen.setTransform(Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 128, 128);
      const ray = pen.createLinearGradient(-128, 0, 128, 0);
      for (const [stop, much] of [[0, 0], [0.5, 1], [1, 0]] as const) ray.addColorStop(stop, `rgb(255 255 255 / ${much})`);
      pen.fillStyle = ray;
      pen.beginPath();
      pen.moveTo(-128, 0);
      pen.quadraticCurveTo(0, -5, 128, 0);
      pen.quadraticCurveTo(0, 5, -128, 0);
      pen.fill();
    }
  }
  return new CanvasTexture(canvas);
}
export const light = (map: CanvasTexture, role: 'gold' | 'words' | 'line') => new Sprite(new SpriteMaterial({ map, color: colour[role], blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));

/** Shows a thing from one moment to another: it pops up, and goes. */
export const pop = (t: number, from: number, to = Infinity) => ease.back(win(from, from + 0.3, t)) * (1 - win(to - 0.2, to, t));
export const size = (one: Group, much: number) => {
  one.visible = much > 0.01;
  one.scale.setScalar(Math.max(0.001, much));
};

/** What is written on a board of each kind. */
const INK = { paper: 'ink', panel: 'dim', gold: 'onGold', oldBox: 'oldWords' } as const satisfies Partial<Record<Role, Role>>;
interface Look { readonly high?: number; readonly role?: keyof typeof INK; readonly lean?: number; readonly mono?: boolean; readonly tail?: number }
/** A small board with words on it, one under the other. With a `tail` it is something somebody says. */
export function board(to: Object3D, lines: readonly (string | readonly [text: string, role: Role])[], at: V, { high = 0.46, role = 'paper', lean = FACING, mono = false, tail }: Look = {}): Group {
  const one = put(to, new Group(), at);
  one.rotation.x = lean;
  const ink: Role = INK[role];
  const tall = lines.length * high * 1.32;
  const wide = Math.max(...lines.map((line, i) => {
    const [text, own] = typeof line === 'string' ? [line, ink] as const : line;
    return words(one, text, high, [0, tall / 2 - (i + 0.5) * high * 1.32, 0.02], { role: own, weight: 700, mono, from: 'middle' }).wide;
  }));
  const paint = role === 'gold' ? glow(role, 0.3) : matter(role, { roughness: 0.7, metalness: 0 });
  solid(one, slab(wide + high * 1.4, tall + high * 0.8, 0.14, { round: high * 0.6 }), paint);
  if (tail !== undefined) solid(one, slab(0.5, 0.5, 0.1, { round: 0.06 }), paint, [tail, -tall / 2 - high * 0.36, -0.02]).rotation.z = Math.PI / 4;
  return one;
}
