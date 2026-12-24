/** The features as items of the menu, each with the colour that it has on the Features page. */
import { FEATURES, type Feature, type Group } from './list.ts';

/** A dot with a darker ring, so that it is seen on a light menu and on a dark one. It is a part of the item, so no page needs more CSS for it. */
const dot = ({ world: { edge, top } }: Feature) =>
  `background-image:radial-gradient(circle at .95rem 50%,${edge} 3px,${top} 3.5px 4.5px,transparent 5px);padding-inline-start:1.75rem`;

export const featuresIn = (group: Group) =>
  FEATURES.filter((one) => one.group === group).map((one) => ({ label: one.name, link: `/features/${one.slug}/`, attrs: { style: dot(one) } }));
