/** The story at the top of the page: a flowchart on yellow paper that stands up. Every part is worked out from one moment, so it runs in both directions. */
import type { Runs } from '../runs.ts';
import { STOPS, T, partOf } from '../script.ts';
import { light } from '../worlds.ts';
import { answers } from './answers.ts';
import { eye } from './eye.ts';
import { helper } from './folk.ts';
import { logo } from './logo.ts';
import { backwards } from './road.ts';
import { SHOTS } from './shots.ts';
import type { Plot } from './stage.ts';
import { world } from './world.ts';

export const story = (runs: Runs): Plot => ({
  end: T.end, stops: STOPS, partOf, light,
  eye: eye(SHOTS),
  parts: (to) => {
    const paper = world(to, runs);
    const acts = [backwards(to), helper(to), answers(to, runs), logo(to)];
    return (t, clock) => { paper(t, clock, light(t).grey); for (const act of acts) act(t, clock); };
  },
});
