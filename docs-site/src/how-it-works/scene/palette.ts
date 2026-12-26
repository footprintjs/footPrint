/** The table of this film by night and by day: ember, as the rest of the site. */
import type { Palette } from '../../film/look.ts';

const PAPER = { paper: '#f7eedd', ink: '#2b2016', soft: '#7a6654', read: '#1f5fc0', wrote: '#8a4b00', onGold: '#2b1500' };
export const EMBER: Palette = {
  ...PAPER, grid: '#7a4029', tile: '#8f3a18', words: '#fff3ea', dim: '#e6b9a3', line: '#ff9a63', slot: '#2b1008', gold: '#ffc93a', green: '#35e09a', blue: '#8cc8ff', warn: '#ff9d5c', panel: '#4c2011', shade: '#000000',
};
export const DAYLIGHT: Palette = {
  ...PAPER, grid: '#eacbb6', tile: '#fffdfa', words: '#2a1610', dim: '#7d5946', line: '#d2601f', slot: '#f4dfcf', gold: '#ffbe1a', green: '#12b272', blue: '#2f74ea', warn: '#d8500f', panel: '#fffdfa', shade: '#6b2f14',
};
