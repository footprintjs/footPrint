/**
 * A decider that returns an id naming no branch runs the `setDefault()` branch. The story, the event and the
 * control edge must say that, and must not present the matched rule as the reason for the branch that ran.
 */
import * as fc from 'fast-check';
import { causalChain, findLastWriter, formatCausalChain, keysReadFromExecutionTree } from 'foottrace';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FlowDecisionEvent, NarrativeFormatter, RedactionPolicy } from '../../../../src/index.js';
import { decide, disableDevMode, enableDevMode, flowChart, FlowChartExecutor } from '../../../../src/index.js';
import { NarrativeFlowRecorder } from '../../../../src/lib/engine/narrative/NarrativeFlowRecorder.js';
import { controlDepRecorder } from '../../../../src/trace.js';

type Loose = Record<string, any>;
type Decider = (scope: Loose) => any;

const goodCredit = (then: string) => ({ when: { score: { gte: 700 } }, then, label: 'Good credit' });

function loanChart(decider: Decider, description?: string, seed: Loose = {}) {
  const start = (scope: Loose) => {
    Object.assign(scope, { score: 800, ...seed });
  };
  return flowChart<Loose>('Seed', start as never, 'seed')
    .addDeciderFunction('Route', decider as never, 'route', description)
    .addFunctionBranch('approve', 'Approve loan', (scope: Loose) => {
      scope.result = 'approved';
    })
    .addFunctionBranch('reject', 'Reject loan', (scope: Loose) => {
      scope.result = 'rejected';
    })
    .setDefault('reject')
    .end()
    .build();
}

async function tell(
  chart: ReturnType<typeof loanChart>,
  setup: (executor: FlowChartExecutor) => void = () => undefined,
  input?: Loose,
) {
  const executor = new FlowChartExecutor(chart);
  const events: FlowDecisionEvent[] = [];
  const control = controlDepRecorder({ id: 'control' });
  const plain = new NarrativeFlowRecorder();
  executor.enableNarrative();
  executor.attachCombinedRecorder(control);
  executor.attachFlowRecorder({
    id: 'events',
    onDecision: (event) => {
      events.push(event);
    },
  });
  executor.attachFlowRecorder(plain);
  setup(executor);
  await executor.run(input ? { input } : undefined);
  const snapshot = executor.getSnapshot();
  const log = snapshot.commitLog!;
  const writer = findLastWriter(log, 'result');
  const chain = writer
    ? formatCausalChain(
        causalChain(log, writer.runtimeStageId, keysReadFromExecutionTree(snapshot.executionTree as never).lookup, {
          controlDeps: control.asLookup(),
        })!,
      )
    : '';
  return {
    result: (snapshot.sharedState as Loose).result,
    condition: executor
      .getNarrativeEntries()
      .filter((entry) => entry.type === 'condition')
      .map((entry) => entry.text),
    sentences: plain.getSentences(),
    event: events[0],
    record: control.getDecisions()[0],
    chain,
    tree: JSON.stringify(snapshot.executionTree),
  };
}

afterEach(() => {
  disableDevMode();
  vi.restoreAllMocks();
});

describe('a decide() id that names no branch', () => {
  it('does not credit the matched rule with the default branch', async () => {
    const told = await tell(loanChart((scope) => decide(scope, [goodCredit('aprove')], 'reject')));

    expect(told.result).toBe('rejected');
    expect(told.condition).toEqual([
      '[Condition]: It evaluated Rule 0 "Good credit": score 800 gte 700 ✓, and chose "aprove", which names no ' +
        "branch, so the chart's default path ran: Reject loan.",
    ]);
    expect(told.event).toMatchObject({ chosen: 'Reject loan', fellBack: true, returned: 'aprove' });
    expect(told.record).toMatchObject({ chosen: 'Reject loan', fellBack: true, returned: 'aprove' });
    expect(told.record).not.toHaveProperty('ruleLabel');
    expect(told.chain).toContain('← [control: default path: returned "aprove", which names no branch]');
    expect(told.chain).not.toContain('Good credit');
  });

  it('says the same for a function rule', async () => {
    const told = await tell(
      loanChart((scope) =>
        decide(scope, [{ when: (s: Loose) => s.score > 700, then: 'aprove', label: 'Good credit' }], 'reject'),
      ),
    );

    expect(told.condition).toEqual([
      '[Condition]: It examined "Good credit": score=800, and chose "aprove", which names no branch, ' +
        "so the chart's default path ran: Reject loan.",
    ]);
  });

  it('says it when no rule matched and the default given to decide() names nothing', async () => {
    const rule = { when: { score: { lt: 1 } }, then: 'approve' };
    const bare = await tell(loanChart((scope) => decide(scope, [rule], 'rejct')));
    const labelled = await tell(
      loanChart((scope) => decide(scope, [rule], { branch: 'rejct', label: 'Manual review' })),
    );

    expect(bare.condition).toEqual([
      '[Condition]: No rules matched, and its default is "rejct", which names no branch, ' +
        "so the chart's default path ran: Reject loan.",
    ]);
    expect(labelled.condition[0]).toContain('its default "Manual review" is "rejct", which names no branch');
    // The label describes the branch that does not exist, not the one that ran.
    expect(labelled.record).not.toHaveProperty('defaultLabel');
    expect(labelled.record).toMatchObject({ fellBack: true, returned: 'rejct' });
  });
});

describe('a JavaScript caller that gives decide() no usable id', () => {
  const never = { when: { score: { lt: 1 } }, then: 'approve' };
  const cases: [string, Decider, string][] = [
    ['no default, and no rule matched', (scope) => (decide as any)(scope, [never]), 'undefined'],
    ['a rule with no then', (scope) => (decide as any)(scope, [{ when: () => true }], 'reject'), 'undefined'],
    ['a null then', (scope) => (decide as any)(scope, [goodCredit(null as never)], 'reject'), 'null'],
    ['a default object with no branch', (scope) => (decide as any)(scope, [], { label: 'None' }), 'undefined'],
    ['a number', (scope) => (decide as any)(scope, [goodCredit(7 as never)], 'reject'), '7'],
    ['an object with no toString', (scope) => (decide as any)(scope, [goodCredit(Object.create(null))], 'x'), ''],
  ];

  it.each(cases)('still runs the default branch, and returned is text: %s', async (_name, decider, text) => {
    for (const policy of [undefined, { keys: ['ssn'] }]) {
      const told = await tell(loanChart(decider), (executor) => policy && executor.setRedactionPolicy(policy));

      expect(told.result).toBe('rejected');
      expect(told.event.fellBack).toBe(true);
      expect(typeof told.event.returned).toBe('string');
      if (text) expect(told.event.returned).toBe(text);
      expect(told.condition[0]).toContain("so the chart's default path ran: Reject loan.");
    }
  });
});

describe('a plain function whose value names no branch', () => {
  it('names the returned value in both narratives and on the control edge', async () => {
    const told = await tell(loanChart(() => 'other', 'checks the credit score'));
    const sentence =
      'It checks the credit score and returned "other", which names no branch, ' +
      "so the chart's default path ran: Reject loan.";

    expect(told.condition).toEqual([`[Condition]: ${sentence}`]);
    expect(told.sentences).toContain(sentence);
    expect(told.event).toMatchObject({ fellBack: true, returned: 'other' });
    expect(told.chain).toContain('[control: default path: returned "other", which names no branch]');
  });

  it('cuts a long value before any recorder keeps it', async () => {
    const told = await tell(loanChart(() => 'x'.repeat(500)));

    expect(told.event.returned).toBe(`${'x'.repeat(77)}...`);
    expect(told.condition[0]).toContain(`"${'x'.repeat(77)}..."`);
    expect(told.condition[0].length).toBeLessThan(220);
    expect(told.chain).not.toContain('x'.repeat(100));
  });

  const SECRET = '078-05-1120';
  const withSecret = (executor: FlowChartExecutor, policy: RedactionPolicy) => executor.setRedactionPolicy(policy);
  it.each<[string, RedactionPolicy, Decider, Loose | undefined]>([
    ['a selected key the stage read', { keys: ['ssn'] }, (scope) => scope.ssn, undefined],
    ['selected args', { keys: ['ssn'] }, (scope) => scope.$getArgs().ssn, { ssn: SECRET }],
    ['its own name, by state rule', { keys: ['returnedBranch'] }, () => SECRET, undefined],
    ['its own name, by diagnostics only', { diagnostics: { keys: ['logs.returnedBranch'] } }, () => SECRET, undefined],
  ])('masks the value on every surface it adds: %s', async (_name, policy, decider, input) => {
    const told = await tell(
      loanChart(decider, undefined, input ? {} : { ssn: SECRET }),
      (e) => withSecret(e, policy),
      input,
    );

    expect(told.condition).toEqual([
      '[Condition]: A decision was made and returned [REDACTED], which names no branch, ' +
        "so the chart's default path ran: Reject loan.",
    ]);
    expect(told.event).toMatchObject({ fellBack: true, returned: '[REDACTED]' });
    expect(told.chain).toContain('[control: default path: returned [REDACTED], which names no branch]');
    expect(JSON.stringify([told.event, told.record, told.sentences, told.chain])).not.toContain(SECRET);
    expect(told.tree).toContain("Returned '[REDACTED]' (no match)");
    expect(told.tree).toContain('returned branchId: [REDACTED]');
    expect(told.tree).not.toContain(`'${SECRET}'`);
    expect(told.tree).not.toContain(`branchId: ${SECRET}`);
  });

  it('keeps a value nothing selects, in a run with a policy', async () => {
    const told = await tell(
      loanChart(() => 'other'),
      (e) => withSecret(e, { keys: ['ssn'] }),
    );

    expect(told.event.returned).toBe('other');
  });

  it.each<[string, Decider]>([
    ['the then of a rule', (scope) => decide(scope, [goodCredit(scope.ssn)], 'reject')],
    ['the default', (scope) => decide(scope, [], scope.ssn)],
  ])('masks a decide() id built from a selected value, outside the evidence: %s', async (_name, decider) => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const told = await tell(loanChart(decider, undefined, { ssn: SECRET }), (e) => withSecret(e, { keys: ['ssn'] }));

    expect(told.condition[0]).toContain('[REDACTED], which names no branch');
    expect(told.event.returned).toBe('[REDACTED]');
    expect(told.record.returned).toBe('[REDACTED]');
    expect(JSON.stringify([told.condition, told.sentences, told.chain])).not.toContain(SECRET);
    expect(told.tree).not.toContain(`'${SECRET}'`);
    const warnings = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('names no branch'));
    expect(warnings).toEqual([expect.stringContaining('decide() chose [REDACTED], which names no branch')]);
  });

  it('keeps a decide() id under a policy when the stage read nothing selected', async () => {
    const told = await tell(
      loanChart((scope) => decide(scope, [goodCredit('aprove')], 'reject')),
      (executor) => executor.setRedactionPolicy({ keys: ['ssn'] }),
    );

    expect(told.event.returned).toBe('aprove');
  });
});

describe('a decision that found its branch', () => {
  it.each([
    ['a rule', (scope: Loose) => decide(scope, [goodCredit('approve')], 'reject')],
    ['the default of decide()', (scope: Loose) => decide(scope, [], 'reject')],
    ['a plain function', () => 'approve'],
    ["the id 'default' itself", () => 'default'],
  ])('carries no fallback field: %s', async (_name, decider) => {
    const told = await tell(loanChart(decider));

    for (const value of [told.event, told.record]) {
      expect(value).not.toHaveProperty('fellBack');
      expect(value).not.toHaveProperty('returned');
    }
    expect(told.condition[0]).not.toContain('names no branch');
    expect(told.chain).not.toContain('default path');
  });

  it('keeps the rule as the reason', async () => {
    const told = await tell(loanChart((scope) => decide(scope, [goodCredit('approve')], 'reject')));

    expect(told.condition).toEqual([
      '[Condition]: It evaluated Rule 0 "Good credit": score 800 gte 700 ✓, and chose Approve loan.',
    ]);
    expect(told.chain).toContain('← [control: Good credit]');
  });
});

it('reports a fallback exactly when the returned id names no branch', async () => {
  const ids = fc.oneof(fc.constantFrom('approve', 'reject', 'default'), fc.string({ maxLength: 12 }));
  await fc.assert(
    fc.asyncProperty(ids, fc.boolean(), async (id, byRule) => {
      const told = await tell(loanChart((scope) => (byRule ? decide(scope, [goodCredit(id)], 'reject') : id)));
      const known = ['approve', 'reject', 'default'].includes(id);

      expect(told.event.fellBack === true).toBe(!known);
      expect(told.record.fellBack === true).toBe(!known);
      expect(told.condition[0].includes('and chose Reject loan')).toBe(byRule && known && id !== 'approve');
      if (!known) expect(told.event.returned).toBe(id);
    }),
    { numRuns: 60 },
  );
});

it('reports it for a decider inside a mounted subflow', async () => {
  const chart = flowChart<Loose>('Start', () => undefined, 'start')
    .addSubFlowChartNext(
      'loan',
      loanChart((scope) => decide(scope, [goodCredit('aprove')], 'reject')),
      'Loan',
    )
    .build();
  const told = await tell(chart as never);

  expect(told.event).toMatchObject({ chosen: 'loan/Reject loan', fellBack: true, returned: 'aprove' });
  expect(told.record).toMatchObject({ fellBack: true });
});

it('hands the fallback to a custom renderer', async () => {
  const seen: Loose[] = [];
  const renderer: NarrativeFormatter = {
    renderDecision: (ctx) => {
      seen.push(ctx);
      return 'custom';
    },
  };
  const executor = new FlowChartExecutor(loanChart(() => 'other'));
  executor.enableNarrative({ renderer });
  await executor.run();

  expect(seen).toEqual([expect.objectContaining({ chosen: 'Reject loan', fellBack: true, returned: 'other' })]);
});

describe('the dev-mode warning', () => {
  const warnings = (warn: { mock: { calls: unknown[][] } }) =>
    warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('names no branch'));

  function loopChart(decider: Decider) {
    return flowChart<Loose>(
      'Seed',
      (scope) => {
        scope.score = 800;
      },
      'seed',
    )
      .addFunction(
        'Count',
        (scope: Loose) => {
          scope.turn = (scope.turn ?? 0) + 1;
        },
        'count',
      )
      .addDeciderFunction('Route', decider as never, 'route')
      .addFunctionBranch('again', 'Again', () => undefined, undefined, { loopTo: 'count' })
      .addFunctionBranch('done', 'Done', () => undefined)
      .setDefault('again')
      .end()
      .build();
  }

  it('names the id and the branches, once per run however often the decider loops', async () => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const executor = new FlowChartExecutor(
      loopChart((scope) => decide(scope, [{ when: { turn: { gte: 4 } }, then: 'done' }], 'agian')),
    );
    await executor.run();

    expect(warnings(warn)).toEqual([
      '[footprint] Decider \'Route\' (route): decide() chose "agian", which names no branch (branches: again, done). ' +
        "The chart's default ran instead: Again. Correct the id in the rule or the default, or add the branch.",
    ]);
  });

  const misspelled = () => loanChart((scope) => decide(scope, [goodCredit('aprove')], 'reject'));
  const fanOut = (id: string, items: number, branch: () => ReturnType<typeof loanChart>) =>
    flowChart<Loose>('Seed', () => undefined, 'seed')
      .addParallelForEach('Each', id, {
        items: () => Array.from({ length: items }, (_, i) => i),
        branch,
        maxBranches: 8,
        into: 'results',
      } as never)
      .build() as ReturnType<typeof loanChart>;
  it.each<[string, () => ReturnType<typeof loanChart>]>([
    [
      'a chart mounted in a loop',
      () =>
        flowChart<Loose>('Seed', () => undefined, 'seed')
          .addSubFlowChartNext('loan', misspelled(), 'Loan')
          .addDeciderFunction(
            'Again',
            ((scope: Loose) => {
              scope.turn = (scope.turn ?? 0) + 1;
              return scope.turn < 4 ? 'more' : 'done';
            }) as never,
            'again',
          )
          .addFunctionBranch('more', 'More', () => undefined, undefined, { loopTo: 'loan' })
          .addFunctionBranch('done', 'Done', () => undefined)
          .end()
          .build() as never,
    ],
    ['the items of a fan-out', () => fanOut('each', 5, misspelled)],
    ['a fan-out inside a fan-out', () => fanOut('outer', 2, () => fanOut('inner', 3, misspelled))],
  ])('is said once in %s', async (_name, build) => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let decisions = 0;
    const executor = new FlowChartExecutor(build());
    executor.attachFlowRecorder({
      id: 'count',
      onDecision: (event) => {
        if (event.fellBack) decisions++;
      },
    });
    await executor.run();

    expect(decisions).toBeGreaterThanOrEqual(4);
    expect(warnings(warn)).toHaveLength(1);
    // A new run says it again.
    await executor.run();
    expect(warnings(warn)).toHaveLength(2);
  });

  it('is said for each of two deciders that share a name', async () => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let chart = flowChart<Loose>('Seed', () => undefined, 'seed');
    // Two stage ids that differ only after a `~`, which only a fan-out's own path parts give a meaning.
    for (const id of ['route~1', 'route~2']) {
      chart = chart
        .addDeciderFunction('Route', ((scope: Loose) => decide(scope, [], 'agian')) as never, id)
        .addFunctionBranch(`${id}-yes`, 'Yes', () => undefined)
        .setDefault(`${id}-yes`)
        .end() as typeof chart;
    }
    await new FlowChartExecutor(chart.build()).run();

    expect(warnings(warn)).toHaveLength(2);
  });

  it('is said for each mount of one chart, and tells which', async () => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chart = flowChart<Loose>('Seed', () => undefined, 'seed')
      .addSubFlowChartNext('first', misspelled(), 'First')
      .addSubFlowChartNext('second', misspelled(), 'Second')
      .build();
    await new FlowChartExecutor(chart).run();

    const said = warnings(warn);
    expect(said).toHaveLength(2);
    expect(said[0]).toContain('(first/');
    expect(said[1]).toContain('(second/');
  });

  it('is silent for a plain function, and outside dev mode', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await tell(loanChart((scope) => decide(scope, [goodCredit('aprove')], 'reject')));
    enableDevMode();
    await tell(loanChart(() => 'other'));

    expect(warn.mock.calls.filter(([line]) => String(line).includes('names no branch'))).toEqual([]);
  });
});
