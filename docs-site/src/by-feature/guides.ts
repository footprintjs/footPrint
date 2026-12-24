/** The menu has the features and not their guides. On the page of a guide, its feature is the marked item, and the way back to it. */
import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';
import { FEATURES, hrefOf } from './list.ts';

type Item = StarlightRouteData['sidebar'][number];
const links = (items: Item[]): Extract<Item, { type: 'link' }>[] => items.flatMap((item) => (item.type === 'group' ? links(item.entries) : [item]));

/** The first feature that sends its readers to this page. */
export const featureOf = (id: string) => FEATURES.find(({ deeper }) => deeper.some(([, path]) => path.replace(/\/?(?:#.*)?$/, '') === id));

export const onRequest = defineRouteMiddleware(({ locals }) => {
  const { id, sidebar, pagination } = locals.starlightRoute;
  const feature = featureOf(id);
  const item = feature && links(sidebar).find(({ href }) => href === hrefOf(feature));
  // A page of the menu is marked already.
  if (!item || links(sidebar).some(({ isCurrent }) => isCurrent)) return;
  item.attrs = { ...item.attrs, 'aria-current': 'true', style: `${String(item.attrs.style)};font-weight:600;color:var(--sl-color-text-accent)` };
  pagination.prev = item;
});
