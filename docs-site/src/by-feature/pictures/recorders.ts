/** One flight, and three recorders that hear it at the same time. Each one writes down what it cares about. */
import { flown, hop, words, type Hop, type Things } from '../../flight/hop.ts';
import { sure } from '../../kinds/tape.ts';
import type { Moves } from '../../motion/iso.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { counts, story, written } from '../samples/recorders.ts';
import type { Seen } from '../pictures.ts';

/** The screens: their left edge, how wide they are, and whose they are. */
const SCREENS = [[12, 186, 'narrative()'], [206, 92, 'metrics()'], [306, 82, 'mine']] as const;
const [TOP, LINE] = [150, 20];

export async function draw(things: Things): Promise<Seen> {
  const told = story.getEntries().filter(({ type }) => type === 'step').map(({ text }) => text.trim().replace(/^Step \d+: /, ''));
  const verbs = told.map((line) => line.split(' ')[0]);
  sure('recorders', verbs.join() === 'Write,Read,Write' && counts.reads() === 1 && counts.writes() === 2 && written.join() === 'total,tier');

  const one: Hop = hop([{ name: 'Add up', stays: 0.8 }, { name: 'Set tier', stays: 1.7 }], { rests: 1.8 });
  /** What happens, when, and over which step. */
  const events = [[one.comes[0]! + 0.2, 0], [one.comes[1]! + 0.2, 1], [one.comes[1]! + 1.1, 1]] as const;
  const lands = events.map(([at]) => at + 0.45);
  const drops = (follow: Moves) => events.flatMap(([at, stop], i) => SCREENS.filter((_, screen) => screen < 2 || verbs[i] === 'Write').map(([left, wide]) => {
    const [from, to] = [one.x[stop]!, left + wide / 2];
    return `<g transform="translate(${from} 76)"><circle class="drop" r="4.5" ${follow(new Track({ o: 0 }).to(at, 0.06, { o: 1 }).to(at, 0.45, { x: to - from, y: TOP - 72 }, 'in').to(at + 0.45, 0.08, { o: 0 }))}/></g>`;
  })).join('');
  const count = (verb: string) => [0, ...verbs.map((_, i) => verbs.slice(0, i + 1).filter((other) => other === verb).length)];
  const metric = (name: string, verb: string, y: number) => count(verb).map((value, i) => words(216, y, `${name} ${value}`, { from: i ? lands[i - 1] : 0, to: lands[i] }));
  const writes = verbs.flatMap((verb, i) => (verb === 'Write' ? [lands[i]!] : []));
  const over = one.leaves[1]!;
  return {
    picture: flown(WORLDS.aside, over + 2.8, one, things, {
      glass: [
        () => SCREENS.map(([left, wide]) => `<rect class="screen" x="${left}" y="${TOP}" width="${wide}" height="106" rx="8"/>`).join(''),
        ...SCREENS.map(([left, , name]) => words(left + 10, TOP + 21, name, { kind: 'about' })),
        ...told.map((line, i) => words(22, TOP + 45 + i * LINE, line, { from: lands[i] })),
        ...metric('reads ', 'Read', TOP + 45), ...metric('writes', 'Write', TOP + 45 + LINE),
        ...written.map((key, i) => words(316, TOP + 45 + i * LINE, key, { from: writes[i] })),
        drops,
      ],
    }),
    still: over + 0.6,
  };
}
