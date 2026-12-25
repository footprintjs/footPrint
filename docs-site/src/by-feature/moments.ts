/** All that a recorder can hear, for the page about recorders. The build stops when the library has another set of moments than this list. */
import { heard } from '../recorders/hooks.ts';

const { all, groups } = heard([]);
export const MOMENTS = {
  title: `All ${all} moments a recorder can hear`,
  /** Marked as in a comment of the code. */
  what: 'A recorder is an object with an `id`, and a function for each moment that it wants to hear. You write only the ones that you need.',
  groups,
};
/** The other features have none. */
export const momentsOf = (slug: string) => (slug === 'recorders' ? MOMENTS : undefined);
