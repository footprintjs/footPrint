/**
 * The logo of each feature: a flowchart so small that one glance says what the feature does. Each is drawn on 48 by 48, with
 * the signs of a flowchart in the colours most people know: green begins or ends, orange is a step, blue is a decision.
 * All of them are one file, `/flow-signs.svg` (../pages/flow-signs.svg.ts), and `logo()` shows one of them.
 */
import type { Feature } from '../by-feature/list.ts';

const box = (x: number, y: number, w: number, h: number, more = '') => `<rect class="step${more}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5"/>`;
/** A step that did not run. */
const off = (x: number, y: number, w: number, h: number) => box(x, y, w, h, ' off');
const oval = (x: number, y: number, w: number, h: number) => `<rect class="end" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}"/>`;
const choice = (x: number, y: number, r: number) => `<path class="if" d="M${x} ${y - r}L${x + r * 1.25} ${y} ${x} ${y + r} ${x - r * 1.25} ${y}Z"/>`;
const way = (d: string, more = '') => `<path class="way${more}" d="${d}"/>`;
/** The head of an arrow. `turn` is where it points: 0 is right, 90 is down. */
const head = (x: number, y: number, turn: number) => `<path class="head" transform="translate(${x} ${y}) rotate(${turn})" d="M0 0-6.5-4.5V4.5Z"/>`;
const sheet = '<path class="sheet" d="M6 5H42V37C33 33 29 45 18 43 11 42 9 39 6 40Z"/>';
const pen = (d: string) => `<path class="pen" d="${d}"/>`;

const DRAWN = {
  // the kinds of flow
  steps: way('M14 14V24H23M31 24V34H36') + box(3, 5, 20, 11) + box(14, 19, 20, 11) + box(25, 33, 20, 11),
  fork: way('M24 14V25M24 15H12V30') + way('M24 15H37V30', ' faint') + choice(24, 14, 10.5) + box(3, 31, 18, 12) + off(28, 31, 18, 12),
  several: way('M24 14V31M24 14H8.5V31') + way('M24 14H39.5V31', ' faint') + choice(24, 13, 10) + box(1.5, 31, 13, 12) + box(17.5, 31, 13, 12) + off(33.5, 31, 13, 12),
  together: way('M24 7V41M24 11H8.5V37H39.5V11H24') + oval(16, 2.5, 16, 9) + box(1.5, 18, 13, 12) + box(17.5, 18, 13, 12) + box(33.5, 18, 13, 12) + oval(16, 36.5, 16, 9),
  each: [9, 24, 39].map((y) => way(`M8 ${y}H20`) + `<circle class="end" cx="8" cy="${y}" r="4.5"/>` + box(20, y - 5.5, 25, 11)).join(''),
  loop: way('M19 12V36H40V11H34') + box(5, 5, 26, 13) + box(5, 30, 26, 13) + head(31.5, 11.5, 180),
  again: way('M38.5 14.5A18 18 0 1 0 42 26') + head(40.5, 17.5, 62) + box(14, 18, 20, 13),
  ask: way('M17 43V26') + box(3, 22, 28, 21) + pen('M13 28V37M21 28V37') + '<path class="if" d="M27 3H42A4 4 0 0 1 46 7V16A4 4 0 0 1 42 20H38L33 26V20H27A4 4 0 0 1 23 16V7A4 4 0 0 1 27 3Z"/>' + pen('M31.5 9.300C31.5 5.800 37.5 5.800 37.5 9.300 37.5 11.5 34.5 11.300 34.5 13.5M34.5 16.400V16.600'),
  inside: '<rect class="step" x="2.5" y="7" width="43" height="34" rx="2.5"/>' + pen('M8 7V41M40 7V41') + way('M16 24H32') + choice(20, 24, 6.5) + oval(28.5, 20, 9, 8),
  aside: way('M14 10V38') + way('M14 24H29', ' faint') + box(3, 4, 22, 12) + box(3, 32, 22, 12) + off(29, 18, 17, 12),
  stream: box(2, 13, 22, 22) + [[30, 3.4], [38, 2.8], [44.6, 2.2]].map(([x, r]) => `<circle class="end" cx="${x}" cy="24" r="${r}"/>`).join(''),
  // what stands around a flow
  'inside-a-step': '<rect class="step" x="3" y="6" width="42" height="36" rx="3"/>' + pen('M17 16 10 24 17 32M31 16 38 24 31 32M27 13 21 35'),
  'run-a-flow': '<circle class="end" cx="24" cy="24" r="20"/>' + '<path class="solid" d="M19 14.5 34 24 19 33.5Z"/>',
  recorders: sheet + pen('M13 13H29M13 20H35M13 27H29') + '<circle class="stop" cx="37" cy="11" r="6"/>',
  'when-something-fails': box(3, 12, 30, 24) + '<path class="stop" d="M34 16 46 38H22Z"/>' + '<path class="light" d="M34 23.5V30M34 33.600V33.800"/>',
  'keep-secrets-out-of-the-notes': sheet + pen('M13 12H23M13 28H27') + '<path class="solid" d="M12 16.5H36V23.5H12Z"/>',
  'know-how-long-it-may-take': '<circle class="if" cx="24" cy="24" r="20"/>' + pen('M24 11V24L33 29.5'),
  'hand-it-to-an-ai-as-a-tool': way('M24 12V5') + '<circle class="end" cx="24" cy="5" r="3"/>' + '<rect class="if" x="6" y="12" width="36" height="28" rx="9"/>' + '<path class="solid" d="M12 19H36V31H12Z"/>' + '<path class="light" d="M19 23V27M29 23V27"/>',
  'get-the-drawing-for-free': sheet + way('M14 12V28H22M24 20V28') + oval(9.5, 8.5, 11, 7) + choice(15, 24, 5.5) + box(24, 19.5, 12, 9),
  'the-record-outlives-the-program': '<path class="if" d="M6 11V37C6 41.5 14 45 24 45S42 41.5 42 37V11"/><ellipse class="if" cx="24" cy="11" rx="18" ry="7.5"/>' + pen('M6 24C6 28.5 14 32 24 32S42 28.5 42 24'),
  'walk-back-from-any-value': way('M39 30V13H12V29', ' back') + '<path class="head back" transform="translate(12 31) rotate(90)" d="M0 0-7-5V5Z"/>' + box(2, 32, 20, 12) + oval(26, 32, 20, 12),
} as const;
export type Sign = keyof typeof DRAWN;
export const SIGNS = Object.keys(DRAWN) as Sign[];

/** A pastel with a dark line around it, so that each one can be seen on paper, on a dark menu and on a coloured tile. */
const LOOK = `.step{fill:#ffb872;stroke:#8f3a0e}.off{fill:#fff3df;stroke:#b5835c;stroke-dasharray:3 2.5}.if{fill:#a9cffa;stroke:#1f4f96}.end{fill:#a5e5b4;stroke:#17683a}.sheet{fill:#fffaf0;stroke:#8f6a3e}.stop{fill:#f0545a;stroke:#8c1c22}.step,.if,.end,.sheet,.stop{stroke-width:2;stroke-linejoin:round}.way{fill:none;stroke:#b8763f;stroke-width:2.5;stroke-linejoin:round}.faint{stroke-dasharray:3 3}.back{stroke:#23a864;stroke-dasharray:4 3}.head{fill:#b8763f}.head.back{fill:#23a864;stroke:none}.pen{fill:none;stroke:#5b2a10;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}.solid{fill:#3a1d10}.light{fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round}`;
const SIZE = 48;
/** All logos in one picture, one beside the other. Each has a view of its own, and that is what an address like `#fork` shows. */
export const file = () => {
  const each = SIGNS.map((id, n) => `<view id="${id}" viewBox="${n * SIZE} 0 ${SIZE} ${SIZE}"/><g transform="translate(${n * SIZE})">${DRAWN[id]}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIGNS.length * SIZE} ${SIZE}"><style>${LOOK}</style>${each}</svg>`.replace(/(\.\d*?)0+(?=\D)/g, (_, kept) => (kept === '.' ? '' : kept));
};
/** The logo of a feature. */
export const signOf = ({ kind, slug }: Pick<Feature, 'kind' | 'slug'>): Sign => {
  const id = kind ?? slug;
  if (!(id in DRAWN)) throw new Error(`The feature ${slug} has no logo. Draw one in src/signs/icons.ts.`);
  return id as Sign;
};
/** The logo as a part of a style. `base` is the address of the site, without a slash at its end. The look of it: `.logo` in ../../public/theme.css. */
export const logo = (feature: Pick<Feature, 'kind' | 'slug'>, base: string) => `--logo:url(${base}/flow-signs.svg#${signOf(feature)})`;
