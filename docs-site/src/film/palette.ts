/**
 * The colours that both films are made of. One rule goes through them: the old way is grey and dark, and the new way is a flowchart
 * on yellow paper, in the colours that most people know: green begins and ends, orange is a step, blue is a decision.
 */
const PAPER = { paper: '#fffaf0', ink: '#2a1d10', soft: '#7a6654', read: '#1f5fc0', wrote: '#8a4b00', onGold: '#2b1500' };
/** The old way: grey paper, grey boxes, and red for what does not hold. */
export const OLD_WAY = { old: '#c9cdd3', oldInk: '#2f343b', oldSoft: '#646b75', oldBox: '#5f6670', oldDark: '#2b2f36', oldWords: '#e6e9ed', alarm: '#e0424a' };
/** For a dark sky: the old way, and the stars at the end. */
export const NIGHT = {
  ...PAPER, ...OLD_WAY, grid: '#7a4029', tile: '#8f3a18', ends: '#1c7c45', fork: '#1f4f96', words: '#fff3ea', dim: '#e6b9a3', line: '#ff9a63', slot: '#2b1008', gold: '#ffc93a', print: '#ffc93a', green: '#35e09a', blue: '#8cc8ff', warn: '#ff9d5c', panel: '#4c2011', shade: '#000000',
};
export type Role = keyof typeof NIGHT;
export type Palette = Readonly<Record<Role, string>>;
/** The new way: yellow paper. */
export const DAY: Palette = {
  ...PAPER, ...OLD_WAY, grid: '#d9b765', tile: '#ffb468', ends: '#7fdc9b', fork: '#93c3fb', words: '#2a1d10', dim: '#6a4a26', line: '#b8430f', slot: '#fff0d2', gold: '#ffbe1a', print: '#a8380b', green: '#12a866', blue: '#1f4f96', warn: '#d8500f', panel: '#fffaf0', shade: '#7a5320',
};
