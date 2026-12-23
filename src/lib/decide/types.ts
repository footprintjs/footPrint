import type { RetryLoopDecision } from '../attempt/retryLoopTypes.js';

/**
 * decide/types -- Type definitions for the decide()/select() decision reasoning system.
 *
 * Two `when` formats in one API:
 * - Function: (s) => s.creditScore > 700   (auto-captures reads via temp recorder)
 * - Filter:   { creditScore: { gt: 700 } } (captures reads + operators + thresholds)
 */

// -- Filter Operators (Prisma naming, 8 operators) ---------------------------

/**
 * The checks that a rule can make. With several of them on one key, all must be true.
 *
 * Multiple operators on the same key are ANDed (e.g., { gt: 5, lt: 10 } means 5 < value < 10).
 */
export type FilterOps<V> = {
  /**
   * The same value.
   *
   * The same value as the threshold: `===`, plus `NaN` with `NaN`, and two Dates at the same time.
   */
  eq?: V;
  /** Not the same value as the threshold. */
  ne?: V;
  /**
   * Greater than. It compares two numbers, two bigints, two strings or two Dates, and nothing else.
   *
   * So do the other three ordered operators. Nothing is coerced, so a missing value (`null`, `undefined`) satisfies
   * none of them.
   */
  gt?: V;
  /** Greater than or equal (same rule as `gt`). */
  gte?: V;
  /** Less than (same rule as `gt`). */
  lt?: V;
  /** Less than or equal (same rule as `gt`). */
  lte?: V;
  /**
   * One of the values in this list.
   *
   * The same value (as `eq`) as one member of the array.
   */
  in?: V[];
  /**
   * None of the values in this list.
   *
   * The same value (as `eq`) as no member of the array.
   */
  notIn?: V[];
};

// -- WhereFilter (flat keys only, no nested v1) ------------------------------

export type WhereFilter<T extends object = Record<string, unknown>> = {
  [K in keyof T]?: FilterOps<T[K]>;
};

// -- Rule Definition ---------------------------------------------------------

export type WhenClause<T extends object = Record<string, unknown>> = ((s: T) => boolean) | WhereFilter<T>;

export interface DecideRule<T extends object = Record<string, unknown>> {
  /** What must be true for this rule: a filter such as `{ total: { gt: 100 } }`, or a function that returns `true` or `false`. */
  when: WhenClause<T>;
  /** The id of the branch that this rule picks. */
  then: string;
  /** This rule in your own words, such as "Good credit". The story shows it. */
  label?: string;
}

// -- Default Branch ----------------------------------------------------------

/**
 * The fallback branch of a `decide()` — taken when NO rule matched.
 *
 * Two forms, and the bare string is the original one:
 * - `'protected'` — just the branch id. Behaves exactly as it always has.
 * - `{ branch: 'protected', label: 'No rule fired — asset stays protected' }`
 *   — the branch id PLUS what that branch means.
 *
 * **Why the object form exists.** Every other branch of a decider is named by
 * the rule that chose it: the rule carries a `label`, and that label travels
 * out through `DecisionEvidence.rules[].label` for narratives, audits and
 * downstream harvesters. The default branch is chosen by no rule, so there is
 * no rule to carry its label — it is the one branch evidence could not name.
 * Declaring the label here puts the default's meaning beside the rules that it
 * competes with, and sends it out through the same evidence channel.
 *
 * @example
 * ```ts
 * decide(scope, rules, { branch: 'protected', label: 'Nothing matched — leave it protected' });
 * ```
 */
export type DefaultBranch =
  | string
  | {
      /** The branch id to fall back to. */
      readonly branch: string;
      /** What falling back to this branch MEANS. Lands on `DecisionEvidence.defaultLabel`. */
      readonly label?: string;
    };

// -- Symbol Brand (duck-type safety) -----------------------------------------

export const DECISION_RESULT = Symbol('footprint:decide:result');

// -- Decision Result (from decide()) ----------------------------------------

export interface DecisionResult {
  branch: string;
  [DECISION_RESULT]: true;
  evidence: DecisionEvidence;
}

// -- Selection Result (from select()) ----------------------------------------

export interface SelectionResult {
  branches: string[];
  [DECISION_RESULT]: true;
  evidence: SelectionEvidence;
}

// -- Evidence Types ----------------------------------------------------------

export interface FunctionRuleEvidence {
  type: 'function';
  ruleIndex: number;
  /** The branch ID this rule maps to. Self-describing — no index correlation needed. */
  branch: string;
  matched: boolean;
  label?: string;
  inputs: ReadInput[];
  /**
   * Error message if the `when` function threw during evaluation.
   * Present only when an exception occurred; `matched` is `false` in that case.
   * Surfaces the error for debugging rather than swallowing it silently.
   *
   * Under a redaction policy this is the placeholder when the stage read a selected value, its
   * args hold a selected key, or the entry `errors.matchError` is selected by name
   * (`RedactionRule · retainStageText`).
   */
  matchError?: string;
}

export interface FilterRuleEvidence {
  type: 'filter';
  ruleIndex: number;
  /** The branch ID this rule maps to. Self-describing — no index correlation needed. */
  branch: string;
  matched: boolean;
  label?: string;
  conditions: FilterCondition[];
  /**
   * Diagnostic when a filter throws or names an unknown operator. The rule does not match
   * and keeps no comparison rows, even when an earlier condition was valid.
   *
   * Under a redaction policy this is the placeholder when the stage read a selected value, its
   * args hold a selected key, or the entry `errors.matchError` is selected by name
   * (`RedactionRule · retainStageText`).
   */
  matchError?: string;
}

export type RuleEvidence = FunctionRuleEvidence | FilterRuleEvidence;

export interface ReadInput {
  key: string;
  valueSummary: string;
  redacted: boolean;
}

export interface FilterCondition {
  key: string;
  op: string;
  /**
   * The rule's threshold as written. Under a redaction policy it is a frozen copy read once, or the
   * placeholder, and then `thresholdRedacted` says so (`RedactionRule · serveThreshold`).
   */
  threshold: unknown;
  actualSummary: string;
  result: boolean;
  /** The ACTUAL value was masked: `actualSummary` is the placeholder. Says nothing about `threshold`. */
  redacted: boolean;
  /**
   * The threshold was masked, so `threshold` is a hole, not a value. Absent otherwise: the string `[REDACTED]`
   * can be a real threshold.
   */
  thresholdRedacted?: true;
}

export interface DecisionEvidence {
  /** Explicit logical-loop link recorded by addRetryLoop; no key, raw error or provider payload. */
  retryLoop?: RetryLoopDecision;
  rules: RuleEvidence[];
  /** The branch selected. Equals `default` when no rule matched. */
  chosen: string;
  /** The fallback branch passed as defaultBranch. Always set. */
  default: string;
  /**
   * What the DEFAULT branch means — present only when the caller declared it
   * via the object form of {@link DefaultBranch}.
   *
   * The default branch is chosen by no rule, so no `rules[].label` describes
   * it: it is the one branch evidence cannot otherwise name. This field is that
   * name, and it is recorded on EVERY decision — the run where a rule won as
   * well as the run that fell through — so a consumer harvesting meanings sees
   * the same set of branch meanings regardless of which way the data went.
   */
  defaultLabel?: string;
}

export interface SelectionEvidence {
  rules: RuleEvidence[];
  selected: string[];
}
