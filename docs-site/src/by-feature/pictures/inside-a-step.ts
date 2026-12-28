/** Two steps and the state between them: what each step writes, changes and deletes is seen on the sheet in the same moment. */
import { FlowChartExecutor } from 'footprintjs';
import { stateAt } from 'foottrace';
import { sure } from '../../kinds/tape.ts';
import { Scene, stay, under } from '../../motion/iso.ts';
import { note } from '../../motion/note.ts';
import { WORLDS } from '../../shapes/worlds.ts';
import { asCode } from '../samples/as-code.ts';
import { chart } from '../samples/inside-a-step.ts';
import type { Seen } from '../pictures.ts';

export async function draw(): Promise<Seen> {
  const executor = new FlowChartExecutor(chart);
  await executor.run({ input: { basket: ['cup', 'book'] } });
  const snapshot = executor.getSnapshot();
  const [taken, gifted] = [0, 1].map((step) => stateAt(snapshot, step).state as { items: string[]; note?: string; total?: number });
  sure('inside-a-step', snapshot.commitLog.length === 2 && Boolean(taken!.note) && gifted!.note === undefined && gifted!.items.length === 3 && gifted!.total === 3);

  const s = new Scene(WORLDS.steps);
  const [a, b] = [under(-118, 14), under(12, 89)];
  s.way([[[a[0] - 110, a[1]], [b[0] + 120, b[1]]]]);
  const [take, gift] = [s.block(a, 'Take the order', { w: 124 }), s.block(b, 'Add a gift', { w: 104 })];
  const [, first, second] = s.walk([[a[0] - 110, a[1]], stay(take, 1.3), stay(gift, 3.1), [b[0] + 120, b[1]]], 0.1);
  const [adds, deletes, reads] = [second! + 0.2, second! + 1.15, second! + 2.1];
  s.sign(take, 'writes', first! + 0.1, first! + 1.3);
  ([['adds', adds], ['deletes', deletes], ['reads', reads]] as const).forEach(([word, at]) => s.sign(gift, word, at, at + 0.75));
  note(s, [-62, -128], [
    [{ text: `items: ${asCode(taken!.items)}`, from: first! + 0.3, to: adds + 0.1 }, { text: `items: ${asCode(gifted!.items)}`, from: adds + 0.15 }],
    { text: `note: ${asCode(taken!.note)}`, from: first! + 0.8, struck: deletes + 0.1, to: deletes + 0.6 },
    { text: `total: ${gifted!.total}`, from: reads + 0.2 },
  ], { wide: 254, title: 'The state' });
  return { picture: s.done(1.6), still: reads + 0.9 };
}
