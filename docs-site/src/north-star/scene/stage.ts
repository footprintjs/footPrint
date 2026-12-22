/** What the parts of the home page film share. */
import { AdditiveBlending, CanvasTexture, Sprite, SpriteMaterial } from 'three';
import { colour } from '../../film/look.ts';
import { lerp } from '../../film/math.ts';
import { T } from '../script.ts';

/** Draws one part as it is at `t`. `clock` goes on for what moves by itself. */
export type Act = (t: number, clock: number) => void;
/** How far a card on the table leans back to face the eye. */
export const FACING = -0.62;
/** The moment the run stands on a box. */
export const reaches = (box: number) => lerp(T.walk, T.stood, 0.13 + box * 0.166);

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
export const light = (map: CanvasTexture, role: 'gold' | 'green' | 'words' | 'line' | 'blue') => new Sprite(new SpriteMaterial({ map, color: colour[role], blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
