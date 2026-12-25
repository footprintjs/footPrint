/**
 * The films: one minute for one feature, with a voice. They stand beside the front page of all libraries and not here, so
 * nobody who installs or clones this library gets them. A film has the slug of its feature, and three files:
 * `<slug>.mp4`, `<slug>.jpg` (what you see before it plays, and beside a link to the page) and `<slug>.vtt`.
 */
import { ECOSYSTEM } from '../site.ts';

export interface Film {
  /** What somebody asks at the beginning of it. A post about the page begins with it too. */
  readonly question: string;
  readonly seconds: number;
  /** The version of footprintjs that ran for it. */
  readonly version: number;
  /** The day it was made. A search engine asks for it. */
  readonly made: string;
  /** What stands behind `youtu.be/`, when the same film is on YouTube too. */
  readonly youtube?: string;
}
export const FILMS: Readonly<Record<string, Film>> = {
  fork: { question: 'Why does my order go by road?', seconds: 48, version: 17, made: '2026-12-25', youtube: 'oAdN3eDlF6U' },
  loop: { question: 'Why did this take three tries?', seconds: 54, version: 17, made: '2026-12-25', youtube: 'ssch5exBnDQ' },
};
export const fileOf = (slug: string, kind: 'mp4' | 'jpg' | 'vtt') => `${ECOSYSTEM}films/${slug}.${kind}`;
