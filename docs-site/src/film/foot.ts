/** A footprint of both films: a left foot and a right one, toes forward, flat on their sole. */
import { ExtrudeGeometry, Shape } from 'three';

const foot = (side: 1 | -1) => {
  const at = (x: number) => x * side;
  const sole = new Shape().moveTo(at(-0.02), -0.5);
  sole.bezierCurveTo(at(-0.2), -0.5, at(-0.2), -0.28, at(-0.17), -0.12);
  sole.bezierCurveTo(at(-0.14), 0.02, at(-0.27), 0.06, at(-0.25), 0.18);
  sole.bezierCurveTo(at(-0.22), 0.34, at(0.13), 0.38, at(0.21), 0.27);
  sole.bezierCurveTo(at(0.29), 0.16, at(0.19), 0.02, at(0.13), -0.1);
  sole.bezierCurveTo(at(0.1), -0.22, at(0.18), -0.5, at(-0.02), -0.5);
  const toes = ([[0.16, 0.45, 0.085], [0.02, 0.5, 0.06], [-0.095, 0.48, 0.052], [-0.19, 0.43, 0.046], [-0.268, 0.36, 0.04]] as const).map(([x, y, r]) => {
    const toe = new Shape();
    toe.absarc(at(x), y, r, 0, Math.PI * 2, false);
    return toe;
  });
  return new ExtrudeGeometry([sole, ...toes], { depth: 0.03, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 10 });
};
export const feet = () => [foot(1), foot(-1)] as const;
