/** An AI reads what the chart says about itself, sends a plane with its question, and gets one back with the answer. */
import { sure } from '../../kinds/tape.ts';
import { Scene, stay, under } from '../../motion/iso.ts';
import { note } from '../../motion/note.ts';
import { helper } from '../../motion/person.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { output, tool } from '../samples/hand-it-to-an-ai-as-a-tool.ts';
import type { Seen } from '../pictures.ts';

export async function draw(): Promise<Seen> {
  const { properties } = tool.inputSchema as { properties: Record<string, { type: string }> };
  // the line of its first step: “1. name — what it does”
  const [name, does] = tool.description.split('\n').find((line) => line.startsWith('1. '))?.slice(3).split(/ [—-] /) ?? [];
  const { price } = output as { price: number };
  sure('hand-it-to-an-ai-as-a-tool', Boolean(name && does) && tool.name === 'price' && Object.keys(properties).join() === 'item' && price === 149);

  const s = new Scene(WORLDS.loop);
  const [home, there] = [under(-140, 10), under(16, 100)];
  s.way([[home, there]]);
  const pad = s.block(home, '', { w: 66, d: 66, h: 6, kind: 'pad' });
  const block = s.block(there, name!, { w: 146, d: 62 });
  const reads = 1.5;
  note(s, [-58, -120], [
    { text: `${tool.name}(${Object.entries(properties).map(([key, { type }]) => `${key}: ${type}`).join(', ')})`, from: 0.3 },
    { text: does!, from: 0.75 },
  ], { wide: 214, title: 'What the chart says about itself' });
  s.thing([home[0], home[1], 52], (follow) => helper().replace('<path', `<ellipse cx="0" cy="-2" rx="25" ry="22" class="thinks" ${follow(Track.spans([[reads, reads + 0.9]]))}/><path`), new Track().to(reads, 0.3, { y: -5 }, 'back').to(reads + 0.6, 0.3, { y: 0 }), 'air', 100);
  s.sign([home[0], home[1], 78], "item: 'lamp'", reads + 0.8, reads + 2.3);
  const goes = reads + 1.5;
  const [, asked, back] = s.walk([stay(pad, 0.4), stay(block, 1), stay(pad, 0.9)], goes, { stands: 1.4 });
  pad.works.length = 0;
  s.sign(block, `price: ${price}`, asked! + 0.35, asked! + 1.4, 'yes');
  s.sign([home[0], home[1], 78], `price: ${price}`, back! + 0.1, back! + 2.2, 'yes');
  return { picture: s.done(0.4), still: asked! + 0.8 };
}
