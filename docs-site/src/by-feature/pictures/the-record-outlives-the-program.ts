/** Each step goes into the file while the plane still flies. Then the program is killed, and what was in the file is still there. */
import { killed } from '../../features/killed.ts';
import { call, flown, hop, HIGH, WIDE, words, type Hop, type Things } from '../../flight/hop.ts';
import { sure } from '../../kinds/tape.ts';
import type { Moves } from '../../motion/iso.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import type { Seen } from '../pictures.ts';

export async function draw(things: Things): Promise<Seen> {
  const { lines, done, during } = await killed();
  sure('the-record-outlives-the-program', [...done, during].join() === 'Order,Charge,Ship' && lines.map(({ kind }) => kind).join() === 'opened,commit,note,commit');

  const { recorder: box } = things;
  const one: Hop = hop([...done, during].map((name) => ({ name, stays: 0.9, ...(name === during && { ends: 'open' as const }) })), { end: 'gone' });
  const [order, charge] = one.comes;
  const cut = one.leaves[2]!;
  const comes = [0.4, order! + 0.7, charge! + 0.5, charge! + 1];
  const slips = [[order! + 0.25, 0], [charge! + 0.05, 1], [charge! + 0.55, 1]] as const;
  const [LEFT, TOP] = [150, 146];
  const dark = (follow: Moves) => `<rect class="dark" width="${WIDE}" height="132" ${follow(new Track({ o: 0 }).to(cut, 0.1, { o: 0.8 }))}/>`;
  const falls = (follow: Moves) => slips.map(([at, stop]) => `<g transform="translate(${one.x[stop]} 76)"><rect class="drop" x="-9" y="-5" width="18" height="10" rx="1.5" ${follow(new Track({ o: 0, r: -20 }).to(at, 0.06, { o: 1 }).to(at, 0.42, { x: 76 - one.x[stop]!, y: 96, r: 12 }, 'in').to(at + 0.42, 0.06, { o: 0 }))}/></g>`).join('');
  return {
    picture: flown(WORLDS.inside, cut + 3.8, one, things, {
      sky: [dark, call(one.x[2]!, 'killed', cut + 0.25, cut + 3.4, 'no')],
      glass: [
        falls,
        () => `<image href="${box.src}" x="14" y="158" width="122" height="${Math.round((122 * box.height) / box.width)}"/>`,
        () => `<rect class="screen" x="${LEFT}" y="${TOP}" width="${WIDE - LEFT - 12}" height="${HIGH - TOP - 12}" rx="8"/>`,
        words(LEFT + 11, TOP + 21, 'orders.jsonl', { kind: 'about' }),
        ...lines.map(({ kind, of, tells }, i) => words(LEFT + 11, TOP + 44 + i * 19, [kind === 'commit' ? of : kind === 'note' ? `  ${of}` : kind, tells && `(${tells})`].filter(Boolean).join(' '), { from: comes[i], kind: kind === 'commit' ? '' : 'quiet' })),
      ],
    }),
    still: cut + 1.5,
  };
}
