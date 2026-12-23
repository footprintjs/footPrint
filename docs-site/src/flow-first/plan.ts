/** Where everything in the home page film stands, and when. Numbers only, so it can be tested without 3D. */
import { clamp, lerp, rng, through, win } from '../film/math.ts';
import { T } from './script.ts';

/** The boxes stand in one row, in the order the first run walked them. The other branch stands behind. */
const GAP = 4.2;
export const boxAt = (i: number) => i * GAP;
export const LAST_X = boxAt(5);
export const BESIDE = { x: boxAt(4), z: -3.1 } as const;
/** The old way lies on the same table, before the flow stands there. What lies there counts from here. */
export const OLD = -7.2;
/** Where the piles of what AI read stand: the first where it grows, both at the end. */
export const PILE = { x: 27.3, z: 2.2 } as const;
export const SIDE_BY_SIDE = { old: { x: 7.6, z: 9 }, first: { x: 13.6, z: 9 } } as const;

/** Code as it lies about in many files, and what a run of it prints. These are examples, not a record. At the turn each sheet goes to a box, most of them to the one that does their work. */
export const FILES: readonly (readonly [box: number, file: string, ...lines: string[]])[] = [
  [0, 'api/orders.ts', "app.post('/orders', async", '  const o = parse(req)', '  await place(o)'],
  [3, 'order/place.ts', 'await check(order)', 'await pay(order)', 'await ship(order)'],
  [6, 'db/client.ts', 'export const db = pool(url)', "db.on('error', retry)"],
  [3, 'ship/pick.ts', 'switch (tier) {', "  case 'premium':", '    return express(o)'],
  [5, 'utils/dates.ts', 'export const addDays =', '  (from, days) => …'],
  [2, 'mail/note.ts', "const note = 'Thank you!'", 'await send(user, note)'],
  [0, 'order/total.ts', 'let total = 0', 'for (const item of cart)', '  total += item.price'],
  [1, 'order/tier.ts', 'if (order.total > 100)', "  return 'premium'", "return 'standard'"],
  [1, 'config.ts', 'export const limits = {', '  premium: 100, …'],
  [6, 'ship/express.ts', "order.ship = 'express'", 'queue.push(order)'],
  [5, 'ship/day.ts', 'const days = rules.find(…)', 'return addDays(now, days)'],
  [2, 'events/bus.ts', "bus.on('order', async", '  await log.write(event)'],
  [2, 'jobs/nightly.ts', 'for (const o of late)', '  await remind(o.user)'],
  [4, 'ship/standard.ts', "order.ship = 'standard'", 'queue.push(order)'],
  [4, 'api/stock.ts', 'const left = await db', "  .get('stock', id)"],
];
export const LOGS: readonly string[] = ['INFO  order saved', 'tier: "standard"', 'POST /orders  201', 'WARN  slow reply', 'total: 100', 'cart: [60, 40]', 'DEBUG  cache hit', 'ship: "standard"', 'INFO  mail sent', 'GET /stock  200'];

/** Where each sheet of code lies, and where each line of the log falls, and when. */
export const SHEETS = (() => {
  const random = rng(23);
  return FILES.map((_, i) => ({ x: 7.4 + (i % 5) * 4 + (random() - 0.5) * 1.1, z: -5.6 + Math.floor(i / 5) * 3.5 + (random() - 0.5) * 0.9, turn: (random() - 0.5) * 0.5 }));
})();
export const STRIPS = (() => {
  const random = rng(8);
  return LOGS.map((_, i) => ({ x: 7.4 + (i % 5) * 3.5 + (random() - 0.5) * 1.2 + (i > 4 ? 0.8 : 0), z: i < 5 ? -3.7 + random() * 0.9 : 0.6 + random() * 2.4, turn: (random() - 0.5) * 0.7, side: random() < 0.5 ? -1 : 1, at: T.dig + 0.1 + random() * 1.1 }));
})();
/** When each sheet is written, and how long it flies. */
export const FLIES = 0.6;
export const writtenAt = (sheet: number) => T.write + sheet * 0.16;
/** The turn: they are sorted into the boxes of the flow, from the first box to the last. */
export const boxOf = (sheet: number) => FILES[sheet]![0];
export const TIDIES = 0.85;
export const tidyAt = (sheet: number) => T.tidy + (risesAt(boxOf(sheet)) - T.draw) * 0.6 + (sheet % 3) * 0.07;

type Kind = 'file' | 'log';
export interface Look { readonly kind: Kind; readonly n: number; readonly at: number; readonly long: number; readonly x: number; readonly z: number }
const look = (kind: Kind, n: number, at: number, long: number): Look => {
  const { x, z } = (kind === 'file' ? SHEETS : STRIPS)[n]!;
  return { kind, n, at, long, x, z };
};
/** What it reads the old way: seven files, five of them again in the next session, and later log lines and files in turn. */
export const READS = [6, 7, 5, 3, 9, 13, 10] as const;
const DIGS: readonly (readonly [Kind, number])[] = [['log', 1], ['file', 5], ['log', 4], ['file', 6], ['log', 7], ['file', 13], ['log', 8], ['file', 10]];
export const LOOKS: readonly Look[] = [
  ...READS.map((n, i) => look('file', n, T.read + 0.5 + i * 0.52, 0.52)),
  ...READS.slice(0, 5).map((n, i) => look('file', n, T.forget + 0.8 + i * 0.36, 0.36)),
  ...DIGS.map(([kind, n], i) => look(kind, n, T.dig + 1.5 + i * 0.52, 0.52)),
];
/** What it looks at just now, and how bright its light is. */
export function reading(t: number): (Look & { readonly lit: number }) | undefined {
  const one = LOOKS.find(({ at, long }) => t >= at && t < at + long);
  return one && { ...one, lit: win(one.at, one.at + 0.12, t) * (1 - win(one.at + one.long - 0.14, one.at + one.long, t)) };
}
/** Each thing it has read lands on the pile, and the pile never gets smaller. */
export const landsAt = ({ at, long }: Look) => at + long * 0.55;
/** What it reads with the flow first: the flow, the flow again in the next session, the path, and one step. */
export const SCANS = [T.fill + 0.45, T.reset + 0.5] as const;
export const FIRST_READ = ['the flow', 'the flow', 'the path', 'Set tier'] as const;

/** The joins it tries between a line of the log and a file. None of them holds. */
export const DRAWN = 0.4;
export const GUESSES = [13, 15, 17].map((n) => ({ from: LOOKS[n - 1]!, to: LOOKS[n]!, at: LOOKS[n]!.at - 0.1 }));

/** The flow it builds in its head from what it read. Invented too: a name with `?` is one it is not sure of. */
export const NODES: readonly (readonly [text: string, x: number, y: number, fork?: true])[] = [['total', -4, 0], ['tier', -2.45, 0], ['note?', -0.9, 0], ['pick', 0.68, 0, true], ['express', 2.35, 0.62], ['standard?', 2.35, -0.62], ['day?', 4, 0]];

/** The line of each step that counts, as it stands in order.ts. A test compares them with that file. */
export const CODE: Readonly<Record<string, string>> = {
  add: 'scope.total = …', tier: 'scope.tier = …', note: 'scope.note = …', pick: 'decide(scope, …)', express: "scope.ship = 'express'", standard: "scope.ship = 'standard'", day: 'scope.arrives = …',
};
/** The one thing that changes, as it stands in order.ts and in fixed.ts. */
export const CHANGE = { before: 'scope.total > 100', after: 'scope.total >= 100' } as const;

/** Seven boxes to fill: the six of the row, and the other branch, in the order it fills them. A new session begins after the fourth. */
export const FILLS = [0, 1, 2, 3, 6, 4, 5] as const;
export const placeOf = (box: number) => (box === 6 ? BESIDE : { x: boxAt(box), z: 0 });
export const risesAt = (box: number) => T.draw + (box === 6 ? 4.2 : box) * 0.2;
export const filledAt = (box: number) => {
  const n = FILLS.findIndex((one) => one === box);
  return n < 4 ? T.drop + n * 0.6 : T.more + (n - 4) * 0.6;
};

/** The two ways through the chart, as steps of one length: first past Standard, then past Express. */
export interface Step { readonly x: number; readonly z: number; readonly turn: number }
const STRIDE = 1.05;
function trail(points: readonly (readonly [number, number])[]): readonly Step[] {
  const steps: Step[] = [];
  let over = 0; // how far into this piece the next step falls
  points.slice(1).forEach(([x1, z1], i) => {
    const [x0, z0] = points[i]!;
    const long = Math.hypot(x1 - x0, z1 - z0);
    for (; over <= long + 1e-9; over += STRIDE) steps.push({ x: lerp(x0, x1, over / long), z: lerp(z0, z1, over / long), turn: Math.atan2(z0 - z1, x1 - x0) });
    over -= long;
  });
  return steps;
}
const [IN, FORK, BACK_IN] = [-5 * STRIDE, boxAt(3) + 1.4, LAST_X - 1.6];
export const TRAILS = {
  before: trail([[IN, 0], [LAST_X, 0]]),
  after: trail([[IN, 0], [FORK, 0], [BESIDE.x - 1, BESIDE.z], [BESIDE.x + 1, BESIDE.z], [BACK_IN, 0], [LAST_X + 0.6, 0]]),
} as const;
export type Which = keyof typeof TRAILS;
const WALKS: Readonly<Record<Which, readonly [from: number, until: number]>> = { before: [T.walk, T.stood], after: [T.rerun, T.redone] };
/** How many steps a run has taken. It walks on without a stop. */
export const walked = (which: Which, t: number) => win(...WALKS[which], t) * (TRAILS[which].length - 1);
/** The moment a run stands on a box. */
export function reaches(which: Which, box: number): number {
  const { x, z } = placeOf(box);
  const far = TRAILS[which].map((step) => Math.hypot(step.x - x, step.z - z));
  return lerp(...WALKS[which], far.indexOf(Math.min(...far)) / (far.length - 1));
}
/** The moment the light of the walk back is at `x`. */
export const backAt = (x: number) => lerp(T.trace, T.found, clamp((LAST_X - x) / LAST_X));

/** Where the helper floats: when, x, y, z. On a laptop the words end at about x = 10, so to the left of that it stays low, under them. */
type Stop = readonly [number, number, number, number];
const over = ({ x, z, at, long }: Look): readonly Stop[] => [[at + 0.02, OLD + x, 2.5, z - 1.5], [at + long - 0.2, OLD + x, 2.5, z - 1.5]];
export const PATH: readonly Stop[] = [
  [0, 15.4, 3.4, -5.6], [T.nod - 0.6, 15.4, 3.4, -5.6], [T.nod + 0.1, 13.2, 4.6, -6.4], [T.done - 0.4, 13.2, 4.6, -6.4], [T.done + 0.2, 15.4, 3.4, -5.6], [T.read - 0.1, 15.4, 3.4, -5.6],
  ...LOOKS.slice(0, 7).flatMap(over),
  [T.forget + 0.15, 8.2, 2.6, -3.3], [T.forget + 0.6, 8.2, 2.6, -3.3],
  ...LOOKS.slice(7, 12).flatMap(over),
  [T.asks + 0.5, 15.6, 3.6, -4.6], [T.dig + 1.2, 15.6, 3.6, -4.6],
  ...LOOKS.slice(12).flatMap(over),
  [T.turn + 0.3, 9.4, 4.8, -7], [T.draw + 1.6, 9.4, 4.8, -7], [T.first + 0.4, 12.4, 4.4, -5.8], [T.fill - 0.4, 12.4, 4.4, -5.8],
  [T.fill + 0.05, 9, 3.6, -2.4], [SCANS[0], 0, 3.4, -2], [SCANS[0] + 0.45, 12, 3.4, -2],
  ...FILLS.flatMap((box, n) => {
    const { x, z } = placeOf(box);
    const stay = n === 3 ? 0.12 + (SCANS[1] - filledAt(box)) : 0.12;
    return [[filledAt(box) - 0.2, x, 3.5, z - 1.7], [filledAt(box) + stay, x, 3.5, z - 1.7]] as const;
  }),
  [T.built + 0.7, 19.6, 3.5, -5.6], [T.ask + 1.8, 19.6, 3.5, -5.6],
  [T.call + 0.7, 17.2, 4, -2.9], [T.words, 17.2, 4, -2.9],
  [T.open + 0.3, 8.3, 3, -1.7], [T.shut, 8.3, 3, -1.7], [T.redone - 0.4, 19.6, 3.5, -5.6], [T.piles - 0.3, 19.6, 3.5, -5.6],
  [T.piles + 0.5, 13.6, 4.4, 8.4], [T.rise, 13.6, 4.4, 8.4], [T.rise + 2.4, 14, 14.4, 8], [T.end, 14.4, 15, 8],
];
export const floats = (t: number) => ({ x: through(PATH, t, 1), y: through(PATH, t, 2), z: through(PATH, t, 3) });
