/** The flow of `first.ts`: each block drops in when its lines are read, then a run walks over them. */
import { Scene, type At, type Picture, type World } from '../motion/iso.ts';
import { sure } from '../kinds/tape.ts';
import { first } from './first.ts';

const TEAL: World = { near: '#0a5c60', far: '#03222b', top: '#10807f', left: '#073a41', right: '#0a585d', edge: '#8ef0e4' };

export interface First {
  readonly picture: Picture;
  /** The lines the program prints, and when. */
  readonly printed: readonly (readonly [at: number, text: string])[];
  /** When which part of the code is at work: a text that starts it, and one that ends it. */
  readonly works: readonly { readonly from: string; readonly to: string; readonly spans: readonly (readonly [number, number])[] }[];
  /** When it is drawn, when it runs, and when it is read. */
  readonly parts: readonly (readonly [number, number])[];
}

export async function firstPicture(): Promise<First> {
  const lines: string[] = [];
  await first((line) => void lines.push(line));
  // what the signs over the blocks say comes from the printed lines too
  const [tier, ship] = ['tier', 'ship'].map((key) => lines.map((line) => line.match(`Write (${key}) = "(.+)"`)).find(Boolean)?.slice(1));
  sure('first', lines.length === 7 && lines.some((line) => line.includes(`"${tier?.[1]}" ✓, and chose Express`)) && lines.at(-1)!.includes(`ship = "${ship?.[1]}"`));

  const s = new Scene(TEAL, null, { letters: 1.18 });
  s.way([[[-250, 0], [70, 0], [70, -53], [300, -53]], [[70, 0], [70, 53], [300, 53]]]);
  const places: readonly (readonly [string, At])[] = [['Set tier', [-138, 0]], ['Pick shipping', [0, 0]], ['Express', [150, -53]], ['Standard', [150, 53]]];
  const drawn = places.map((_, i) => [0.4 + i * 0.75, 1.1 + i * 0.75] as const);
  const blocks = places.map(([name, at], i) => {
    const block = s.block(at, name, { w: 112, d: 68, h: 15, back: 16 });
    block.drops(drawn[i]![0], 0.5, 70);
    return block;
  });
  const runs = drawn.at(-1)![1] + 0.35;
  const [set, pick, express] = blocks as [typeof blocks[0], typeof blocks[0], typeof blocks[0]];
  const at = s.walk([[-250, 0], { on: set!, for: 0.8 }, { on: pick!, for: 0.95 }, [70, 0], [70, -53], { on: express!, for: 0.8 }, [300, -53]], runs + 0.5, { speed: 190 });
  s.sign(set!, tier!.join(' = '), at[1]! + 0.1, at[1]! + 1.3);
  s.sign(pick!, `${tier![1]} ✓`, at[2]! + 0.15, at[2]! + 1.3, 'yes');
  s.sign(express!, ship!.join(' = '), at[5]! + 0.1, at[5]! + 1.4);
  const reads = at[6]! + 0.2;
  const printed = lines.map((text, i) => [reads + 0.35 + i * 0.3, text] as const);
  const end = Math.ceil((printed.at(-1)![0] + 3) * 10) / 10;
  const step = (nth: number, stay: number, walk: number) => [drawn[nth]!, [at[walk]! - 0.1, at[walk]! + stay] as const];
  return {
    picture: s.done(0, end),
    printed,
    parts: [[drawn[0]![0], runs - 0.1], [runs, reads - 0.1], [reads, end - 0.6]],
    works: [
      { from: "'Set tier'", to: "'tier')", spans: step(0, 0.8, 1) },
      { from: "'Pick shipping'", to: "'pick')", spans: step(1, 0.95, 2) },
      { from: "'Express'", to: "'Express'", spans: step(2, 0.8, 5) },
      { from: "'Standard'", to: "'Standard'", spans: [drawn[3]!] },
      { from: 'narrative()', to: '.run(', spans: [[runs, runs + 0.6]] },
      { from: 'for (', to: 'for (', spans: [[reads, printed.at(-1)![0] + 0.3]] },
    ],
  };
}
