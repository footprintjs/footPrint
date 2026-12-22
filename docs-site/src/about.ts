/** What a search engine and a link preview get to know about this site. A post of the blog adds its own part (blog/structured-data.ts). */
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

export const head = [
  { tag: 'link' as const, attrs: { rel: 'alternate', type: 'application/rss+xml', title: 'Blog', href: feed } },
  { tag: 'link' as const, attrs: { rel: 'author', href: AUTHOR.site } },
  { tag: 'meta' as const, attrs: { name: 'author', content: AUTHOR.name } },
  { tag: 'script' as const, attrs: { type: 'application/ld+json' }, content: JSON.stringify(data) },
];
