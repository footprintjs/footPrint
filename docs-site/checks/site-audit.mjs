import { readFile, readdir } from 'node:fs/promises';
import { posix, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fromHtml } from 'hast-util-from-html';

export const siteRoot = 'https://footprintjs.github.io/footPrint/';

// The pages with a design of their own, and the most JavaScript and CSS each may load, in bytes. `*` is one part of an
// address. Zero growth cannot hold for them. The numbers of a moving picture are in its page, where they count as
// JavaScript. The home page and How it works also have a film that needs a 3D library, and How it works runs footprintjs
// itself in the browser, which grows too. The home page tells two halves of the work, each with a look and a moving story of
// its own: paper, and the real world. The page of one feature is about as heavy as a page of a guide, and each has a
// moving picture. A guide that explains a feature opens with the same picture; one about recorders stands in the sky, as
// the page of its feature does.
export const CEILINGS = {
  'index.html': { js: 845_000, css: 125_000 },
  'how-it-works/index.html': { js: 1_340_000, css: 107_000 },
  'features/index.html': { js: 200_000, css: 98_000 },
  'features/*/index.html': { js: 125_000, css: 93_000 },
  'guides/*/*/index.html': { js: 123_000, css: 104_000 },
  'getting-started/*/index.html': { js: 123_000, css: 104_000 },
};
/** The look of every page, in one file. It has a limit of its own, in bytes, in place of a share in every other budget. */
export const THEME = { file: 'theme.css', most: 14_000 };
/** The ceiling of a page, or nothing for an ordinary one. */
export function ceilingOf(page) {
  const parts = page.split('/');
  const fits = (name) => name.split('/').length === parts.length && name.split('/').every((one, i) => one === parts[i] || (one === '*' && parts[i] !== ''));
  return CEILINGS[Object.keys(CEILINGS).find(fits)];
}

async function paths(root, prefix = '') {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) =>
        entry.isDirectory() ? paths(root, posix.join(prefix, entry.name)) : [posix.join(prefix, entry.name)],
      ),
    )
  )
    .flat()
    .sort();
}

function elements(node, predicate = () => true) {
  return [
    ...(node.type === 'element' && predicate(node) ? [node] : []),
    ...(node.children ?? []).flatMap((child) => elements(child, predicate)),
  ];
}

// Only a post page renders the post footer (`pages/blog/[slug].astro`). A listing
// page also shows post metadata, so metadata cannot tell the two apart.
const isPost = (tree) =>
  elements(tree, (node) => node.properties?.className?.includes('sl-blog-post-footer')).length > 0;

// A named page has its ceiling only while it has such a design: `data-wide-page` when it takes the whole width, or
// `data-own-look` beside the menu. Without it, it is an ordinary page.
const isOwn = (page, tree) =>
  Boolean(ceilingOf(page)) && elements(tree, ({ properties }) => 'dataWidePage' in properties || 'dataOwnLook' in properties).length > 0;

function localUrl(reference, page) {
  if (!reference || /^(?:data|mailto|tel|javascript):/i.test(reference)) return undefined;
  const url = new URL(reference, new URL(page.replace(/index\.html$/, ''), siteRoot));
  const root = new URL(siteRoot);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return undefined;
  return {
    path: decodeURIComponent(url.pathname.slice(root.pathname.length)),
    hash: decodeURIComponent(url.hash.slice(1)),
  };
}

function resolveFile(path, files) {
  return [path, posix.join(path, 'index.html'), `${path}.html`].find((candidate) => files.has(candidate));
}

function size(buffer) {
  return { bytes: buffer.length, gzipBytes: gzipSync(buffer).length };
}

// The generator escapes every post body, so these tags are always the feed's own.
function feedItems(xml) {
  const field = (item, name) => item.match(new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`))?.[1];
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
    title: field(item, 'title'),
    link: field(item, 'link'),
    guid: field(item, 'guid'),
    pubDate: field(item, 'pubDate'),
  }));
}

// Every item must lead to a generated page, and every post must be in a feed.
function feedProblems(feeds, posts, files, pages) {
  const problems = [];
  const linked = new Set();
  for (const [path, feed] of Object.entries(feeds)) {
    for (const item of feed.items) {
      const target = item.link && localUrl(item.link, path);
      const file = target && resolveFile(target.path, files);
      if (pages.has(file)) linked.add(file);
      else problems.push(`${path} item leads to no page: ${item.link}`);
    }
  }
  for (const post of posts) if (!linked.has(post)) problems.push(`post is in no feed: ${post}`);
  return problems;
}

export async function auditSite(root) {
  const files = new Map(
    await Promise.all((await paths(root)).map(async (path) => [path, await readFile(join(root, path))])),
  );
  const pages = new Map(
    [...files].filter(([path]) => path.endsWith('.html')).map(([path, bytes]) => [path, fromHtml(bytes.toString())]),
  );
  const feeds = Object.fromEntries(
    [...files]
      .filter(([, bytes]) => /^\s*<\?xml[^>]*>\s*<rss\b/.test(bytes.toString()))
      .map(([path, bytes]) => [
        path,
        {
          ...size(bytes),
          sha256: createHash('sha256').update(bytes).digest('hex'),
          items: feedItems(bytes.toString()),
        },
      ]),
  );
  const posts = [...pages].filter(([, tree]) => isPost(tree)).map(([path]) => path);
  const brokenLinks = [];
  const perPage = {};
  const loads = new Map();
  for (const [page, tree] of pages) {
    const resources = new Set();
    const inline = { js: [], css: [] };
    for (const node of elements(tree)) {
      for (const key of ['href', 'src', 'poster']) {
        if (typeof node.properties[key] !== 'string') continue;
        const reference = node.properties[key];
        const target = localUrl(reference, page);
        if (!target) continue;
        const file = resolveFile(target.path, files);
        if (!file) {
          brokenLinks.push({ page, reference, reason: 'missing file' });
          continue;
        }
        if (
          target.hash &&
          pages.has(file) &&
          !elements(
            pages.get(file),
            (element) => element.properties.id === target.hash || element.properties.name === target.hash,
          ).length
        ) {
          brokenLinks.push({ page, reference, reason: 'missing anchor' });
        }
        if (['script', 'link'].includes(node.tagName) && /\.(?:js|css)$/.test(file)) resources.add(file);
      }
      if (node.tagName === 'style') inline.css.push((node.children ?? []).map((child) => child.value ?? '').join(''));
      if (node.tagName === 'script' && !node.properties.src && node.properties.type !== 'application/ld+json')
        inline.js.push((node.children ?? []).map((child) => child.value ?? '').join(''));
    }
    // Follow generated JS/CSS imports too; an entry chunk cannot conceal a large
    // lazy-loaded payload from its page budget. Only existing local resources count.
    const visitReferences = (source, origin) => {
      for (const match of source.matchAll(/["'`]([^"'`\s]+\.(?:js|css)(?:\?[^"'`\s]*)?)["'`]/g)) {
        const target = localUrl(match[1], origin);
        const file = target && resolveFile(target.path, files);
        if (file && /\.(?:js|css)$/.test(file)) resources.add(file);
      }
    };
    for (const source of [...inline.js, ...inline.css]) visitReferences(source, page);
    for (const resource of resources) visitReferences(files.get(resource).toString(), resource);
    const budget = { js: { bytes: 0, gzipBytes: 0 }, css: { bytes: 0, gzipBytes: 0 } };
    for (const kind of ['js', 'css']) {
      const buffers = [...resources]
        .filter((path) => path !== THEME.file && path.endsWith(`.${kind}`))
        .map((path) => files.get(path));
      buffers.push(...inline[kind].map((source) => Buffer.from(source)));
      for (const bytes of buffers) for (const key of ['bytes', 'gzipBytes']) budget[kind][key] += size(bytes)[key];
    }
    perPage[page] = budget;
    loads.set(page, resources);
  }
  const ownPages = [...pages].filter(([page, tree]) => isOwn(page, tree)).map(([page]) => page);
  const [ownLoads, otherLoads] = [new Set(), new Set()];
  for (const [page, resources] of loads)
    for (const path of resources) (ownPages.includes(page) ? ownLoads : otherLoads).add(path);
  const totals = { js: { bytes: 0, gzipBytes: 0 }, css: { bytes: 0, gzipBytes: 0 } };
  const ownOnly = {};
  for (const [path, bytes] of files) {
    const kind = path.endsWith('.js') ? 'js' : path.endsWith('.css') ? 'css' : undefined;
    // One other page that loads the file is enough to put it back in the total.
    if (path === THEME.file) continue;
    if (kind && ownLoads.has(path) && !otherLoads.has(path)) ownOnly[path] = size(bytes);
    else if (kind) for (const key of ['bytes', 'gzipBytes']) totals[kind][key] += size(bytes)[key];
  }
  return {
    pages: [...pages.keys()],
    posts,
    feeds,
    feedProblems: feedProblems(feeds, posts, files, pages),
    brokenLinks: [...new Map(brokenLinks.map((link) => [JSON.stringify(link), link])).values()],
    budgets: { totals, perPage, ownPages, ownOnly, theme: files.get(THEME.file)?.length ?? 0 },
  };
}
