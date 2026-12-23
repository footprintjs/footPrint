/**
 * The last word about what may stand on a page of the reference. A comment of the code is written as words (core/comment.ts),
 * and this looks at the finished HTML: anything else than our own elements and the ones of Markdown stops the build.
 */
import { fromHtml } from 'hast-util-from-html';
import { isSafe } from './core/comment.ts';

type Node = { type: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[] };

const ELEMENTS = new Set([
  ...['p', 'a', 'b', 'strong', 'em', 'del', 'code', 'pre', 'br', 'wbr', 'hr', 'span', 'div', 'ul', 'ol', 'li', 'blockquote'],
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  // The frame that Starlight puts around a block of code, with a button to copy it, and its marks in the code.
  ...['figure', 'figcaption', 'button', 'svg', 'path', 'mark', 'ins'],
]);
/** Starlight's own script and style for a block of code. */
const OWN: Record<string, [string, RegExp]> = { script: ['src', /^\/footPrint\/_astro\/ec\.\w+\.js$/], link: ['href', /^\/footPrint\/_astro\/ec\.\w+\.css$/] };

/** What a page has that it may not have, or nothing. It is read as a browser reads it: inside a whole document, with something after it. */
export function stranger(html: string): string | undefined {
  const document = fromHtml(`<!doctype html><html><head></head><body><main>${html}</main><footer></footer></body></html>`) as Node;
  const root = document.children!.find(({ tagName }) => tagName === 'html')!;
  const body = root.children!.at(-1)!;
  // A `<body onload>` in the middle of a page gives its attributes to the body of the page.
  for (const { tagName, properties = {} } of [root, body]) for (const property of Object.keys(properties)) return `<${tagName} ${property}>`;
  const [main, footer, ...more] = body.children!;
  if (footer?.tagName !== 'footer' || footer.children!.length || more.length) return 'an element that does not end, or an end without its beginning';
  const all: Node[] = [...root.children![0]!.children!, ...main!.children!];
  for (let node; (node = all.pop()); ) {
    all.push(...(node.children ?? []));
    const { type, tagName = '', properties = {} } = node;
    if (type === 'comment') return 'a comment of HTML';
    if (type !== 'element') continue;
    const [name, address] = OWN[tagName] ?? [];
    if (name ? !address!.test(String(properties[name])) || node.children?.length : !ELEMENTS.has(tagName)) return `<${tagName}>`;
    for (const [property, value] of Object.entries(properties)) {
      if (/^on/i.test(property)) return `<${tagName} ${property}>`;
      if (/^(?:href|src|xLinkHref|formAction)$/.test(property) && !isSafe(String(value))) return `<${tagName} ${property}="${value}">`;
    }
  }
  return undefined;
}
