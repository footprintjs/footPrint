import { readFileSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import { doorPage, IMPORT_MAP, referenceSidebar } from '../scripts/api-doors/site.mjs';
import stackedTables from './scripts/stacked-tables.mjs';
import referencePages from './src/reference/build.ts';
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
          rolldownOptions: { output: { minify: true } },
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
      description: 'The flowchart pattern for backend code. Self-explainable systems that AI can reason about.',
      routeMiddleware: ['./src/blog/navigation.ts', './src/reference/menu.ts'],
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
      customCss: ['./src/styles/custom.css', './src/styles/blog.css'],
      head,
      sidebar: [
        { label: 'Overview', slug: 'overview' },
        { label: 'How it works', link: '/how-it-works/' },
        {
          label: 'Getting Started',
          items: [
            { label: 'Quick Start', slug: 'getting-started/quick-start' },
            { label: 'Key Concepts', slug: 'getting-started/key-concepts' },
            { label: 'Why footprintjs?', slug: 'getting-started/why' },
          ],
        },
        {
          label: 'Building Blocks',
          items: [
            { label: 'Stages & flowcharts', slug: 'guides/building-blocks/stages' },
            { label: 'Decision branching', slug: 'guides/building-blocks/decisions' },
            { label: 'Subflows & composition', slug: 'guides/building-blocks/subflows' },
          ],
        },
        {
          label: 'Features',
          items: [
            { label: 'All features', link: '/features/' },
            { label: 'Observing with recorders', slug: 'guides/features/recorders' },
            { label: 'The observer architecture', slug: 'guides/features/observer-architecture' },
            { label: 'Recorder storage primitives', slug: 'guides/features/recorder-storage-primitives' },
            { label: 'Self-describing APIs', slug: 'guides/features/self-describing' },
            { label: 'Redaction & PII', slug: 'guides/features/redaction' },
            { label: 'Pause & resume', slug: 'guides/features/pause-resume' },
            { label: 'Streaming stages', slug: 'guides/features/streaming' },
          ],
        },
        {
          label: 'Patterns',
          items: [
            { label: 'Loops & retry', slug: 'guides/patterns/loops-and-retry' },
            { label: 'Error handling', slug: 'guides/patterns/error-handling' },
            { label: 'Detach (fire-and-forget)', slug: 'guides/patterns/detach' },
          ],
        },
        {
          label: 'API Reference',
          items: [
            { label: 'Import map', slug: 'api/import-map' },
            { label: 'Every name, by door', items: referenceSidebar(importMap) },
            {
              label: 'By topic',
              items: [
                { label: 'flowChart() / Builder', slug: 'api/flowchart' },
                { label: 'decide() / select()', slug: 'api/decide' },
                { label: 'FlowChartExecutor', slug: 'api/executor' },
                { label: 'Contract & Self-describing', slug: 'api/contract' },
                { label: 'foottrace/write — write a record', slug: 'api/write' },
              ],
            },
          ],
        },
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
