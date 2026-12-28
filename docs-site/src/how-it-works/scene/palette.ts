/**
 * The colours of the film: a flowchart on yellow paper, in the colours that most people know. Green begins and ends, orange is
 * a step, blue is a decision.
 */
export const PAINTS = {
  paper: '#fffaf0', ink: '#2a1d10', soft: '#7a6654', read: '#1f5fc0', wrote: '#8a4b00', onGold: '#2b1500', grid: '#d9b765', tile: '#ffb468', ends: '#7fdc9b', fork: '#93c3fb', words: '#2a1d10', dim: '#6a4a26', line: '#b8430f', slot: '#fff0d2', gold: '#ffbe1a', print: '#a8380b', green: '#12a866', blue: '#1f4f96', warn: '#d8500f', panel: '#fffaf0', shade: '#7a5320',
} as const;
export type Role = keyof typeof PAINTS;
