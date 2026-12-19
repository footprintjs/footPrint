import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { derive, ref } from '../../../index.ts';
import { evaluateFilter } from '../../filter/evaluator.ts';

const native = vi.hoisted(() => vi.fn());
vi.mock('../../scope/derivation.ts', () => ({ applyDerivation: native }));

function evaluate(rule, actual, threshold) {
  const scope = {};
  native.mockClear();
  expect(derive(scope, 'timedOut', rule)).toBeUndefined();
  expect(native).toHaveBeenCalledTimes(1);
  const [target, output, left, op, right, compare] = native.mock.calls[0];
  expect(target).toBe(scope);
  expect(output).toBe('timedOut');
  expect(left).toBe('wait');
  expect(op).toBe(Object.keys(rule.wait)[0]);
  expect(right).toBe(typeof rule.wait[op] === 'number' ? rule.wait[op] : 'limit');
  return compare(actual, threshold);
}

describe('flat comparison rules', () => {
  it('accepts a finite literal, and a reference reused across multiple evaluations', () => {
    const limit = ref('limit');
    expect(evaluate({ wait: { gt: 750 } }, 805, 750)).toBe(true);
    expect(evaluate({ wait: { gt: limit } }, 750, 750)).toBe(false);
    expect(evaluate({ wait: { gte: limit } }, 750, 750)).toBe(true);
  });

  it('accepts frozen null-prototype rules with data descriptors', () => {
    const wait = Object.freeze(Object.assign(Object.create(null), { lt: 0 }));
    expect(evaluate(Object.freeze(Object.assign(Object.create(null), { wait })), -1, 0)).toBe(true);
  });

  it('accepts the same input twice', () => {
    derive({}, 'same', { wait: { lte: ref('wait') } });
    expect(native).toHaveBeenLastCalledWith({}, 'same', 'wait', 'lte', 'wait', expect.any(Function));
  });

  it('shares ordered filter semantics for all finite numbers', () => {
    const number = fc.double({ noNaN: true, noDefaultInfinity: true });
    fc.assert(
      fc.property(number, number, fc.constantFrom('gt', 'gte', 'lt', 'lte'), (a, b, op) => {
        const expected = evaluateFilter(
          () => a,
          () => false,
          { wait: { [op]: b } },
        );
        expect(evaluate({ wait: { [op]: ref('limit') } }, a, b)).toBe(expected.matched);
      }),
      { seed: 1277 },
    );
  });

  it('does not coerce or confuse a missing or unusable operand with false', () => {
    const valueOf = vi.fn(() => 1);
    for (const bad of [null, undefined, '750', false, NaN, Infinity, -Infinity, 1n, { valueOf }]) {
      const rule = { wait: { lt: ref('limit') } };
      expect(evaluate(rule, bad, 1)).toBeNull();
      expect(evaluate(rule, 1, bad)).toBeNull();
      expect(evaluate(rule, bad, bad)).toBeNull();
    }
    expect(valueOf).not.toHaveBeenCalled();
  });

  it('rejects malformed rules, forged references, paths and output aliases before touching the runtime', () => {
    const getter = vi.fn(() => 750);
    const accessor = Object.defineProperty({}, 'gt', { get: getter, enumerable: true });
    const hidden = Object.defineProperty({}, 'gt', { value: 750 });
    const proxy = new Proxy({}, { get: getter });
    const prototype = Object.create({ gt: 0 });
    const named = ref('limit');
    native.mockClear();
    for (const rule of [
      undefined,
      null,
      'gt',
      [],
      {},
      { wait: {} },
      { wait: null },
      { wait: { gt: 1 }, limit: { lt: 3 } },
      { wait: { gt: 1, lt: 3 } },
      { wait: { gt: 1, [Symbol()]: 2 } },
      { wait: { gle: 1 } },
      { wait: { eq: 1 } },
      { wait: { constructor: 1 } },
      { wait: accessor },
      { wait: hidden },
      { wait: prototype },
      { wait: { gt: 'limit' } },
      { wait: { gt: () => 2 } },
      { wait: { gt: Infinity } },
      { wait: { gt: NaN } },
      { wait: { gt: { key: 'limit' } } },
      { wait: { gt: { ...named } } },
      { wait: { gt: new Proxy(named, {}) } },
      { timedOut: { gt: 1 } },
      { wait: { gt: ref('timedOut') } },
    ]) {
      expect(() => derive(proxy, 'timedOut', rule)).toThrow(TypeError);
    }
    for (const key of ['', 'a.b', 'a\u001fb', 'constructor', '__proto__', 'then', '$getValue', 'x'.repeat(1025)]) {
      expect(() => ref(key)).toThrow(TypeError);
      expect(() => derive(proxy, 'timedOut', { [key]: { gt: 1 } })).toThrow(TypeError);
      expect(() => derive(proxy, key, { wait: { gte: 1 } })).toThrow(TypeError);
    }
    expect(native).not.toHaveBeenCalled();
    expect(getter).not.toHaveBeenCalled();
  });

  it('does not convert an exception during a read into a successful check', () => {
    const failure = new Error('failed read');
    native.mockImplementationOnce(() => {
      throw failure;
    });
    expect(() => derive({}, 'timedOut', { wait: { gt: 750 } })).toThrow(failure);
  });
});
