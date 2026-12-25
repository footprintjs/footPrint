/** How a feature is told to others: the words of a post, and what a network shows beside the link. */
import { NAME, PERSON, SITE } from '../site.ts';
import { fileOf, FILMS } from './films.ts';
import { hrefOf, type Feature } from './list.ts';

const addressOf = (feature: Pick<Feature, 'slug'>) => new URL(hrefOf(feature), SITE).href;

/** Plain links: no script of a network runs on the page, and nobody is counted. LinkedIn takes only the address, and reads the rest from the page. */
export function linksOf({ slug, name, what }: Feature): readonly (readonly [network: 'X' | 'LinkedIn', href: string])[] {
  const url = addressOf({ slug });
  const text = `${FILMS[slug]?.question ?? `${name}.`} ${what} #${NAME}`;
  return [
    ['X', `https://x.com/intent/post?${new URLSearchParams({ text, url })}`],
    ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url })}`],
  ];
}

const meta = (property: string, content: string) => ({ tag: 'meta' as const, attrs: { property, content } });
/** For the head of the page. A feature without a film has the picture of the whole site. */
export function headOf({ slug, name, what }: Feature) {
  const film = FILMS[slug];
  const title = `${name}: ${film?.question ?? what.split(/(?<=\.) /)[0]}`;
  if (!film) return [meta('og:title', title)];
  const video = {
    '@context': 'https://schema.org', '@type': 'VideoObject', name: title, description: what, inLanguage: 'en',
    thumbnailUrl: fileOf(slug, 'jpg'), contentUrl: fileOf(slug, 'mp4'), uploadDate: film.made, duration: `PT${film.seconds}S`, author: { '@id': PERSON },
  };
  return [
    meta('og:title', title),
    meta('og:image', fileOf(slug, 'jpg')), meta('og:image:width', '1280'), meta('og:image:height', '720'), meta('og:image:alt', `A moment of the film about ${name.toLowerCase()}`),
    { tag: 'script' as const, attrs: { type: 'application/ld+json' }, content: JSON.stringify(video).replaceAll('<', '\\u003c') },
  ];
}
