/** The colours of each picture. Every kind of flow has its own place. */
import type { World } from '../motion/iso.ts';

export const WORLDS = {
  blue: { near: '#2743b4', far: '#0a1550', top: '#4562d8', left: '#1c2f8c', right: '#2a42b0', edge: '#8ea6ff' },
  violet: { near: '#5a2aa8', far: '#1b0c42', top: '#7f4fd6', left: '#3a1a7c', right: '#5229a4', edge: '#c3a1ff' },
  teal: { near: '#0f6d78', far: '#042a35', top: '#1d95a0', left: '#0a4a55', right: '#126a76', edge: '#7fe3ea' },
  plum: { near: '#8a2a6e', far: '#33092b', top: '#b84592', left: '#5c1748', right: '#842a68', edge: '#ffa6de' },
  ember: { near: '#a1431d', far: '#3a1008', top: '#cf6430', left: '#6d2710', right: '#97401c', edge: '#ffc29a' },
  night: { near: '#24306e', far: '#070b22', top: '#3d4c96', left: '#161f50', right: '#26326f', edge: '#94a5ee' },
  green: { near: '#16713f', far: '#052a18', top: '#259a5b', left: '#0c4a2a', right: '#15703f', edge: '#8df0ba' },
} as const satisfies Record<string, World>;
