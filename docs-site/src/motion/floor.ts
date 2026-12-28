/** The floor of the pictures, seen from above and from the side. A place is [x, y] on it and how high it is: x goes to the lower right of the picture, y to the lower left. */
export const [COS, SIN] = [Math.sqrt(3) / 2, 0.5] as const;
export type At = readonly [x: number, y: number, z?: number];
/** Where a place of the world is in the picture. */
export const seen = ([x, y, z = 0]: At): readonly [number, number] => [(x - y) * COS, (x + y) * SIN - z];
/** The place on the floor that is at this point of the picture. */
export const under = (x: number, y: number): At => [(x / COS + y / SIN) / 2, (y / SIN - x / COS) / 2];
/** Lays a drawing flat on the floor. */
export const FLAT = `matrix(${COS.toFixed(4)} ${SIN} ${(-COS).toFixed(4)} ${SIN} 0 0)`;
