/** The plain text of a feature, from its run and its API. */
import { version } from '../../../package.json';
import { cardOf } from './cards.ts';
import type { Feature } from './list.ts';
import { ran } from './ran.ts';
import { textOf } from './text.ts';

export const plainText = async (feature: Feature) => textOf(feature, await ran(feature), feature.api.map(cardOf), version);
