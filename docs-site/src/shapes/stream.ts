/** Words leave the step one by one, while it is still at work. */
import { Scene, stay } from '../motion/iso.ts';
import { CUSTOMER, person } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import { stream } from '../kinds/charts.ts';
import { sentence, sure, tape, wrote } from '../kinds/tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function streamPicture(): Promise<Shown> {
  const run = await tape(stream);
  const words = run.heard.filter(({ hook }) => hook === 'onToken').map(({ value }) => value!.trim());
  const [answer] = wrote(run, 'answer', 'answer');
  const [lastWord, end] = [run.heard.findLastIndex(({ hook }) => hook === 'onToken'), run.heard.findIndex(({ hook, id }) => hook === 'onStageEnd' && id.startsWith('answer#'))];
  sure('stream', words.length === 4 && answer === words.join(' ') && lastWord < end);

  const s = new Scene(WORLDS.stream);
  s.way([[[-250, 0], [-40, 0]]]);
  s.way([[[-40, 0], [190, 0]]], 'belt');
  const read = s.block([-160, 0], 'Read', { w: 76 });
  const says = s.block([-40, 0], 'Answer', { w: 84, d: 64, back: 16 });
  const long = 0.55 * words.length + 0.5;
  const [, , there] = s.walk([[-250, 0], stay(read, 0.4), stay(says, long)], 0.1);
  s.thing([206, -6], person(CUSTOMER));
  words.forEach((word, i) => {
    const from = there! + 0.3 + i * 0.55;
    const [dx, dy] = [172 * Math.sqrt(3) / 2, 172 / 2];
    s.sign([-14, 0, 6], word, from, from + 1.7, 'paper', new Track().to(from + 0.1, 1.5, { x: dx, y: dy }, 'even'));
  });
  const whole = there! + 0.3 + words.length * 0.55 + 1.35;
  s.sign([206, -6, 42], answer!, whole, whole + 2.2, 'yes');
  return {
    picture: s.done(),
    still: there! + 2.2,
    lines: [[there! + 0.3, sentence(run, 'stage', 'answer')], [there! + long, sentence(run, 'step', 'answer').replace(/^Step \d+: /, '')]],
  };
}
