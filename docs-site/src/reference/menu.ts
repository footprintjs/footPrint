/** The menu has the doors and not all their names. On the page of a name, its door is the marked one. */
import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';

type Item = StarlightRouteData['sidebar'][number];
const links = (items: Item[]): Extract<Item, { type: 'link' }>[] => items.flatMap((item) => (item.type === 'group' ? links(item.entries) : [item]));

export const onRequest = defineRouteMiddleware(({ locals }) => {
  const { id, sidebar } = locals.starlightRoute;
  const door = /^(api\/.+)\/(?:functions|classes|interfaces|types|enums|variables)\/[^/]+$/.exec(id)?.[1];
  const item = door && links(sidebar).find(({ href }) => href.endsWith(`/${door}/`));
  // Not `page`: the marked item holds this page, and it is another one.
  if (item) item.attrs = { ...item.attrs, 'aria-current': 'true' };
});
