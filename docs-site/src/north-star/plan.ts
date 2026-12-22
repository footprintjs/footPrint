/** Where everything in the home page film stands, and when. Numbers only, so it can be tested without 3D. */
import { clamp, lerp, rng, through, win } from '../film/math.ts';
import { T } from './script.ts';

/** The boxes stand in one row, in the order the run walked them. The branch it did not take stands behind. */
export const GAP = 4.2;
export const boxAt = (i: number) => i * GAP;
export const LAST_X = boxAt(5);
export const BESIDE = { x: boxAt(4), z: -3.1 } as const;

/** Code as it lies about in many files, and what a run of it prints. These are examples, not a record. */
export const FILES: readonly (readonly [file: string, ...lines: string[]])[] = [
  ['api/orders.ts', "app.post('/orders', async", '  const o = parse(req)', '  await place(o)'],
  ['order/total.ts', 'let total = 0', 'for (const item of cart)', '  total += item.price'],
  ['db/client.ts', 'export const db = pool(url)', "db.on('error', retry)"],
  ['ship/pick.ts', 'switch (tier) {', "  case 'premium':", '    return express(o)'],
  ['utils/dates.ts', 'export const addDays =', '  (from, days) => …'],
  ['mail/note.ts', "const note = 'Thank you!'", 'await send(user, note)'],
  ['order/place.ts', 'await check(order)', 'await pay(order)', 'await ship(order)'],
  ['order/tier.ts', 'if (order.total > 100)', "  return 'premium'", "return 'standard'"],
  ['config.ts', 'export const limits = {', '  premium: 100, …'],
  ['ship/express.ts', "order.ship = 'express'", 'queue.push(order)'],
  ['ship/day.ts', 'const days = rules.find(…)', 'return addDays(now, days)'],
  ['events/bus.ts', "bus.on('order', async", '  await log.write(event)'],
  ['jobs/nightly.ts', 'for (const o of late)', '  await remind(o.user)'],
  ['ship/standard.ts', "order.ship = 'standard'", 'queue.push(order)'],
  ['api/stock.ts', 'const left = await db', "  .get('stock', id)"],
];
export const LOGS: readonly string[] = ['INFO  order saved', 'tier: "standard"', 'POST /orders  201', 'WARN  slow reply', 'total: 62', 'cart: [50, 12]', 'DEBUG  cache hit', 'ship: "standard"', 'INFO  mail sent', 'GET /stock  200'];

/** Where each sheet of code ends up lying, and when it leaves the hand. They come faster and faster. */
export const SHEETS = (() => {
  const random = rng(23);
  return FILES.map((_, i) => ({
    x: 7.4 + (i % 5) * 4 + (random() - 0.5) * 1.1, z: -5.6 + Math.floor(i / 5) * 3.5 + (random() - 0.5) * 0.9, turn: (random() - 0.5) * 0.5, side: random() < 0.5 ? -1 : 1,
    at: 0.5 + 5 * (1 - (1 - i / FILES.length) ** 1.7),
  }));
})();
export const STRIPS = (() => {
  const random = rng(8);
  return LOGS.map((_, i) => ({ x: 7.4 + (i % 5) * 3.5 + (random() - 0.5) * 1.2 + (i > 4 ? 0.8 : 0), z: i < 5 ? -3.7 + random() * 0.9 : 0.6 + random() * 2.4, turn: (random() - 0.5) * 0.7, side: random() < 0.5 ? -1 : 1, at: T.run + 0.1 + random() * 1.4 }));
})();

/** The sheets it reads, by number, and the box each one adds to the flow it keeps in its head. */
export const READS = [1, 7, 5, 3, 9, 13, 10] as const;
export const READ_FOR = 0.88;
export const readAt = (n: number) => T.read + 0.5 + n * READ_FOR;
/** After it forgot, it begins again with the first sheet. */
export const againAt = (n: number) => T.forget + 1.35 + n * READ_FOR;
const READING = [...READS.map((sheet, n) => ({ sheet, at: readAt(n) })), ...[0, 1].map((n) => ({ sheet: READS[n]!, at: againAt(n) }))];
/** The sheet it stands over at this moment, and how bright its light is. */
export function reading(t: number): { readonly sheet: number; readonly lit: number } | undefined {
  const one = READING.find(({ at }) => t >= at && t < at + READ_FOR);
  return one && { sheet: one.sheet, lit: win(one.at, one.at + 0.15, t) * (1 - win(one.at + READ_FOR - 0.2, one.at + READ_FOR, t)) };
}

/** The joins it tries, from a line the run printed to a sheet of code. Each is drawn in `DRAWN` seconds, and none of them holds. */
export const DRAWN = 0.5;
export const GUESSES = ([[1, 7], [4, 13], [7, 10], [0, 11], [5, 3]] as const).map(([strip, sheet], i) => ({ from: STRIPS[strip]!, to: SHEETS[sheet]!, at: T.guess + i * 0.76 }));

/** The line of each step that counts, as it stands in order.ts. A test compares them with that file. */
export const CODE: Readonly<Record<string, string>> = {
  add: 'scope.total = …', tier: 'scope.tier = …', note: 'scope.note = …', pick: 'decide(scope, …)', express: "scope.ship = 'express'", standard: "scope.ship = 'standard'", day: 'scope.arrives = …',
};

/** The flow it builds in its head from what it read. Invented too: a name with `?` is one it is not sure of. */
export const NODES: readonly (readonly [text: string, x: number, y: number, fork?: true])[] = [['total', -4, 0], ['tier', -2.45, 0], ['note?', -0.9, 0], ['pick', 0.68, 0, true], ['express', 2.35, 0.62], ['standard?', 2.35, -0.62], ['day?', 4, 0]];

/** Seven boxes to fill: the six of the row, and the branch beside them, in the order it fills them. */
export const FILLS = [0, 1, 2, 3, 6, 4, 5] as const;
export const placeOf = (box: number) => (box === 6 ? BESIDE : { x: boxAt(box), z: 0 });
export const risesAt = (box: number) => T.flow + 0.1 + (box === 6 ? 4.4 : box) * 0.36;
export const filledAt = (box: number) => T.drop + FILLS.findIndex((one) => one === box) * 0.72;

/** How far along the row the walk back has come. */
export const backAt = (x: number) => lerp(T.back + 0.5, T.found, clamp((LAST_X - x) / LAST_X));

/** Where the helper floats: when, x, y, z. */
const PATH: readonly (readonly [number, number, number, number])[] = [
  [0, 19, 3.1, 1.2], [5.7, 19, 3.6, 0.6],
  ...READS.flatMap((sheet, n) => over(SHEETS[sheet]!, readAt(n), READ_FOR)),
  [T.forget + 0.2, 15.2, 4.2, -6.4], [T.forget + 0.9, 15.2, 4.2, -6.4],
  ...[0, 1].flatMap((n) => over(SHEETS[READS[n]!]!, againAt(n), READ_FOR)),
  [T.run + 0.4, 13.6, 4, -5.2], [T.guess - 0.25, 13.6, 4, -5.2],
  ...GUESSES.flatMap(({ from, to, at }) => [[at, from.x, 1.9, from.z - 0.5], [at + DRAWN, to.x, 1.9, to.z - 0.5]] as const),
  [T.wind, 15.4, 3.4, -5.4], [T.flow + 0.6, 15.4, 4.2, -5.4], [T.flow + 1.4, 12, 3.6, -2.4], [T.drop - 0.4, -0.4, 3.5, -1.7],
  ...FILLS.flatMap((box) => {
    const { x, z } = placeOf(box);
    return [[filledAt(box) - 0.2, x, 3.5, z - 1.7], [filledAt(box) + 0.12, x, 3.5, z - 1.7]] as const;
  }),
  [T.built + 0.6, LAST_X + 3.7, 2.7, -1], [T.back + 0.3, LAST_X + 3.7, 2.7, -1], [T.found, 4.3, 3, -1.5], [T.rise, 4.3, 3, -1.5], [T.rise + 2.4, 14, 14.4, 8], [T.end, 14.4, 15, 8],
];
function over({ x, z }: { readonly x: number; readonly z: number }, at: number, stays: number): readonly (readonly [number, number, number, number])[] {
  return [[at + 0.02, x, 2.5, z - 1.5], [at + stays - 0.3, x, 2.5, z - 1.5]];
}
export const floats = (t: number) => {
  const x = through(PATH, t, 1);
  // on the walk back it passes behind the answer, and hops over the step that had no part in it
  const near = (box: number, wide: number) => (t > T.back && t < T.found ? Math.max(0, 1 - ((x - boxAt(box)) / wide) ** 2) : 0);
  return { x, y: through(PATH, t, 2) + near(2, 3) * 1.1, z: through(PATH, t, 3) - near(5, 3.6) * 1.8 };
};
export const pathTimes = PATH.map(([at]) => at);
