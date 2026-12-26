/** What a search engine and a link preview get to know about this site. A post of the blog adds its own part (blog/structured-data.ts). */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AUTHOR, ECOSYSTEM, NAME, NPM, ORGANIZATION, PERSON, REPOSITORY, SITE } from './site.ts';

const feed = `${SITE}blog/rss.xml`;
const data = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}#website`, name: NAME, url: SITE, inLanguage: 'en', publisher: { '@id': `${ECOSYSTEM}#org` }, author: { '@id': PERSON } },
    {
      '@type': 'SoftwareSourceCode', '@id': `${SITE}#software`, name: NAME, url: SITE, codeRepository: REPOSITORY, sameAs: NPM,
      programmingLanguage: 'TypeScript', license: 'https://opensource.org/license/mit', author: { '@id': PERSON }, creator: { '@id': PERSON },
    },
    { '@type': 'Organization', '@id': `${ECOSYSTEM}#org`, name: 'footprintjs', url: ECOSYSTEM, sameAs: [ORGANIZATION], founder: { '@id': PERSON } },
    { '@type': 'Person', '@id': PERSON, name: AUTHOR.name, url: AUTHOR.site, sameAs: [AUTHOR.linkedin, AUTHOR.github] },
  ],
};

/** The picture that a chat or a social network shows beside a link: 1200 x 630, a moment of the film on the home page. */
const card = { 'og:image': `${SITE}card.jpg`, 'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': 'Flow first. A robot and a shop owner beside a flow of seven steps on yellow paper: green at both ends, orange between them, and a blue decision.' };

/** The look of every page. The address has the hash of the file, so that no page meets an old one. */
const look = `/footPrint/theme.css?${createHash('sha256').update(readFileSync(new URL('../public/theme.css', import.meta.url))).digest('hex').slice(0, 8)}`;

export const head = [
  { tag: 'link' as const, attrs: { rel: 'stylesheet', href: look } },
  { tag: 'link' as const, attrs: { rel: 'alternate', type: 'application/rss+xml', title: 'Blog', href: feed } },
  { tag: 'link' as const, attrs: { rel: 'author', href: AUTHOR.site } },
  { tag: 'meta' as const, attrs: { name: 'author', content: AUTHOR.name } },
  ...Object.entries(card).map(([property, content]) => ({ tag: 'meta' as const, attrs: { property, content } })),
  { tag: 'script' as const, attrs: { type: 'application/ld+json' }, content: JSON.stringify(data) },
];
