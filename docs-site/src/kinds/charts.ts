/**
 * One small, real chart for each kind of flow. The site runs them while it is built, and shows this code beside the
 * picture of the run. What is between two `#region` marks is what the reader sees.
 */
import { decide, flowChart, select } from 'footprintjs';
import { wait } from './clock.ts';

// #region steps
interface Order { total: number; tier: string; arrives: string }

export const steps = flowChart<Order>('Add up', (scope) => {
  const { prices } = scope.$getArgs<{ prices: number[] }>();
  scope.total = prices.reduce((sum, price) => sum + price, 0);
}, 'add')
  .addFunction('Set tier', (scope) => {
    scope.tier = scope.total > 100 ? 'premium' : 'standard';
  }, 'tier')
  .addFunction('Promise a day', (scope) => {
    scope.arrives = scope.tier === 'premium' ? 'tomorrow' : 'in 5 days';
  }, 'day')
  .build();
// #endregion

// #region fork
interface Shipping { tier: string; ship: string }

export const fork = flowChart<Shipping>('Set tier', (scope) => {
  const { total } = scope.$getArgs<{ total: number }>();
  scope.tier = total > 100 ? 'premium' : 'standard';
}, 'tier')
  .addDeciderFunction('Pick shipping', (scope) => decide(scope, [
    { when: { tier: { eq: 'premium' } }, then: 'express', label: 'Premium' },
  ], 'standard'), 'pick')
    .addFunctionBranch('express', 'Express', (scope) => {
      scope.ship = 'by air';
    })
    .addFunctionBranch('standard', 'Standard', (scope) => {
      scope.ship = 'by road';
    })
    .setDefault('standard')
    .end()
  .build();
// #endregion

// #region several
interface Extras {
  gift: boolean;
  value: number;
  frozen: boolean;
  done: string;
}

export const several = flowChart<Extras>('Read the order', (scope) => {
  scope.gift = true;
  scope.value = 900;
  scope.frozen = false;
}, 'read')
  .addSelectorFunction('Pick extras', (scope) => select(scope, [
    { when: { gift: { eq: true } }, then: 'wrap', label: 'It is a gift' },
    { when: { value: { gt: 500 } }, then: 'insure', label: 'Worth a lot' },
    { when: { frozen: { eq: true } }, then: 'cool', label: 'Stay cold' },
  ]), 'extras')
    .addFunctionBranch('wrap', 'Gift wrap', (scope) => {
      scope.done = 'wrapped';
    })
    .addFunctionBranch('insure', 'Insure', (scope) => {
      scope.done = 'insured';
    })
    .addFunctionBranch('cool', 'Cold box', (scope) => {
      scope.done = 'cooled';
    })
    .end()
  .build();
// #endregion

// #region together
interface Checks {
  order: string;
  stock: string;
  card: string;
  address: string;
}

export const together = flowChart<Checks>('Order comes in', (scope) => {
  scope.order = 'new';
}, 'order')
  .addListOfFunction([
    { id: 'stock', name: 'Stock', fn: async (scope) => {
      await wait(20); // your real work
      scope.stock = 'on the shelf';
    } },
    { id: 'card', name: 'Card', fn: async (scope) => {
      await wait(60);
      scope.card = 'valid';
    } },
    { id: 'address', name: 'Address', fn: async (scope) => {
      await wait(40);
      scope.address = 'found';
    } },
  ])
  .addFunction('Confirm', (scope) => {
    scope.order = 'confirmed';
  }, 'confirm')
  .build();
// #endregion

// #region each
interface Parcel { label: string }
interface Basket { items: string[]; labels: Parcel[]; sent: string }

export const each = flowChart<Basket>('Open the basket', (scope) => {
  scope.items = ['cup', 'book', 'lamp'];
}, 'open')
  .addParallelForEach<string>('Pack each item', 'pack', {
    items: (scope) => scope.items,
    branch: (item, n) => flowChart<Parcel>('Label it', async (scope) => {
      await wait([40, 15, 25][n]!); // your real work
      scope.label = `${item} ${n + 1}`;
    }, 'label').build(),
    maxBranches: 10,
    into: 'labels',
  })
  .addFunction('Hand over', (scope) => {
    scope.sent = `${scope.labels.length} parcels`;
  }, 'send')
  .build();
// #endregion

// #region loop
interface Reply { round: number; score: number }
const SCORES = [4, 7, 9]; // a real app would ask a model or a test here

export const loop = flowChart<Reply>('Write a draft', (scope) => {
  scope.round = (scope.round ?? 0) + 1;
}, 'draft')
  .addFunction('Check it', (scope) => {
    scope.score = SCORES[scope.round - 1]!;
    if (scope.score >= 8) scope.$break();
  }, 'check')
  .loopTo('draft')
  .build();
// #endregion

// #region again
interface Payment { amount: number; paid: boolean }

export const again = (bank: (amount: number) => Promise<boolean>) =>
  flowChart<Payment>('Add up', (scope) => {
    scope.amount = 149;
  }, 'add')
    .addFunction('Charge the card', async (scope) => {
      scope.paid = await bank(scope.amount);
    }, 'charge')
    .retry({ attempts: 3, backoffMs: (attempt) => 20 * attempt })
    .build();
// #endregion

// #region ask
interface Refund { amount: number; approved: boolean; refund: string }

export const ask = flowChart<Refund>('Read the claim', (scope) => {
  scope.amount = 299;
}, 'claim')
  .addPausableFunction('Ask a person', {
    execute: (scope) => ({ question: `Refund ${scope.amount}?` }),
    resume: (scope, answer) => {
      scope.approved = (answer as { approved: boolean }).approved;
    },
  }, 'person')
  .addFunction('Pay it back', (scope) => {
    scope.refund = scope.approved ? 'sent' : 'refused';
  }, 'pay')
  .build();
// #endregion

// #region inside
interface Pay { amount: number; card: string; paid: string }
interface Sale { total: number; paid: string; parcel: string }

const pay = flowChart<Pay>('Check the card', (scope) => {
  scope.card = 'valid';
}, 'check')
  .addFunction('Charge it', (scope) => {
    scope.paid = `${scope.amount} paid`;
  }, 'charge')
  .build();

export const inside = flowChart<Sale>('Add up', (scope) => {
  scope.total = 149;
}, 'add')
  .addSubFlowChartNext('pay', pay, 'Pay', {
    inputMapper: (parent) => ({ amount: parent.total }),
    outputMapper: (child) => ({ paid: child.paid }),
  })
  .addFunction('Send it', (scope) => {
    scope.parcel = 'on its way';
  }, 'send')
  .build();
// #endregion

// #region stream
interface Chat { question: string; answer: string }
// a real app would get its words from a model
const WORDS = ['Your ', 'parcel ', 'comes ', 'tomorrow.'];

export const stream = flowChart<Chat>('Read the question', (scope) => {
  scope.question = 'When does it arrive?';
}, 'question')
  .addStreamingFunction('Answer', async (scope, _stop, say) => {
    for (const word of WORDS) say?.(word);
    scope.answer = WORDS.join('');
  }, 'answer')
  .build();
// #endregion

// #region aside
import { microtaskBatchDriver } from 'footprintjs/detach';

interface Done { order: string; thanks: string }

const mail = flowChart('Send a mail', async () => {
  await wait(40); // your real work
}, 'mail').build();

export const aside = flowChart<Done>('Take the order', (scope) => {
  scope.order = 'taken';
}, 'take')
  .addDetachAndForget('mail', mail, {
    driver: microtaskBatchDriver,
    inputMapper: (scope) => ({ about: scope.order }),
  })
  .addFunction('Say thanks', (scope) => {
    scope.thanks = 'said';
  }, 'thanks')
  .build();
// #endregion
