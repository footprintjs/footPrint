/** One order that matches the rule, then one that does not: the same fork, two ways out. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { fork } from './charts.ts';
import { sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function forkPicture(): Promise<Shown> {
  const [big, small] = [await tape(fork, { input: { total: 149 } }), await tape(fork, { input: { total: 60 } })];
  const [[premium], [standard]] = [wrote(big, 'tier', 'tier'), wrote(small, 'tier', 'tier')];
  const [[air], [road]] = [wrote(big, 'express', 'ship'), wrote(small, 'standard', 'ship')];
  sure('fork', premium === 'premium' && Boolean(standard && air && road));

  const s = new Scene(WORLDS.fork);
  s.way([[[-190, 0], [60, 0], [60, -62], [224, -62]], [[60, 0], [60, 62], [224, 62]]]);
  const tier = s.block([-122, 0], 'Set tier');
  const pick = s.block([-8, 0], 'Pick', { w: 74, d: 74, back: 20 });
  const express = s.block([140, -62], 'Express');
  const slow = s.block([140, 62], 'Standard');
  const start: At = [-196, 0];
  const one = s.walk([start, stay(tier, 0.4), stay(pick, 1), [60, 0], [60, -62], stay(express, 0.6), [222, -62]], 0.1);
  s.sign(tier, premium!, one[1]! + 0.1, one[1]! + 1.4);
  s.sign(pick, 'premium ✓', one[2]! + 0.15, one[2]! + 1.6, 'yes');
  s.sign(express, air!, one[5]! + 0.1, one[5]! + 1.4);
  const two = s.walk([start, stay(tier, 0.4), stay(pick, 1), [60, 0], [60, 62], stay(slow, 0.6), [222, 62]], one[6]! - 0.1);
  s.sign(tier, standard!, two[1]! + 0.1, two[1]! + 1.4);
  s.sign(pick, 'premium ✗', two[2]! + 0.15, two[2]! + 1.6, 'no');
  s.sign(slow, road!, two[5]! + 0.1, two[5]! + 1.4);
  return {
    picture: s.done(),
    still: one[2]! + 0.9,
    lines: [[one[2]! + 0.2, sentence(big, 'condition')], [two[2]! + 0.2, sentence(small, 'condition')]],
    lit: [["'Set tier'", tier.works], ["'Pick shipping'", pick.works], ["'Express'", express.works], ["'Standard'", slow.works]],
  };
}
