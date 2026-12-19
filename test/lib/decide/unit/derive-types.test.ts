/** Type-check the stage author's contract without executing a stage or importing a writer candidate. */
import { expect, it } from 'vitest';

import { type DerivedRule, type TypedScope, derive, flowChart, ref } from '../../../../src/index.js';

interface Checkout {
  readonly wait?: number;
  limit: number | null;
  late?: boolean | null;
  readonly sealed: boolean | null;
  notNullable?: boolean;
  message: string;
}

const compare: DerivedRule<Checkout> = { wait: { gt: ref('limit') } };
const stage = (s: TypedScope<Checkout>) => derive(s, 'late', compare);

it('accepts a typed stage and rejects a non-native runtime', () => {
  expect(() => flowChart<Checkout>('Compare', stage, 'compare').build()).not.toThrow();
  expect(() => stage({} as TypedScope<Checkout>)).toThrow(/live native stage/);
});

// These calls exercise only TypeScript, never the runtime.
export function typeChecks(s: TypedScope<Checkout>, dynamic: TypedScope) {
  derive(dynamic, 'late', { wait: { gt: ref('limit') } });
  derive(s, 'late', { wait: { gt: ref('limit') } });
  derive(s, 'late', { limit: { gte: 0 } });
  // @ts-expect-error missing comparison
  derive(s, 'late', {});
  // @ts-expect-error multiple inputs
  derive(s, 'late', { wait: { gt: 1 }, limit: { lt: 1 } });
  // @ts-expect-error multiple operators
  derive(s, 'late', { wait: { gt: 0, lt: 1 } });
  // @ts-expect-error unknown input
  derive(s, 'late', { elapsed: { gt: 0 } });
  // @ts-expect-error input is not a number
  derive(s, 'late', { message: { gt: 0 } });
  // @ts-expect-error threshold is not a numeric key
  derive(s, 'late', { wait: { gt: ref('message') } });
  // @ts-expect-error unsupported operator
  derive(s, 'late', { wait: { eq: 0 } });
  // @ts-expect-error unknown output
  derive(s, 'status', compare);
  // @ts-expect-error output cannot hold null
  derive(s, 'notNullable', compare);
  // @ts-expect-error readonly output
  derive(s, 'sealed', compare);
}
