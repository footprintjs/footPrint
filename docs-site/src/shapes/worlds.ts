/** The colours of each picture. Every kind of flow has its own place. */
import type { World } from '../motion/iso.ts';
import type { ShapeId } from './shapes.ts';

export const WORLDS = {
  steps: { near: '#105697', far: '#05203f', top: '#2776bf', left: '#093565', right: '#135295', edge: '#9fd2ff' },
  together: { near: '#0b5d66', far: '#042a35', top: '#177f89', left: '#073e48', right: '#0e5a64', edge: '#7fe3ea' },
  several: { near: '#495616', far: '#1c2208', top: '#6c7a2e', left: '#2e360c', right: '#485418', edge: '#dbe88f' },
  each: { near: '#8a2a6e', far: '#33092b', top: '#b84592', left: '#5c1748', right: '#842a68', edge: '#ffa6de' },
  loop: { near: '#5a2aa8', far: '#1b0c42', top: '#7f4fd6', left: '#3a1a7c', right: '#5229a4', edge: '#c3a1ff' },
  ask: { near: '#24306e', far: '#070b22', top: '#3d4c96', left: '#161f50', right: '#26326f', edge: '#94a5ee' },
  inside: { near: '#116035', far: '#052a18', top: '#1e844d', left: '#093f23', right: '#106035', edge: '#8df0ba' },
  again: { near: '#8f3b19', far: '#3a1008', top: '#b8582a', left: '#60220d', right: '#863818', edge: '#ffc29a' },
  fork: { near: '#2743b4', far: '#0a1550', top: '#4562d8', left: '#1c2f8c', right: '#2a42b0', edge: '#8ea6ff' },
  aside: { near: '#992946', far: '#330a17', top: '#c44767', left: '#5e182b', right: '#8d2847', edge: '#ffb0c2' },
  stream: { near: '#36526f', far: '#101c2a', top: '#52779a', left: '#213448', right: '#355270', edge: '#bcd8f2' },
} as const satisfies Record<ShapeId, World>;

/** The light colour of a kind of flow, for marks on a dark ground. What belongs to none is white. */
export const lightOf = (id: ShapeId | undefined): string => (id ? WORLDS[id].edge : '#fff');
