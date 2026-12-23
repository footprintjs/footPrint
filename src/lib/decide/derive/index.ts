import { type OrderedOperator, numericCondition } from '../../filter/evaluator.js';
import type { NumericReference } from '../../filter/reference.js';
import type { TypedScope } from '../../reactive/types.js';
import { applyDerivation } from '../../scope/derivation.js';
import { parseRule } from './rule.js';

export { ref } from './rule.js';

// A typed chart requires numeric inputs. A dynamic Record<string, unknown> is checked at run time.
type NumericField<Value, K> = [NonNullable<Value>] extends [never]
  ? never
  : NonNullable<Value> extends number
  ? K
  : never;
type NumericKeys<S> = Extract<
  {
    [K in keyof S]-?: unknown extends S[K] ? (string extends K ? K : never) : NumericField<S[K], K>;
  }[keyof S],
  string
>;

// Compare property modifiers as well as value types. A readonly output cannot be staged.
type IfDifferent<X, Y, K> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? never : K;
type Writable<S, K extends keyof S> = IfDifferent<Pick<S, K>, Readonly<Pick<S, K>>, K>;
type Destination<S> = Extract<
  {
    [K in keyof S]-?: boolean | null extends S[K] ? Writable<S, K> : never;
  }[keyof S],
  string
>;

type OneOf<Names extends string, Value> = {
  [K in Names]: Record<K, Value> & Partial<Record<Exclude<Names, K>, never>>;
}[Names];

/** One ordered comparison. Both operands belong to the same stage scope. */
export type DerivedRule<S extends object> = OneOf<
  NumericKeys<S>,
  OneOf<OrderedOperator, number | NumericReference<NumericKeys<S>>>
>;

/**
 * Compares two numbers, and writes the answer under a key. The record keeps what the answer came from.
 *
 * Stage the result of one numeric comparison. A missing or unusable operand stages null,
 * so a loop cannot reuse an earlier answer. Route true and false explicitly in decide()
 * and use an investigation branch as the fallback.
 *
 * @param scope - The scope of the step.
 * @param destination - The key for the answer: `true`, `false`, or `null` when a number is missing.
 * @param rule - The comparison, such as `{ queuedMs: { gt: 100 } }`.
 * @example
 * ```ts
 * derive(scope, 'timedOut', { queuedMs: { gt: ref('waitLimitMs') } });
 * ```
 * @category Decision Branching
 */
export function derive<S extends object>(
  scope: TypedScope<S>,
  destination: Destination<S>,
  rule: DerivedRule<S>,
): void {
  const { output, left, op, right } = parseRule(destination, rule);
  applyDerivation(scope, output, left, op, right, (actual, threshold) => numericCondition(op, actual, threshold));
}
