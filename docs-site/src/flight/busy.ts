/** Who is busy when, as a strip that fills up together with a picture: one row for the step, and one for the recorder. */
import type { Moving, Sheet } from '../motion/frames.ts';
import { Track } from '../motion/track.ts';
import type { Race, Span } from '../recorders/race.ts';

/** The pictures are this much slower than the race: seconds for one ms. */
const SLOW = 0.31;
/** The moment of the picture for a moment of the race. */
export const when = (ms: number): number => 0.5 + ms * SLOW;

export interface Bar { readonly kind: Span['what']; readonly whose: Span['hands']; readonly at: string; readonly moves: Moving; readonly says: string }
export interface Busy { readonly rows: readonly { readonly name: string; readonly bars: readonly Bar[] }[]; readonly done: number; readonly mark: Moving }

/** The strip is a chart: before anything moves it is complete, also with what appears at the very end. */
export const whole = (end: number): number => when(end) + 0.3;

/** `end` is the end of the time scale, in ms. */
export function busy({ spans, done }: Pick<Race, 'spans' | 'done'>, end: number, sheet: Sheet): Busy {
  const [all, long] = [whole(end), sheet.picture.seconds];
  const part = (ms: number) => `${Math.round((ms / end) * 10000) / 100}%`;
  const bars = (row: 'step' | 'recorder'): Bar[] => spans
    .filter(({ what }) => (what === 'note') === (row === 'recorder'))
    .map(({ what, hands, from, to }) => {
      const grows = new Track({ sx: 0 }).to(when(from), when(to) - when(from), { sx: 1 }, 'even').to(long - 0.3, 0.3, { o: 0 });
      return { kind: what, whose: hands, at: `left:${part(from)};width:${part(to - from)}`, moves: sheet.add(grows, all), says: `${from} to ${to} ms` };
    });
  const rows = [{ name: 'Step', bars: bars('step') }, { name: 'Recorder', bars: bars('recorder') }];
  const { 'data-m': nth, style } = sheet.add(new Track({ o: 0 }).to(when(done), 0.2, { o: 1 }).to(long - 0.3, 0.3, { o: 0 }), all);
  return { rows, done, mark: { 'data-m': nth, style: `right:${part(end - done)};${style}` } };
}
