/** One order that goes through every kind of flow. The Features page runs it, follows it, and shows what its recorders wrote. */
import { decide, flowChart, select } from 'footprintjs';
import { microtaskBatchDriver } from 'footprintjs/detach';
import { wait } from '../shapes/clock.ts';

/** How long the steps take that run side by side, in ms of the example clock. The picture has its bars from here. */
export const TAKES: Readonly<Record<string, number>> = { stock: 5, card: 15, address: 10, cup: 10, book: 5, lamp: 7 };

/** A bank that does not answer the first call. */
const shyBank = () => {
  let calls = 0;
  return async (amount: number) => {
    await wait(4);
    if ((calls += 1) === 1) throw Object.assign(new Error('the bank did not answer'), { code: 'ECONNRESET' });
    return `${amount} paid`;
  };
};

export function orderFlow() {
  const bank = shyBank();
  const pay = flowChart<{ amount: number; paid: string }>('Charge', async (scope) => {
    scope.paid = await bank(scope.amount);
  }, 'charge')
    .retry({ attempts: 3, backoffMs: 20 })
    .build();

  const mail = flowChart('Send a mail', () => wait(4), 'mail').build();

  const pack = (item: string) => flowChart<{ parcel: string }>('Pack', async (scope) => {
    await wait(TAKES[item]!);
    scope.parcel = `a ${item}`;
  }, 'pack').build();

  return flowChart<Order>('Order', (scope) => {
    scope.items = ['cup', 'book', 'lamp'];
    scope.total = 149;
    scope.gift = true;
  }, 'order')
    .addListOfFunction([
      { id: 'stock', name: 'Stock', fn: async (scope) => { await wait(TAKES['stock']!); scope.stock = 'on the shelf'; } },
      { id: 'card', name: 'Card', fn: async (scope) => { await wait(TAKES['card']!); scope.card = 'valid'; } },
      { id: 'address', name: 'Address', fn: async (scope) => { await wait(TAKES['address']!); scope.address = 'found'; } },
    ])
    .addSelectorFunction('Pick extras', (scope) => select(scope, [
      { when: { gift: { eq: true } }, then: 'wrap', label: 'It is a gift' },
      { when: { total: { gt: 100 } }, then: 'insure', label: 'Worth a lot' },
      { when: { total: { gt: 5000 } }, then: 'guard', label: 'Worth a fortune' },
    ]), 'extras')
      .addFunctionBranch('wrap', 'Gift wrap', (scope) => { scope.paper = 'red paper'; })
      .addFunctionBranch('insure', 'Insure', (scope) => { scope.cover = 'insured'; })
      .addFunctionBranch('guard', 'Guard', (scope) => { scope.cover = 'guarded'; })
      .end()
    .addParallelForEach<string>('Pack each', 'each', {
      items: (scope) => scope.items,
      branch: pack,
      maxBranches: 10,
      into: 'parcels',
    })
    .addFunction('Write a card', (scope) => {
      scope.draft = (scope.draft ?? 0) + 1;
      scope.score = [4, 9][scope.draft - 1]!; // a real app would ask a model here
    }, 'write')
    .addDeciderFunction('Good?', (scope) => decide(scope, [
      { when: { score: { gte: 8 } }, then: 'good', label: 'Good enough' },
    ], 'again'), 'check')
      .addFunctionBranch('good', 'Good', (scope) => { scope.note = 'ready'; })
      .addFunctionBranch('again', 'Again', () => {}, undefined, { loopTo: 'write' })
      .end()
    .addPausableFunction('Ask', {
      execute: (scope) => ({ question: `Pay ${scope.total}?` }),
      resume: (scope, answer) => { scope.answer = answer as string; },
    }, 'ask')
    .addSubFlowChartNext('pay', pay, 'Pay', {
      inputMapper: (scope) => ({ amount: scope.total }),
      outputMapper: (inside) => ({ paid: inside.paid }),
    })
    .addDeciderFunction('Shipping', (scope) => decide(scope, [
      { when: { total: { gt: 100 } }, then: 'express', label: 'Big order' },
    ], 'standard'), 'shipping')
      .addFunctionBranch('express', 'Express', (scope) => { scope.ship = 'by air'; })
      .addFunctionBranch('standard', 'Standard', (scope) => { scope.ship = 'by road'; })
      .setDefault('standard')
      .end()
    .addDetachAndForget('mail', mail, {
      driver: microtaskBatchDriver,
      inputMapper: (scope) => ({ about: scope.ship }),
    })
    .addStreamingFunction('Thank', async (scope, _stop, say) => {
      for (const word of ['Thank', 'you!']) say?.(word);
      scope.$emit('shop.thanked', { words: 2 });
    }, 'thank')
    .build();
}

interface Order {
  items: string[];
  total: number;
  gift: boolean;
  stock: string;
  card: string;
  address: string;
  paper: string;
  cover: string;
  parcels: { parcel: string }[];
  draft: number;
  score: number;
  note: string;
  answer: string;
  paid: string;
  ship: string;
}
