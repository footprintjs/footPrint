/** What else can be done with a chart, as six small drawings. All words and numbers in them come from `box.ts`. */
import { drawing, safe, Scene, type At, type Picture, type World } from '../motion/iso.ts';
import { helper } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import { sure } from '../shapes/tape.ts';
import { WORLDS } from '../shapes/worlds.ts';
import type { box } from './box.ts';

type Box = Awaited<ReturnType<typeof box>>;
export interface Drawn { readonly picture: Picture; readonly still: number; readonly seen: string }
const SIZE = [400, 250] as const;
const text = (x: number, y: number, words: string, kind = '') => `<text x="${x}" y="${y}"${kind && ` class="${kind}"`}>${safe(words)}</text>`;
const paper = (x: number, y: number, w: number, h: number) => `<rect class="sheet" x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>`;
/** It comes at `at`, and goes at the end. */
const comes = (at: number, end: number, y = 8) => new Track({ o: 0, y }).to(at, 0.3, { o: 1, y: 0 }, 'out').to(end - 0.35, 0.3, { o: 0 });
const group = (track: string, inner: string) => `<g ${track}>${inner}</g>`;

/** A pen goes over the secret in every line that has it. */
export function secret({ open, hidden }: Box['secret']): Drawn {
  const LETTER = 7.22; // one letter of 12px JetBrains Mono
  const [LEFT, TOP, HIGH, END] = [38, 78, 34, 7];
  return {
    still: 4.5,
    seen: `The story of a run on paper. A pen blacks out the card number, and what is left is ${hidden[1]}.`,
    picture: drawing(WORLDS.loop, SIZE, END, (follow) => paper(20, 40, 360, 172) + open.map((line, i) => {
      const y = TOP + i * HIGH;
      if (line === hidden[i]) return text(LEFT, y, line);
      const from = [...line].findIndex((letter, at) => letter !== hidden[i]![at]) - 1;
      const [x, wide, at] = [LEFT + from * LETTER - 4, (line.length - from) * LETTER + 8, 1.3 + i * 0.55];
      const pen = new Track({ sx: 0 }).to(at, 0.42, { sx: 1 }).to(END - 0.4, 0.3, { sx: 0 });
      return text(LEFT, y, line) + `<g transform="translate(${x.toFixed(1)} ${y - 15})"><rect class="ink" width="${wide.toFixed(1)}" height="21" rx="2" ${follow(pen)}/></g>`
        + group(follow(new Track({ o: 0 }).to(at + 0.4, 0.2, { o: 1 }).to(END - 0.6, 0.2, { o: 0 })), text(LEFT + from * LETTER, y, hidden[i]!.slice(from), 'on-ink'));
    }).join('')),
  };
}

/** The slowest way through the chart. It takes as long here as it would take there. */
export function time({ steps, whole }: Box['time']): Drawn {
  const [LEFT, WIDE, TOP, HIGH, BEGIN] = [84, 290, 44, 38, 0.5];
  const x = (ms: number) => LEFT + (ms / whole) * WIDE;
  const end = BEGIN + whole / 1000;
  const END = end + 2.6;
  const head = new Track({ x: LEFT }).to(BEGIN, whole / 1000, { x: LEFT + WIDE }, 'even').to(END - 0.3, 0.28, { x: LEFT });
  return {
    still: end + 0.6,
    seen: `The slowest way through the chart: ${steps.map(({ name, worst }) => `${name} ${worst} ms`).join(', ')}. Together ${whole} ms.`,
    picture: drawing(WORLDS.together, SIZE, END, (follow) => steps.map(({ name, tries, limit, waits, from }, i) => {
      const y = TOP + i * HIGH;
      const pieces = Array.from({ length: tries }, (_, k) => ({ from: from + k * (limit + (tries > 1 ? waits / (tries - 1) : 0)), k }));
      return `<path class="rule" d="M${LEFT} ${y + 11}H${LEFT + WIDE}"/>${text(20, y + 15, name, 'label')}` + pieces.map(({ from: at, k }) => {
        const bar = (kind: string) => `<rect class="${kind}" x="${x(at).toFixed(1)}" y="${y}" width="${Math.max(3, (limit / whole) * WIDE - 1).toFixed(1)}" height="22" rx="3"/>`;
        const fills = new Track({ o: 0 }).to(BEGIN + at / 1000, 0.05, { o: 1 }).to(END - 0.35, 0.3, { o: 0 });
        return bar('dim') + group(follow(fills), bar('bright') + (tries > 1 ? text(x(at + limit / 2), y + 15, `try ${k + 1}`, 'on-bright') : ''));
      }).join('');
    }).join('')
      + `<path class="axis" d="M${LEFT} 206H${LEFT + WIDE}"/>${text(LEFT, 224, '0', 'small')}`
      + group(follow(head), '<path class="head" d="M0 32V206"/>')
      + group(follow(comes(end, END)), text(LEFT + WIDE, 226, `${whole.toLocaleString('en')} ms at most`, 'sum'))),
  };
}

/** The helper reads what the chart says about itself, calls it, and gets an answer. */
export function tool({ name, description, input, asks, answer }: Box['tool']): Drawn {
  const END = 8.4;
  const takes = Object.entries(input.properties).map(([key, { type }]) => `${key}: ${type}`).join(', ');
  const lines = [...description.flatMap((line) => line.split(/ (?=\()/)), `takes ${takes}`];
  const floats = new Track();
  for (let at = 0; at < END - 1; at += 2) floats.to(at, 1, { y: -5 }).to(at + 1, 1, { y: 0 });
  const [asksAt, answersAt] = [3, 4.6];
  const glows = new Track({ o: 0 }).to(asksAt + 0.7, 0.2, { o: 1 }).to(answersAt, 0.5, { o: 0 });
  const bubble = (y: number, words: string, kind: string) => `<rect class="${kind}" x="20" y="${y}" width="${words.length * 6.7 + 20}" height="24" rx="12"/>${text(30, y + 16, words, `${kind}-words`)}`;
  return {
    still: 6,
    seen: `A small helper reads a card with the name ${name}, calls it, and gets the answer ${answer.way}.`,
    picture: drawing(WORLDS.again, SIZE, END, (follow) => `<g transform="translate(330 196) scale(1.7)">${group(follow(floats), helper())}</g>`
      + paper(20, 18, 316, 128) + `<g ${follow(glows)}><rect class="glow" x="20" y="18" width="316" height="128" rx="7"/></g>` + text(36, 42, name, 'title')
      + lines.map((line, i) => group(follow(comes(0.3 + i * 0.32, END)), text(line.startsWith('(') ? 57 : 36, 62 + i * 16.5, line, 'fine'))).join('')
      + group(follow(comes(asksAt, END)), bubble(160, `${name}({ total: ${asks.total}, … })`, 'asks'))
      + group(follow(comes(answersAt, END)), bubble(194, `way: "${answer.way}"`, 'answers'))),
  };
}

/** Every line of the text draws its part. */
export function diagram(lines: Box['drawing']): Drawn {
  const PLACES: Readonly<Record<string, readonly [number, number]>> = { order: [290, 40], charge: [290, 96], ship: [290, 152], air: [240, 212], road: [342, 212] };
  const [BEGIN, EACH] = [0.4, 0.42];
  const END = BEGIN + lines.length * EACH + 3;
  return {
    still: END - 1,
    seen: 'Ten lines of text, and the flowchart that they draw: Order, Charge, Ship, and from there By air or By road.',
    picture: drawing(WORLDS.steps, SIZE, END, (follow) => '<rect class="screen" x="14" y="20" width="170" height="212" rx="8"/>' + lines.map((line, i) => {
      const at = BEGIN + i * EACH;
      const lit = new Track({ o: 0 }).to(at, 0.12, { o: 1 }).to(at + EACH, 0.3, { o: 0 });
      const [, box, name] = /^(\w+)\["(.+)"\]$/.exec(line) ?? [];
      const [, from, to] = /^(\w+) --> (\w+)$/.exec(line) ?? [];
      let part = '';
      if (box) {
        const [x, y] = PLACES[box]!;
        part = `<g transform="translate(${x} ${y})">${group(follow(new Track({ o: 0, s: 0.7 }).to(at, 0.35, { o: 1, s: 1 }, 'back').to(END - 0.35, 0.3, { o: 0 })), `<rect class="node" x="-44" y="-16" width="88" height="32" rx="6"/>${text(0, 4.5, name!, 'node-name')}`)}</g>`;
      } else if (from) {
        const [[ax, ay], [bx, by]] = [PLACES[from]!, PLACES[to!]!];
        const d = ax === bx ? `M${ax} ${ay + 16}V${by - 19}` : `M${ax} ${ay + 16}V${ay + 30}H${bx}V${by - 19}`;
        part = `<path class="edge-line" d="${d}" pathLength="1" ${follow(new Track({ line: 0, o: 0 }).to(at, 0.03, { o: 1 }).to(at + 0.03, 0.3, { line: 1 }).to(END - 0.35, 0.3, { o: 0 }))}/>`;
      } else sure('box', i === 0);
      return group(follow(lit), `<rect class="lit-line" x="14" y="${30 + i * 19.5}" width="170" height="19.5"/>`) + text(27, 44 + i * 19.5, line, 'code') + part;
    }).join('')),
  };
}

/** The program is killed while the third step is at work. Its window falls, and the file stays. */
export function killed({ lines, done, during }: Box['killed']): Drawn {
  const [BEGIN, EACH, DIES, SAYS, END] = [0.7, 1.1, 4.1, 5.1, 9.8];
  sure('box', lines.map(({ kind }) => kind).join() === 'opened,commit,note,commit' && done.length === 2);
  const over = (i: number) => BEGIN + (i + 1) * EACH; // when a step is done
  const written = [0.35, over(0), over(1) - 0.25, over(1)];
  const falls = new Track();
  [-4, 4, -4, 4, 0].forEach((x, i) => falls.to(DIES + i * 0.06, 0.06, { x }, 'even'));
  falls.to(DIES + 0.45, 0.5, { y: 46, r: 5, o: 0 }, 'in').to(END - 0.5, 0.01, { y: 0, r: 0 }).to(END - 0.4, 0.3, { o: 1 });
  const alarm = new Track({ o: 0 }).to(DIES, 0.06, { o: 1 }).to(END - 0.6, 0.01, { o: 0 });
  const says = (at: number) => comes(at, END - 0.6, 6);
  const pill = (kind: string) => `<rect class="${kind}" width="104" height="26" rx="7"/>`;
  return {
    still: 7.5,
    seen: `A program works on its third step. For each finished step there are lines in a file. Then the program is killed, and its window falls. The file still has ${done.join(' and ')}, and no closing line.`,
    picture: drawing(WORLDS.stream, SIZE, END, (follow) => '<rect class="screen" x="20" y="112" width="360" height="122" rx="8"/>' + text(36, 134, 'orders.jsonl', 'file')
      + lines.map(({ kind, of, tells }, i) => group(follow(comes(written[i]!, END, -12)), [[36, kind, 'code'], [104, of, 'code strong'], [186, tells, 'code']].map(([x, words, look]) => text(x as number, 157 + i * 21, words as string, look as string)).join(''))).join('')
      + group(follow(says(SAYS)), text(20, 36, 'The program is gone. Its file still says:', 'after'))
      + done.map((name, i) => group(follow(says(SAYS + 0.4 + i * 0.3)), text(20 + i * 86, 61, `${name} ✓`, 'strong ends-good'))).join('')
      + group(follow(says(SAYS + 1.1)), text(20, 86, 'and no closing line, so the run did not end', 'ends-open'))
      + group(follow(falls), `<rect class="window" x="20" y="16" width="360" height="82" rx="8"/>${text(36, 38, 'node shop.js', 'small')}`
        + [...done, during].map((name, i) => {
          const works = new Track({ o: 0 }).to(BEGIN + i * EACH, 0.12, { o: 1 }).to(i < done.length ? over(i) - 0.1 : END - 0.6, 0.2, { o: 0 });
          return `<g transform="translate(${36 + i * 112} 54)">${pill('dim')}${text(52, 17.5, name, 'on-dim')}${group(follow(works), pill('bright') + text(52, 17.5, name, 'on-bright'))}`
            + `${i < done.length ? group(follow(comes(over(i), END - 0.6, 0)), text(88, 17.5, '✓', 'ends-good')) : ''}</g>`;
        }).join('')
        + group(follow(alarm), `<rect class="alarm" x="20" y="16" width="360" height="82" rx="8"/>${text(364, 38, 'killed', 'dies')}`))),
  };
}

/** From the last step back to the first one, around the step that has no part in it. */
export function back({ steps, why }: Box['back']): Drawn {
  const s = new Scene(WORLDS.ask, SIZE);
  const PLACES: Readonly<Record<string, At>> = { order: [-150, 0], charge: [-50, 0], ship: [50, 0], air: [150, 0] };
  s.way([[[-210, 0], [210, 0]]]);
  const blocks = Object.fromEntries(Object.entries({ order: 'Order', charge: 'Charge', ship: 'Ship', air: 'By air' }).map(([id, name]) => [id, s.block(PLACES[id]!, name, { w: 82, d: 58 })]));
  const [last, fork, first] = steps.map((id) => blocks[id]!) as [typeof blocks[string], typeof blocks[string], typeof blocks[string]];
  const around: At[] = [[50, 74], [-150, 74]];
  s.way([[fork!.at, ...around, first!.at]], 'around');
  const reached = s.walk([{ on: last!, for: 0.9 }, { on: fork!, for: 1 }, ...around, { on: first!, for: 1.4 }], 0.9, { speed: 125, fades: 2.6, kind: 'foot green' });
  s.sign(last!, 'way = "by air"', 0.4, reached[1]!);
  // these two stand at the right corner, where they hide no other step
  s.sign([80, -34, 13], why[0]!, reached[1]!, reached[2]! + 0.3);
  s.sign([-116, -34, 13], why[1]!, reached[4]!, reached[4]! + 1.7);
  return { picture: s.done(0.5), still: reached[1]! + 0.5, seen: 'Green footprints go back from By air to Ship, because of the rule, and from there around Charge to Order, because of the amount.' };
}
