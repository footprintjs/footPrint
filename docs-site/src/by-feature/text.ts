/** The page of a feature as plain text, for an AI: the same words, the same code and the same API as on the page. */
import { SITE } from '../site.ts';
import type { Card, Option } from './cards.ts';
import { hrefOf, type Feature } from './list.ts';
import type { MOMENTS } from './moments.ts';
import type { Ran } from './ran.ts';

const whole = (href: string) => new URL(href, SITE).href;
/** A name leads to the plain text of its page, which has no anchors. */
const plain = (href: string) => whole(href).replace(/\/(?:#.*)?$/, '.md');
export const textAt = (feature: Pick<Feature, 'slug'>) => hrefOf(feature).replace(/\/$/, '.md');

const option = ({ name, type, needed, line }: Option) => `- \`${name}\`${type || needed ? ` (${[type, needed && 'needed'].filter(Boolean).join(', ')})` : ''}: ${line}`;
const card = ({ name, line, href, door, first, more, others }: Card) => [
  `### ${name}`,
  `${line}${door ? ` Import it from \`${door}\`.` : ''} All about it: ${plain(href)}`,
  [...first, ...more].map(option).join('\n'),
  others && `All of its options: ${plain(others)}`,
];

const said = ({ title, what, groups }: typeof MOMENTS) => [
  `## ${title}`,
  what,
  ...groups.map(({ name, hooks }) => `${name}:\n${hooks.map(({ hook, when }) => `- \`${hook}\`: ${when}`).join('\n')}`),
];

export function textOf({ name, what, deeper, ...feature }: Feature, { whole: code, title, lines, told, also }: Ran, cards: readonly Card[], version: string, moments?: typeof MOMENTS): string {
  return [
    `# ${name}: a feature of footprintjs ${version}`,
    what,
    `Install it with \`npm install footprintjs\`. This page: ${whole(hrefOf(feature))}`,
    '## The code',
    `\`\`\`ts\n${code}\n\`\`\``,
    also,
    `## ${title}`,
    told ? lines.map((line) => `- ${line}`).join('\n') : `\`\`\`text\n${lines.join('\n')}\n\`\`\``,
    '## The API',
    ...cards.flatMap(card),
    ...(moments ? said(moments) : []),
    '## Read on',
    [...deeper.map(([name, path]) => `- ${name}: ${/^https:/.test(path) ? path : SITE + path}`), `- Every name of the library, as plain text: ${SITE}api/llms.txt`].join('\n'),
  ].filter(Boolean).join('\n\n') + '\n';
}
