/** The colours that both films are made of. One rule goes through them: the old way is grey, and the new way has the ember and gold of this site. */

const PAPER = { paper: '#f7eedd', ink: '#2b2016', soft: '#7a6654', read: '#1f5fc0', wrote: '#8a4b00', onGold: '#2b1500' };
/** The old way: grey paper, grey boxes, and red for what does not hold. No theme of the site changes it. */
export const OLD_WAY = { old: '#c9cdd3', oldInk: '#2f343b', oldSoft: '#646b75', oldBox: '#5f6670', oldDark: '#2b2f36', oldWords: '#e6e9ed', alarm: '#e0424a' };
export const EMBER = {
  ...PAPER, ...OLD_WAY, grid: '#7a4029', tile: '#8f3a18', words: '#fff3ea', dim: '#e6b9a3', line: '#ff9a63', slot: '#2b1008', gold: '#ffc93a', green: '#35e09a', blue: '#8cc8ff', warn: '#ff9d5c', panel: '#4c2011', shade: '#000000',
};
export type Role = keyof typeof EMBER;
export type Palette = Readonly<Record<Role, string>>;
export const DAYLIGHT: Palette = {
  ...PAPER, ...OLD_WAY, grid: '#eacbb6', tile: '#fffdfa', words: '#2a1610', dim: '#7d5946', line: '#d2601f', slot: '#f4dfcf', gold: '#ffbe1a', green: '#12b272', blue: '#2f74ea', warn: '#d8500f', panel: '#fffdfa', shade: '#6b2f14',
};
