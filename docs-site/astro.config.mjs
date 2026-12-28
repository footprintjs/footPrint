import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { doorPage, IMPORT_MAP, referenceSidebar } from '../scripts/api-doors/site.mjs';
import stackedTables from './scripts/stacked-tables.mjs';
import referencePages from './src/reference/build.ts';
import { featuresIn } from './src/by-feature/menu.ts';
import { head } from './src/about.ts';
import { AUTHOR, NPM, REPOSITORY } from './src/site.ts';

// The sidebar's doors come from the import map, so the site keeps no list of its own.
const importMap = JSON.parse(readFileSync(new URL(`../${IMPORT_MAP}`, import.meta.url), 'utf8'));
const doorUrl = (door) => `/footPrint${doorPage(door)}`;

export default defineConfig({
  // Must match GitHub repository name. Update base + site if repo is renamed
  // or moved to a custom domain (e.g. base: '/', site: 'https://footprintjs.dev').
  site: 'https://footprintjs.github.io',
  base: '/footPrint',
  // Allow importing from ../examples/ for code examples in docs, and draw the
  // site's diagrams with this repository's footprintjs, not a published copy.
  vite: {
    // Keep search and speculative navigation within the shared page budget.
    // Retain Rolldown's output compression alongside Vite's Terser pass.
    environments: {
      client: {
        build: {
          minify: 'terser',
          // What loads a script later is part of the search, which every page has. On its own it would make them all heavier.
          rolldownOptions: { output: { minify: true, codeSplitting: { groups: [{ name: 'search', test: /preload-helper|Search\.astro/ }] } } },
        },
      },
    },
    resolve: {
      alias: [
        { find: '@examples', replacement: new URL('../examples', import.meta.url).pathname },
        { find: /^footprintjs$/, replacement: new URL('../src/index.ts', import.meta.url).pathname },
        { find: /^footprintjs\/(trace|detach|recorders|worker-recorders|sinks)$/, replacement: new URL('../src/$1.ts', import.meta.url).pathname },
      ],
    },
    server: { fs: { allow: ['..'] } },
  },
  // Short addresses from before the reference named each module after its door.
  redirects: {
    '/api/modules/main': doorUrl('footprintjs'),
    '/api/modules/recorders': doorUrl('footprintjs/recorders'),
    '/api/modules/advanced': doorUrl('footprintjs/advanced'),
    '/api/modules/trace': doorUrl('footprintjs/trace'),
  },
  integrations: [
    stackedTables(),
    referencePages(),
    starlight({
      title: 'footprintjs',
      logo: { src: './src/assets/logo.svg', alt: '' },
      description: 'The flowchart pattern for backend code. Self-explainable systems that AI can reason about.',
      routeMiddleware: ['./src/blog/navigation.ts', './src/reference/menu.ts', './src/by-feature/guides.ts'],
      social: [
        { icon: 'github', label: 'GitHub', href: REPOSITORY },
        { icon: 'npm', label: 'npm', href: NPM },
        { icon: 'linkedin', label: `${AUTHOR.name} on LinkedIn`, href: AUTHOR.linkedin },
        { icon: 'rss', label: 'RSS', href: 'https://footprintjs.github.io/footPrint/blog/rss.xml' },
      ],
      // A name in the title of a page counts by its weight, which src/reference/build.ts sets, and not once more on top of that:
      // else the many short titles of the reference stand before every guide.
      pagefind: { ranking: { pageLength: 0.3, metaWeights: { title: 0 } } },
      components: {
        SiteTitle: './src/components/HeaderLinks.astro',
        Banner: './src/components/SmallNav.astro',
        Hero: './src/components/NoHero.astro',
        LanguageSelect: './src/components/NoLanguages.astro',
        Footer: './src/components/Footer.astro',
      },
      // Code lies on a dark plate, by day too. Its edge and its side are those of a step (public/theme.css).
      expressiveCode: {
        themes: ['starlight-dark'],
        styleOverrides: {
          borderRadius: '0.8rem', borderWidth: '1.5px', borderColor: 'var(--plate-rim)', focusBorder: 'var(--ring)', codeBackground: 'var(--plate)',
          frames: {
            frameBoxShadowCssValue: '0 6px 0 var(--plate-side), 0 6px 0 1.5px var(--plate-rim)',
            editorBackground: 'var(--plate)', terminalBackground: 'var(--plate)', terminalTitlebarBackground: 'var(--plate-side)', editorTabBarBackground: 'var(--plate-side)', editorActiveTabBackground: 'var(--plate)',
            editorActiveTabIndicatorTopColor: 'var(--gold)', editorTabBarBorderBottomColor: 'var(--plate-rim)', terminalTitlebarBorderBottomColor: 'var(--plate-rim)',
          },
        },
      },
      customCss: ['./src/styles/custom.css', './src/styles/blog.css'],
      head,
      sidebar: [
        {
          label: 'Start',
          items: [
            { label: 'Overview', slug: 'overview' },
            { label: 'Quick Start', slug: 'getting-started/quick-start' },
            { label: 'How it works', link: '/how-it-works/' },
            { label: 'Key Concepts', slug: 'getting-started/key-concepts' },
            { label: 'Why footprintjs?', slug: 'getting-started/why' },
            { label: 'All features', link: '/features/' },
          ],
        },
        // The guides are not here. Each one is linked from the page of its feature, under "Go deeper".
        { label: 'Ways a flow can go', items: featuresIn('Ways a flow can go') },
        { label: 'Write it, run it', items: featuresIn('Write it, run it') },
        { label: 'And more', items: featuresIn('And more') },
        { label: 'All names', items: [{ label: 'Import map', slug: 'api/import-map' }, ...referenceSidebar(importMap)] },
        {
          label: 'Resources',
          items: [
            {
              label: 'Interactive Playground',
              link: 'https://footprintjs.github.io/footprint-playground/',
              attrs: { target: '_blank', rel: 'noopener' },
            },
            {
              label: 'Examples on GitHub',
              link: 'https://github.com/footprintjs/footPrint/tree/main/examples',
              attrs: { target: '_blank', rel: 'noopener' },
            },
          ],
        },
      ],
    }),
  ],
});
