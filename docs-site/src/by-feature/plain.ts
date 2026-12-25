/** The plain text of a feature, from its run, its API and its moments. */
import { version } from '../../../package.json';
import { cardOf } from './cards.ts';
import type { Feature } from './list.ts';
import { momentsOf } from './moments.ts';
import { ran } from './ran.ts';
import { textOf } from './text.ts';

export const plainText = async (feature: Feature) => textOf(feature, await ran(feature), feature.api.map(cardOf), version, momentsOf(feature.slug));
