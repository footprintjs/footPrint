/** The colours of each picture. Every kind of flow has its own place. */
import type { World } from '../motion/iso.ts';
import type { ShapeId } from './shapes.ts';

export const WORLDS = {
  steps: { near: '#1565b0', far: '#05203f', top: '#2f8ade', left: '#0c3f76', right: '#1860ad', edge: '#9fd2ff' },
  together: { near: '#0f6d78', far: '#042a35', top: '#1d95a0', left: '#0a4a55', right: '#126a76', edge: '#7fe3ea' },
  several: { near: '#5d6c1e', far: '#1c2208', top: '#87993c', left: '#3b4512', right: '#5b6a21', edge: '#dbe88f' },
  each: { near: '#8a2a6e', far: '#33092b', top: '#b84592', left: '#5c1748', right: '#842a68', edge: '#ffa6de' },
  loop: { near: '#5a2aa8', far: '#1b0c42', top: '#7f4fd6', left: '#3a1a7c', right: '#5229a4', edge: '#c3a1ff' },
  ask: { near: '#24306e', far: '#070b22', top: '#3d4c96', left: '#161f50', right: '#26326f', edge: '#94a5ee' },
  inside: { near: '#16713f', far: '#052a18', top: '#259a5b', left: '#0c4a2a', right: '#15703f', edge: '#8df0ba' },
  again: { near: '#a1431d', far: '#3a1008', top: '#cf6430', left: '#6d2710', right: '#97401c', edge: '#ffc29a' },
  fork: { near: '#2743b4', far: '#0a1550', top: '#4562d8', left: '#1c2f8c', right: '#2a42b0', edge: '#8ea6ff' },
  aside: { near: '#a02b4a', far: '#330a17', top: '#cd4b6c', left: '#631a2d', right: '#942a4b', edge: '#ffb0c2' },
  stream: { near: '#3c5b7a', far: '#101c2a', top: '#5b83a9', left: '#253a50', right: '#3b5b7b', edge: '#bcd8f2' },
} as const satisfies Record<ShapeId, World>;

/** The light colour of a kind of flow, for marks on a dark ground. What belongs to none is white. */
export const lightOf = (id: ShapeId | undefined): string => (id ? WORLDS[id].edge : '#fff');
