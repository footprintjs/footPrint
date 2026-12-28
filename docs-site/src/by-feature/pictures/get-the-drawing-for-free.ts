/** The chart draws itself, box by box. Then the plane flies a way that is on the drawing, too. */
import { FlowChartExecutor } from 'footprintjs';
import { sure } from '../../kinds/tape.ts';
import { safe, Scene, stay, under, type Block } from '../../motion/iso.ts';
import { Track } from '../../motion/track.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { chart, drawing } from '../samples/get-the-drawing-for-free.ts';
import type { Seen } from '../pictures.ts';

export async function draw(): Promise<Seen> {
  // the names and the arrows are read from the text of the drawing itself
  const names = Object.fromEntries([...drawing.matchAll(/^\s*(\w+)[[({]+"?([^"\])}]+)"?[\])}]+/gm)].map(([, id, name]) => [id, name!]));
  const arrows = [...drawing.matchAll(/^\s*(\w+)\s*-+>(?:\|[^|]*\|)?\s*(\w+)/gm)].map(([, from, to]) => [names[from!], names[to!]] as const);
  sure('get-the-drawing-for-free', Object.values(names).join() === 'Add up,Pick shipping,By air,By road' && arrows.length === 3 && arrows.every(([from, to]) => from && to));
  const executor = new FlowChartExecutor(chart);
  await executor.run();
  sure('get-the-drawing-for-free', executor.getSnapshot().commitLog.map(({ stageId }) => stageId).join() === 'add,pick,air');

  const s = new Scene(WORLDS.fork);
  const [add, pick, air, road] = [under(-128, -76), under(-20, -14), under(98, -82), under(-128, 48)];
  const [start, end] = [under(-206, -121), under(196, -138)];
  s.way([[start, add, pick, air, end], [pick, road]]);
  const blocks: Record<string, Block> = { 'Add up': s.block(add, 'Add up', { w: 84 }), 'Pick shipping': s.block(pick, 'Pick shipping', { w: 108 }), 'By air': s.block(air, 'By air', { w: 80 }), 'By road': s.block(road, 'By road', { w: 80 }) };

  const BOX: Readonly<Record<string, readonly [x: number, y: number, wide: number]>> = { 'Add up': [85, 34, 56], 'Pick shipping': [85, 72, 92], 'By air': [44, 112, 52], 'By road': [126, 112, 56] };
  const when = Object.keys(BOX).map((_, i) => 0.7 + i * 0.75);
  Object.values(names).forEach((name, i) => blocks[name]!.works.push([when[i]!, when[i]! + 0.55]));
  const flies = when.at(-1)! + 1.3;
  const [, ...comes] = s.walk([start, stay(blocks['Add up']!, 0.45), stay(blocks['Pick shipping']!, 0.45), stay(blocks['By air']!, 0.6), end], flies);
  const [WIDE, HIGH] = [170, 134];
  s.keeps(22, 4, 22 + WIDE, 4 + HIGH);
  s.thing(under(22, 4), (follow) => {
    const lines = arrows.map(([from, to]) => {
      const [[x1, y1], [x2, y2]] = [BOX[from!]!, BOX[to!]!];
      const nth = Object.values(names).indexOf(to!);
      return `<path class="arrow" d="M${x1} ${y1 + 11}L${x2} ${y2 - 13}" pathLength="1" ${follow(new Track({ line: 0 }).to(when[nth]! + 0.15, 0.3, { line: 1 }))}/>`;
    }).join('');
    const boxes = Object.values(names).map((name, i) => {
      const [x, y, wide] = BOX[name]!;
      const took = ['Add up', 'Pick shipping', 'By air'].indexOf(name);
      const lit = took < 0 ? '' : `<rect class="took" x="${-wide / 2}" y="-11" width="${wide}" height="22" rx="4" ${follow(new Track({ o: 0 }).to(comes[took]!, 0.2, { o: 1 }))}/>`;
      return `<g transform="translate(${x} ${y})"><g ${follow(new Track({ o: 0, s: 0.6 }).to(when[i]! + 0.1, 0.35, { o: 1, s: 1 }, 'back'))}><rect x="${-wide / 2}" y="-11" width="${wide}" height="22" rx="4"/>${lit}<text y="4">${safe(name)}</text></g></g>`;
    }).join('');
    return `<g class="plan"><rect class="page" width="${WIDE}" height="${HIGH}" rx="5"/><text class="head" x="11" y="16.5">The drawing</text>${lines}${boxes}</g>`;
  }, undefined, 'air', 300);
  return { picture: s.done(1.2), still: comes[2]! + 0.4 };
}
