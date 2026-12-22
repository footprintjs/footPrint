/** Three passes round a loop. The third one is good enough, and the walk leaves. */
import { Scene, stay, type At } from '../motion/iso.ts';
import { loop } from './charts.ts';
import { order, sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function loopPicture(): Promise<Shown> {
  const run = await tape(loop);
  const [rounds, scores] = [wrote(run, 'draft', 'round'), wrote(run, 'check', 'score')];
  sure('loop', rounds.length === 3 && scores.length === 3 && order(run, 'onLoop').length === 2 && order(run, 'onBreak').length === 1);

  const s = new Scene(WORLDS.loop);
  s.way([[[-200, -50], [186, -50]], [[70, -50], [70, 54], [-72, 54], [-72, -50]]]);
  const draft = s.block([-72, -50], 'Draft', { w: 78, d: 62 });
  const check = s.block([70, -50], 'Check', { w: 78, d: 62 });
  const back: At[] = [[70, 54], [-72, 54]];
  const pass = [stay(draft, 0.45), stay(check, 0.6)];
  const seen = s.walk([[-190, -50], ...pass, ...back, ...pass, ...back, ...pass, [184, -50]], 0.1, { speed: 175, fades: 1.1 });
  rounds.forEach((round, i) => s.sign(draft, `draft ${round}`, seen[1 + 4 * i]! + 0.05, seen[1 + 4 * i]! + 1));
  scores.forEach((score, i) => s.sign(check, `${score} ${i === 2 ? '✓' : '✗'}`, seen[2 + 4 * i]! + 0.1, seen[2 + 4 * i]! + 1.15, i === 2 ? 'yes' : 'no'));
  return {
    picture: s.done(),
    still: seen[10]! + 0.4,
    lines: [
      ...[0, 1].map((n): [number, string] => [seen[2 + 4 * n]! + 0.5, sentence(run, 'loop', 'check', n)]),
      [seen[10]! + 0.4, sentence(run, 'break')],
    ],
    lit: [["'Write a draft'", draft.works], ["'Check it'", check.works], ['.loopTo(', [0, 1].map((n) => [seen[2 + 4 * n]! + 0.6, seen[5 + 4 * n]! - 0.3] as const)]],
  };
}
