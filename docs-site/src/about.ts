/** What a search engine and a link preview get to know about this site. A post of the blog adds its own part (blog/structured-data.ts). */
import { AUTHOR, ECOSYSTEM, NAME, NPM, ORGANIZATION, REPOSITORY, SITE } from './site.ts';

const person = `${AUTHOR.site}#person`; // the same person as on the author's own website
const feed = `${SITE}blog/rss.xml`;
const data = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}#website`, name: NAME, url: SITE, inLanguage: 'en', publisher: { '@id': `${ECOSYSTEM}#org` }, author: { '@id': person } },
    {
      '@type': 'SoftwareSourceCode', '@id': `${SITE}#software`, name: NAME, url: SITE, codeRepository: REPOSITORY, sameAs: NPM,
      programmingLanguage: 'TypeScript', license: 'https://opensource.org/license/mit', author: { '@id': person }, creator: { '@id': person },
    },
    { '@type': 'Organization', '@id': `${ECOSYSTEM}#org`, name: 'footprintjs', url: ECOSYSTEM, sameAs: [ORGANIZATION], founder: { '@id': person } },
    { '@type': 'Person', '@id': person, name: AUTHOR.name, url: AUTHOR.site, sameAs: [AUTHOR.linkedin, AUTHOR.github] },
  ],
};

export const head = [
  { tag: 'link' as const, attrs: { rel: 'alternate', type: 'application/rss+xml', title: 'Blog', href: feed } },
  { tag: 'link' as const, attrs: { rel: 'author', href: AUTHOR.site } },
  { tag: 'meta' as const, attrs: { name: 'author', content: AUTHOR.name } },
  { tag: 'script' as const, attrs: { type: 'application/ld+json' }, content: JSON.stringify(data) },
];
