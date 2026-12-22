/** The old way has no lines to follow: its threads run over each other all over the table. At the turn they pull straight, into the line of the flow. */
import { Color, Group, Mesh, MeshStandardMaterial, type TubeGeometry } from 'three';
import { colour, put, tube, type V } from '../../film/look.ts';
import { ease, lerp, rng, win } from '../../film/math.ts';
import { T } from '../script.ts';
import type { Act } from './stage.ts';

const BITS = 110;
export function tangle(to: Group): Act {
  const [all, random] = [put(to, new Group()), rng(41)];
  const paints = ['#8a4a2e', '#6a3626', '#a5632f'].map((hex) => ({ was: new Color(hex), paint: new MeshStandardMaterial({ roughness: 0.9, transparent: true }) }));
  const threads = Array.from({ length: 13 }, (_, n) => {
    const points: V[] = Array.from({ length: 9 }, (_, i) => [-1 + i * 4.4 + (random() - 0.5) * 7, 0.03 + random() * 0.05, -9.5 + random() * 16]);
    const line = put(all, new Mesh(tube(points, 0.05, BITS), paints[n % 3]!.paint)) as Mesh<TubeGeometry>;
    line.receiveShadow = true;
    return { line, at: T.write + 0.5 + n * 0.17 };
  });
  return (t) => {
    const straight = ease.inOut(win(T.tidy - 0.2, T.tidy + 0.8, t));
    const gone = win(T.draw + 0.8, T.draw + 1.5, t);
    all.visible = t > T.write && gone < 1;
    all.scale.z = lerp(1, 0.004, straight);
    for (const { was, paint } of paints) {
      paint.color.copy(was).lerp(colour.line, straight);
      paint.emissive.copy(colour.line);
      paint.emissiveIntensity = straight * 0.7;
      paint.opacity = 1 - gone;
    }
    for (const { line, at } of threads) line.geometry.setDrawRange(0, Math.ceil(BITS * win(at, at + 1.1, t)) * 48);
  };
}
