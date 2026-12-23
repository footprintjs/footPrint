/** The recorded runs that the tests of the film use. */

// The shape `record()` gives, by hand. The site build makes the real ones and puts them through `agrees`.
const step = (id, name, writes = [], reads = [], state = writes) => ({
  id,
  stage: id.split('#')[0],
  name,
  reads,
  writes,
  says: [`Ran ${name}.`],
  state,
});
export const run = ({ express = true, total = '149' } = {}) => {
  const [tier, ship, arrives] = express ? ['premium', 'express', 'tomorrow'] : ['standard', 'standard', 'in 5 days'];
  const [took, branch] = express ? ['Express', 'express#4'] : ['Standard', 'standard#4'];
  return {
    prices: [99, 50],
    steps: [
      step('add#0', 'Add up', [['total', total]]),
      step(
        'tier#1',
        'Set tier',
        [['tier', tier]],
        [['total', total]],
        [
          ['total', total],
          ['tier', tier],
        ],
      ),
      step('note#2', 'Write note', [['note', 'Thank you!']]),
      step('pick#3', 'Pick shipping', [], [['tier', tier]]),
      step(branch, took, [['ship', ship]]),
      step('day#5', 'Promise a day', [['arrives', arrives]], [['ship', ship]]),
    ],
    fork: { id: 'pick#3', took, rule: 'Premium order', key: 'tier', value: tier, matched: express },
    why: [
      { from: 'day#5', to: branch, kind: 'data', key: 'ship' },
      { from: branch, to: 'pick#3', kind: 'control', key: express ? 'Premium order' : '' },
      { from: 'pick#3', to: 'tier#1', kind: 'data', key: 'tier' },
      { from: 'tier#1', to: 'add#0', kind: 'data', key: 'total' },
    ],
    gaps: [{ id: 'add#0', used: 'args' }],
  };
};
/** The two runs of the home page film: the same order, before and after the fix. */
export const runs = ({ total = '100', before = {}, after = {} } = {}) => ({
  before: run({ express: false, total, ...before }),
  after: run({ total, ...after }),
});
