/** The live part: a press changes the basket, the library runs the chart again here, and the page shows its record. */
import { record, type Run } from '../order/record.ts';
import { view } from './view.ts';

export function live(root: HTMLElement, first: Run) {
  const goods = [...root.querySelectorAll<HTMLInputElement>('input[data-price]')];
  const board = root.querySelector<HTMLElement>('[data-board]')!;
  const said = root.querySelector<HTMLElement>('[data-said]')!;
  let run = first;
  let latest = 0;

  const show = (id: string) => {
    board.innerHTML = view(run, id);
  };
  const again = async () => {
    const mine = (latest += 1);
    const next = await record(goods.filter(({ checked }) => checked).map(({ dataset }) => Number(dataset['price'])));
    if (mine !== latest) return; // a later press has been answered already
    run = next;
    const last = run.steps.at(-1)!;
    show(last.id);
    said.textContent = `It ran ${run.steps.length} steps and arrives ${last.writes[0]![1]}.`;
  };
  for (const one of goods) one.addEventListener('change', () => void again());
  board.addEventListener('click', ({ target }) => {
    const id = (target as Element).closest<HTMLElement>('[data-step]')?.dataset['step'];
    if (!id) return;
    show(id);
    board.querySelector<HTMLElement>(`[data-step="${id}"]`)?.focus();
  });
}
