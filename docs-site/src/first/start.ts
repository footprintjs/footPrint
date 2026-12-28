/** The end of the page: the AI brings the step that is missing, and the run walks through. Wide and narrow, with the same moments. */
import { Scene, seen, under, type At, type Picture, type World } from '../motion/iso.ts';
import { helper, OWNER, person } from '../motion/person.ts';
import { Track } from '../motion/track.ts';

const DAWN: World = { near: '#e8784a', far: '#3a1008', top: '#a8431c', left: '#5a1c0a', right: '#823010', edge: '#ffd0a8' };
const NAMES = ['Check', 'Charge', 'Pack', 'Send'] as const;
/** The step that is missing at first. */
const GAP = 2;
const [BRINGS, LAYS, WALKS, END] = [0.5, 1.9, 2.9, 9.8] as const;

interface Plan { readonly size: readonly [number, number]; readonly start: At; readonly places: readonly At[]; readonly end: At; readonly owner: At; readonly zigzags: boolean }
const wide: Plan = {
  size: [1200, 340], start: under(-760, 0), end: under(780, 0), owner: under(40, 74), zigzags: true,
  places: [under(-390, 0), under(-130, 0), under(130, 0), under(390, 0)],
};
const narrow: Plan = { size: [400, 300], start: [-250, 0], end: [250, 0], owner: [-34, 82], zigzags: false, places: [[-150, 0], [-50, 0], [50, 0], [150, 0]] };

function draw({ size, start, places, end, owner, zigzags }: Plan): Picture {
  const s = new Scene(DAWN, size);
  const points = [start, ...places, end];
  // along the lines of the floor: first down to the right, then up to the right
  const way = points.flatMap((to, i): At[] => (i && zigzags ? [[to[0], points[i - 1]![1]], to] : [to]));
  s.way([way]);
  const blocks = places.map((at, i) => {
    if (i === GAP) s.thing([at[0], at[1]], `<path class="gap" d="${outline(48, 29)}"/>`, new Track({ o: 1 }).to(LAYS + 0.3, 0.2, { o: 0 }).to(END - 0.3, 0.3, { o: 1 }), 'floor');
    return s.block(at, NAMES[i]!, zigzags ? { w: 108, d: 66, h: 15 } : { w: 84, d: 58, back: 15 });
  });
  const lift = 104;
  const packs = blocks[GAP]!;
  packs.moves = new Track({ o: 0, y: -lift - 60 }).to(BRINGS, 0.9, { o: 1, y: -lift }).to(LAYS, 0.55, { y: 0 }).to(END - 0.35, 0.35, { o: 0 });
  packs.shadow = new Track({ o: 0, s: 0.7 }).to(BRINGS, 0.9, { o: 0.4 }).to(LAYS, 0.55, { o: 1, s: 1 }).to(END - 0.35, 0.35, { o: 0 });
  s.room([places[GAP]![0], places[GAP]![1], lift + 44], {});
  const [hx, hy] = seen(places[GAP]!);
  const flies = new Track({ o: 0, x: hx, y: hy - lift - 100 }).to(BRINGS, 0.9, { o: 1, y: hy - lift - 40 }).to(LAYS, 0.55, { y: hy - 74 }).to(LAYS + 0.75, 0.8, { x: hx + 62, y: hy - 92 })
    .to(5, 1.2, { y: hy - 100 }).to(6.2, 1.2, { y: hy - 92 }).to(END - 0.35, 0.35, { o: 0 });
  s.add('air', [0, 0], (follow) => `<g ${follow(flies)}>${helper()}</g>`, 500);
  const cheers = new Track().to(LAYS + 0.6, 0.3, { r: -150 }, 'back').to(LAYS + 1.5, 0.4, { r: 0 }).to(7.4, 0.3, { r: -150 }, 'back').to(8.2, 0.4, { r: 0 });
  s.thing(owner, (follow) => person({ ...OWNER, arm: follow(cheers) }));

  const long = way.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - way[i]![0], y - way[i]![1]), 0);
  const speed = long / 4.6;
  s.walk(way, WALKS, { speed, fades: 1.2 });
  // each block is lit while the walk is on it
  let gone = 0;
  way.forEach(([x, y], i) => {
    if (i) gone += Math.hypot(x - way[i - 1]![0], y - way[i - 1]![1]);
    const on = blocks.find((block) => block.at[0] === x && block.at[1] === y);
    if (on) on.works.push([WALKS + gone / speed - 0.2, WALKS + gone / speed + 0.35]);
  });
  return s.done(0, END);
}

/** The edge of a block that is not there yet. */
const outline = (x: number, y: number) => [[-x, -y], [x, -y], [x, y], [-x, y]].map((at, i) => `${i ? 'L' : 'M'}${seen(at as unknown as At).map((n) => n.toFixed(1)).join(' ')}`).join('') + 'Z';

export const starts = (): { readonly wide: Picture; readonly narrow: Picture } => ({ wide: draw(wide), narrow: draw(narrow) });
