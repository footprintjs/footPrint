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
  'step-by-step': { question: 'Why does the parcel come tomorrow?', seconds: 49, version: 17, made: '2026-12-25', youtube: '1BhP-G0oVz4' },
  fork: { question: 'Why does my order go by road?', seconds: 48, version: 17, made: '2026-12-25', youtube: 'oAdN3eDlF6U' },
  'pick-several': { question: 'Why did we insure this parcel?', seconds: 53, version: 17, made: '2026-12-25', youtube: 'u-iaN0xrcDs' },
  'many-at-once': { question: 'Why does my order take so long?', seconds: 45, version: 17, made: '2026-12-25', youtube: '8guA9jsMRQE' },
  'one-for-each': { question: 'How many branches do I draw?', seconds: 47, version: 17, made: '2026-12-25', youtube: 'ixzdmpuXIF4' },
  loop: { question: 'Why did this take three tries?', seconds: 54, version: 17, made: '2026-12-25', youtube: 'ssch5exBnDQ' },
  'try-again': { question: 'Why did my payment take so long?', seconds: 47, version: 17, made: '2026-12-25', youtube: '8FGoz5-BY38' },
  'ask-a-person': { question: 'Should the program decide that on its own?', seconds: 48, version: 17, made: '2026-12-25', youtube: 'xK3HegBhtuE' },
  'a-flow-in-a-flow': { question: 'Where is paying, in all these steps?', seconds: 48, version: 17, made: '2026-12-25', youtube: 'yrqrC6IUXqk' },
  'on-the-side': { question: 'Why does the customer still wait?', seconds: 46, version: 17, made: '2026-12-25', youtube: 'bSGH5rSl2Zg' },
  stream: { question: 'Why is the page empty until the whole answer is there?', seconds: 46, version: 17, made: '2026-12-25', youtube: 'djljy7k4lgQ' },
  'inside-a-step': { question: 'How do I read and write a value?', seconds: 46, version: 17, made: '2026-12-25', youtube: 'aU09PtdBcqo' },
  'run-a-flow': { question: 'How did it get to that answer?', seconds: 45, version: 17, made: '2026-12-25', youtube: 'JDUv6lzuSCc' },
  recorders: { question: 'The story, the numbers or a list?', seconds: 53, version: 17, made: '2026-12-25', youtube: '-tpsaONZ4cM' },
  'when-something-fails': { question: 'Which step failed last night?', seconds: 45, version: 17, made: '2026-12-25', youtube: '8oXMgSlhtRc' },
  'keep-secrets-out-of-the-notes': { question: 'Log everything, but not the card?', seconds: 45, version: 17, made: '2026-12-25', youtube: 'yCRVPKfnzqk' },
  'know-how-long-it-may-take': { question: 'How long can this take?', seconds: 45, version: 17, made: '2026-12-25', youtube: 'OOB8TeMFF7o' },
  'hand-it-to-an-ai-as-a-tool': { question: 'How can an AI use my code?', seconds: 46, version: 17, made: '2026-12-25', youtube: '88MqHnFbHnY' },
  'get-the-drawing-for-free': { question: 'Is this drawing still right?', seconds: 45, version: 17, made: '2026-12-25', youtube: 'NDWV2giYI3w' },
  'the-record-outlives-the-program': { question: 'Where are last night’s notes?', seconds: 46, version: 17, made: '2026-12-25', youtube: 'rJuXDVXUuTM' },
  'walk-back-from-any-value': { question: 'Why does my order go by air?', seconds: 46, version: 17, made: '2026-12-25', youtube: 'eXuKzF4NauE' },
};
export const fileOf = (slug: string, kind: 'mp4' | 'jpg' | 'vtt') => `${ECOSYSTEM}films/${slug}.${kind}`;
