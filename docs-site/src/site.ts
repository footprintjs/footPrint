/** Who makes this library, and what it belongs to. The header, the footer and the data for search engines read it here. */
export const AUTHOR = {
  name: 'Sanjay Krishna Anbalagan',
  site: 'https://sanjay1909.github.io/',
  linkedin: 'https://www.linkedin.com/in/sanjay-krishna-anbalagan/',
  github: 'https://github.com/sanjay1909',
} as const;
/** The name of this person in the data for search engines, the same as on the author's own website. */
export const PERSON = `${AUTHOR.site}#person`;

export const ECOSYSTEM = 'https://footprintjs.github.io/';
export const ORGANIZATION = 'https://github.com/footprintjs';

/** Two libraries that are built with footprintjs. */
export const AGENTS = 'https://agentfootprint.dev/';
export const SHOPS = 'https://footprintjs.github.io/smallbusiness-footprint/';

/** The libraries that a reader of this site may need next. */
export const FAMILY = [
  ['foottrace', 'https://footprintjs.github.io/foottrace/', 'The record itself, and the tools to read it.'],
  ['agentfootprint', AGENTS, 'Build AI agents whose steps you can trace.'],
  ['HACI Footprint', 'https://footprintjs.github.io/hcifootprint/', 'Apps that people and AI agents use together.'],
  ['VizFootprint', 'https://footprintjs.github.io/vizfootprint/', 'Charts that keep the way to each finding.'],
  ['Flow Lens', 'https://footprintjs.github.io/explainable-ui/', 'See a recorded flow on the screen.'],
] as const;

export const NAME = 'footprintjs';
export const SITE = 'https://footprintjs.github.io/footPrint/';
export const REPOSITORY = 'https://github.com/footprintjs/footPrint';
export const NPM = 'https://www.npmjs.com/package/footprintjs';
/** The main pages, in the order of the header. */
export const PAGES = [
  ['How it works', '/footPrint/how-it-works/'],
  ['Features', '/footPrint/features/'],
  ['Docs', '/footPrint/getting-started/quick-start/'],
  ['Blog', '/footPrint/blog/'],
  ['Ecosystem', ECOSYSTEM],
] as const;
/** Which of them a page belongs to. The start page is none of them, a page that is not there is none, and what has no place of its own is a page of the docs. */
export function here(path: string): (typeof PAGES)[number][0] | undefined {
  const [, , first] = path.split('/');
  if (!first || first.startsWith('404')) return undefined;
  return ({ 'how-it-works': 'How it works', features: 'Features', blog: 'Blog' } as const)[first] ?? 'Docs';
}
/** What a link of the header says to those who listen: this is the page you are on, or your page belongs to it. */
export const current = (path: string, name: string, href: string): 'page' | 'true' | undefined =>
  name !== here(path) ? undefined : path.replace(/\/?$/, '/') === href ? 'page' : 'true';
/** In the header only where there is room for one more. */
export const PLAYGROUND = ['Playground', 'https://footprintjs.github.io/footprint-playground/'] as const;
