/**
 * What each picture of the airfield shows: [left, top, width, height] in the units of the drawing, seen from its place on
 * the ground. Blender draws them from the same numbers (../real/bake/field.mjs).
 */
export const FRAMES = {
  field: [-252, -172, 480, 348],
  plane: [-62, -60, 124, 92],
  shade: [-56, -56, 150, 96],
  cart: [-58, -60, 142, 106],
  clock: [-34, -66, 112, 88],
} as const;
export type Thing = keyof typeof FRAMES;
