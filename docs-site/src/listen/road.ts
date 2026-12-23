/** The run that the recorders listen to: a road with a fork, in a wide and in a narrow picture with the same moments. */
import { Scene, under, type At, type Block, type Picture, type World } from '../motion/iso.ts';
import type { Moment } from './plugged.ts';

const VIOLET: World = { near: '#5a33b0', far: '#160a3c', top: '#7d54dd', left: '#3a1f80', right: '#5733ad', edge: '#c9b2ff' };
/** Seconds from one event to the next, and for the way from one block to the next. */
const [BEAT, WALK] = [0.56, 0.95];

/** The moment of each event in the picture. The walk to a step comes before its first event. */
export function moments(events: readonly Moment[]): { readonly at: readonly number[]; readonly stays: ReadonlyMap<string, readonly [number, number]>; readonly end: number } {
  const at: number[] = [];
  const stays = new Map<string, [number, number]>();
  let t = 0.5;
  events.forEach(({ step }, i) => {
    if (step && step !== events[i - 1]?.step) {
      t += WALK - BEAT / 2;
      stays.set(step, [t - 0.1, t]);
    }
    at.push(t);
    t += BEAT;
    if (step) stays.get(step)![1] = t - 0.1;
  });
  return { at, stays, end: Math.ceil((t + 2.4) * 10) / 10 };
}

/** A way that goes along the lines of the floor only, in `turns` steps. */
const zigzag = ([ax, ay]: At, [bx, by]: At, turns: number): At[] => Array.from({ length: turns }, (_, i) => {
  const [x, y] = [ax + ((bx - ax) * (i + 1)) / turns, ay + ((by - ay) * i) / turns];
  return [[x, y], [x, ay + ((by - ay) * (i + 1)) / turns]] as At[];
}).flat();

interface Plan { readonly size: readonly [number, number]; readonly tier: At; readonly pick: At; readonly express: At; readonly standard: At; readonly ways: { readonly start: readonly At[]; readonly between: readonly At[]; readonly fork: readonly At[]; readonly out: readonly At[]; readonly other: readonly At[] }; readonly blocks: { w: number; d: number } }

function wide(): Plan {
  const [tier, pick, express, standard] = [under(-410, 6), under(-60, 6), under(300, -44), under(300, 62)];
  return {
    size: [1200, 300], tier, pick, express, standard, blocks: { w: 112, d: 68 },
    ways: {
      start: [under(-750, 6), ...zigzag(under(-750, 6), tier, 2)],
      between: [tier, ...zigzag(tier, pick, 2)],
      fork: [pick, [pick[0], express[1]], express],
      out: [express, [express[0] + 330, express[1]]],
      other: [pick, [standard[0], pick[1]], standard, [standard[0], standard[1] - 400]],
    },
  };
}
function narrow(): Plan {
  const [tier, pick, express, standard]: At[] = [[-130, 0], [-8, 0], [144, -62], [144, 62]];
  return {
    size: [400, 262], tier: tier!, pick: pick!, express: express!, standard: standard!, blocks: { w: 102, d: 58 },
    ways: {
      start: [[-206, 0], tier!],
      between: [tier!, pick!],
      fork: [pick!, [60, 0], [60, -62], express!],
      out: [express!, [222, -62]],
      other: [pick!, [60, 0], [60, 62], [222, 62]],
    },
  };
}

const long = (way: readonly At[]) => way.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - way[i]![0], y - way[i]![1]), 0);

function draw(plan: Plan, events: readonly Moment[]): Picture {
  const { at, stays, end } = moments(events);
  const { ways } = plan;
  const s = new Scene(VIOLET, plan.size);
  s.way([[...ways.start, ...ways.between.slice(1), ...ways.fork.slice(1), ...ways.out.slice(1)], ways.other]);
  const steps = [...stays.keys()];
  const names = steps.map((step) => events.find((one) => one.step === step)!.name);
  const blocks: Block[] = [plan.tier, plan.pick, plan.express].map((place, i) => s.block(place, names[i]!, plan.blocks));
  s.block(plan.standard, 'Standard', plan.blocks);
  [ways.start, ways.between, ways.fork].forEach((way, i) => {
    const [from, to] = stays.get(steps[i]!)!;
    s.walk(way, from + 0.1 - WALK, { speed: long(way) / WALK, fades: 1.1 });
    blocks[i]!.works.push([from, to]);
  });
  s.walk(ways.out, stays.get(steps[2]!)![1], { speed: long(ways.out) / WALK, fades: 1.1 });
  events.forEach(({ hook, step, what }, i) => {
    const block = blocks[steps.indexOf(step)]!;
    if (hook === 'onWrite') s.sign(block, what, at[i]!, at[i]! + 1.6);
    if (hook === 'onRead') s.sign(block, `reads ${what}`, at[i]!, at[i]! + 1.05);
    if (hook === 'onDecision') s.sign(block, what, at[i]!, at[i]! + 1.1, 'yes');
  });
  return s.done(0, end);
}

export const roads = (events: readonly Moment[]): { readonly wide: Picture; readonly narrow: Picture } => ({ wide: draw(wide(), events), narrow: draw(narrow(), events) });
