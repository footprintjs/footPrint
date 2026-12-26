/** The features as items of the menu, each with its logo. */
import { logo } from '../signs/icons.ts';
import { FEATURES, type Group } from './list.ts';

export const featuresIn = (group: Group, base: string) =>
  FEATURES.filter((one) => one.group === group).map((one) => ({ label: one.name, link: `/features/${one.slug}/`, attrs: { style: logo(one, base) } }));
