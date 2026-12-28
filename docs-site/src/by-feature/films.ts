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
  'step-by-step': { question: 'Why does the parcel come tomorrow?', seconds: 50, version: 17, made: '2026-12-27', youtube: 'L93LVNHpSRU' },
  fork: { question: 'Why does my order go by road?', seconds: 54, version: 17, made: '2026-12-27', youtube: '4qRV-qenNZ8' },
  'pick-several': { question: 'Why did we insure this parcel?', seconds: 54, version: 17, made: '2026-12-27', youtube: '40-wUnGKq-A' },
  'many-at-once': { question: 'Why does my order take so long?', seconds: 46, version: 17, made: '2026-12-27', youtube: 'Q-bUc6E4c40' },
  'one-for-each': { question: 'How many branches do I draw?', seconds: 49, version: 17, made: '2026-12-27', youtube: 'hoU9tbKAg0Q' },
  loop: { question: 'Why did this take three tries?', seconds: 57, version: 17, made: '2026-12-27', youtube: 'hB3eaxxL4WQ' },
  'try-again': { question: 'Why did my payment take so long?', seconds: 48, version: 17, made: '2026-12-27', youtube: 'j_XR-cHE-Wk' },
  'ask-a-person': { question: 'Should the program decide that on its own?', seconds: 50, version: 17, made: '2026-12-27', youtube: 'QHPVJcd9JSA' },
  'a-flow-in-a-flow': { question: 'Where is paying, in all these steps?', seconds: 49, version: 17, made: '2026-12-27', youtube: 'Mbr_m0QAfkg' },
  'on-the-side': { question: 'Why does the customer still wait?', seconds: 46, version: 17, made: '2026-12-27', youtube: 'RFOzL-UAU2c' },
  stream: { question: 'Why is the page empty until the whole answer is there?', seconds: 46, version: 17, made: '2026-12-27', youtube: 'g0URbRVFXwA' },
  'inside-a-step': { question: 'How do I read and write a value?', seconds: 47, version: 17, made: '2026-12-27', youtube: 'Dj7zeovDAgg' },
  'run-a-flow': { question: 'How did it get to that answer?', seconds: 46, version: 17, made: '2026-12-27', youtube: 'sCr9ibI2GsM' },
  recorders: { question: 'The story, the numbers or a list?', seconds: 54, version: 17, made: '2026-12-27', youtube: 'IHBn98D10Yg' },
  'when-something-fails': { question: 'Which step failed last night?', seconds: 47, version: 17, made: '2026-12-27', youtube: 'CPyYb0SJGvo' },
  'keep-secrets-out-of-the-notes': { question: 'Log everything, but not the card?', seconds: 46, version: 17, made: '2026-12-27', youtube: 'anhmCW6ztwY' },
  'know-how-long-it-may-take': { question: 'How long can this take?', seconds: 45, version: 17, made: '2026-12-27', youtube: 'jyHU_sO1QJ4' },
  'hand-it-to-an-ai-as-a-tool': { question: 'How can an AI use my code?', seconds: 47, version: 17, made: '2026-12-27', youtube: '75HWVWormKA' },
  'get-the-drawing-for-free': { question: 'Is this drawing still right?', seconds: 45, version: 17, made: '2026-12-27', youtube: 'Odg7ZUiYy8w' },
  'the-record-outlives-the-program': { question: 'Where are last night’s notes?', seconds: 48, version: 17, made: '2026-12-27', youtube: '-qBdlVJoPH0' },
  'walk-back-from-any-value': { question: 'Why does my order go by air?', seconds: 47, version: 17, made: '2026-12-27', youtube: '6RCkCGlwjgs' },
};
export const fileOf = (slug: string, kind: 'mp4' | 'jpg' | 'vtt') => `${ECOSYSTEM}films/${slug}.${kind}`;
