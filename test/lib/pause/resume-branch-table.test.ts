/**
 * THE TABLE OF BRANCHES SURVIVES A PAUSE (JS-06).
 *
 * A fork or a selector with nothing after it gives the table of its branches:
 * `run()` returns it, and an `outputMapper` is handed it when such a chart is
 * a subflow. A resume starts at the paused branch, and through 15.4.0 the
 * resumed run gave that branch's own value instead, so the mapper was handed
 * the child's state.
 *
 * The rule tested here: moving a question from before the fan-out into one of
 * its branches changes nothing about what the fan-out gives.
 *
 * Test type: functional, boundary, security (a stored checkpoint is untrusted
 * input) and property (random nested charts against the run without a pause).
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { disableDevMode, enableDevMode, flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';

type S = Record<string, any>;
type Mode = 'same' | 'cross';

/** Run, then answer every question until the run ends. */
async function drive(chart: () => FlowChart, mode: Mode, edit?: (checkpoint: any) => unknown) {
  let executor = new FlowChartExecutor(chart());
  const checkpoints: FlowchartCheckpoint[] = [];
  let result: any = await executor.run({});
  while (executor.isPaused()) {
    let checkpoint: any = executor.getCheckpoint()!;
    checkpoints.push(checkpoint);
    if (checkpoints.length > 50) throw new Error('the run never ends');
    if (mode === 'cross') {
      checkpoint = JSON.parse(JSON.stringify(checkpoint));
      executor = new FlowChartExecutor(chart());
    }
    if (edit) checkpoint = edit(checkpoint);
    result = await executor.resume(checkpoint, `answer ${checkpoints.length}`);
  }
  return { result, checkpoints, state: executor.getSnapshot().sharedState as S };
}

/** A table without the identity of its errors, which a stored checkpoint cannot keep. */
function shape(value: any): any {
  if (value instanceof Error) return { thrown: value.name, message: value.message, code: (value as S).code };
  if (Array.isArray(value)) return value.map(shape);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]));
}

const joinStage = (s: S) => {
  s.joined = true;
};
const seedToken = (s: S) => {
  s.token = 'sk-secret';
};

type Kind = 'fork' | 'selector';
type Ask = 'never' | 'before' | 'inside';

/** seed → { a (may ask), b (returns 2), c (throws) }, with nothing after it. */
function endsInFanOut(
  kind: Kind,
  ask: Ask,
  extra?: { join?: boolean; failFast?: boolean; noThrow?: boolean },
): FlowChart {
  const seed = (s: S) => {
    s.x = 7;
    if (ask === 'before') interrupt(s, 'q');
  };
  const a = (s: S) => {
    if (ask === 'inside') interrupt(s, 'q');
    return 'a done';
  };
  const b = () => ({ two: 2 });
  const c = () => {
    if (extra?.noThrow) return undefined;
    throw Object.assign(new TypeError('c broke'), { code: 'E_C' });
  };
  let chart: any = flowChart('Seed', seed, 'seed');
  if (kind === 'fork') {
    chart = chart.addListOfFunction(
      [
        { id: 'a', name: 'A', fn: a },
        { id: 'b', name: 'B', fn: b },
        { id: 'c', name: 'C', fn: c },
      ],
      extra?.failFast ? { failFast: true } : undefined,
    );
  } else {
    chart = chart
      .addSelectorFunction('Pick', () => ['a', 'b', 'c'], 'pick')
      .addFunctionBranch('a', 'A', a)
      .addFunctionBranch('b', 'B', b)
      .addFunctionBranch('c', 'C', c)
      .addFunctionBranch('d', 'D', () => 'never picked')
      .end();
  }
  if (extra?.join) chart = chart.addFunction('Join', joinStage, 'join');
  return chart.build();
}

function mounted(child: FlowChart): FlowChart {
  return flowChart('Start', () => undefined, 'start')
    .addSubFlowChartNext('outer', child, 'Outer', {
      outputMapper: (out: any) => ({ handed: shape(out) }),
    })
    .build();
}

const EVERY: Array<[Kind, Mode]> = [
  ['fork', 'same'],
  ['fork', 'cross'],
  ['selector', 'same'],
  ['selector', 'cross'],
];

describe.each(EVERY)('a chart that ends in a %s, resumed on the %s executor', (kind, mode) => {
  const branch = (id: string, result: unknown, isError = false) => ({ id, result, isError });
  const failed = { thrown: 'TypeError', message: 'c broke', code: 'E_C' };

  it('hands the outputMapper the same table wherever the question is asked', async () => {
    const table = {
      'outer/a': branch('outer/a', 'a done'),
      'outer/b': branch('outer/b', { two: 2 }),
      'outer/c': branch('outer/c', failed, true),
    };
    for (const ask of ['never', 'before', 'inside'] as const) {
      const { state } = await drive(() => mounted(endsInFanOut(kind, ask)), mode);
      expect(state.handed, ask).toEqual(table);
      expect(Object.keys(state.handed), 'the table keeps the chart order').toEqual(Object.keys(table));
    }
  });

  it('returns the same table from resume() as from run()', async () => {
    const expected = shape((await drive(() => endsInFanOut(kind, 'never'), mode)).result);
    expect(expected).toEqual({ a: branch('a', 'a done'), b: branch('b', { two: 2 }), c: branch('c', failed, true) });
    expect(shape((await drive(() => endsInFanOut(kind, 'inside'), mode)).result)).toEqual(expected);
  });

  it('gives a failed branch as an Error again, with its name, message and code', async () => {
    const { result } = await drive(() => endsInFanOut(kind, 'inside'), mode);
    expect(result.c.result).toBeInstanceOf(Error);
    expect(shape(result.c.result)).toEqual(failed);
  });

  it('gives that Error no field a TypeError does not have', async () => {
    const { result } = await drive(() => endsInFanOut(kind, 'inside'), mode);
    expect(Object.keys(result.c.result)).toEqual(['code']);
  });

  it('carries nothing when a step follows the fan-out: the table is not its value', async () => {
    const { state, checkpoints } = await drive(() => mounted(endsInFanOut(kind, 'inside', { join: true })), mode);
    expect(checkpoints[0].settledFanOuts).toBeUndefined();
    expect(state.handed).toMatchObject({ x: 7, joined: true });
  });

  it('resumes a checkpoint of an older release as that release did', async () => {
    const { state } = await drive(
      () => mounted(endsInFanOut(kind, 'inside')),
      mode,
      ({ settledFanOuts: _absent, ...older }) => older,
    );
    expect(state.handed).toBe('a done');
  });
});

it('a finished branch that ends in a fork itself keeps its own table, errors included', async () => {
  const chart = (ask: Ask) => () => {
    const inner = endsInFanOut('fork', 'never');
    const outer = flowChart('Lead', () => undefined, 'lead')
      .addSubFlowChart('left', endsInFanOut('fork', ask), 'Left')
      .addSubFlowChart('right', inner, 'Right')
      .build();
    return mounted(outer);
  };
  const expected = (await drive(chart('never'), 'cross')).state.handed;
  expect(expected['outer/right'].result['outer/right/c'].result).toEqual({
    thrown: 'TypeError',
    message: 'c broke',
    code: 'E_C',
  });
  expect((await drive(chart('inside'), 'cross')).state.handed).toEqual(expected);
});

it('a fail-fast fork gives the same table', async () => {
  const chart = (ask: Ask) => () => mounted(endsInFanOut('fork', ask, { failFast: true, noThrow: true }));
  const expected = (await drive(chart('never'), 'cross')).state.handed;
  expect(Object.keys(expected)).toEqual(['outer/a', 'outer/b', 'outer/c']);
  expect((await drive(chart('inside'), 'cross')).state.handed).toEqual(expected);
});

describe('what the checkpoint holds', () => {
  it('names the fan-out, the way to it, and only the branches that had ended', async () => {
    const { checkpoints } = await drive(() => mounted(endsInFanOut('fork', 'inside')), 'same');
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].settledFanOuts).toEqual([
      {
        fanOutId: 'outer/seed',
        subflowPath: ['outer'],
        branches: [
          { id: 'outer/b', isError: false, result: { two: 2 } },
          { id: 'outer/c', isError: true, error: { message: 'c broke', name: 'TypeError', code: 'E_C' } },
        ],
      },
    ]);
  });

  it('is a copy: a branch that keeps its object cannot change the table later', async () => {
    const held = { n: 1 };
    const chart = () =>
      flowChart('Seed', () => undefined, 'seed')
        .addListOfFunction([
          { id: 'a', name: 'A', fn: (s: S) => interrupt(s, 'q') },
          { id: 'b', name: 'B', fn: () => held },
        ] as any)
        .build();
    const executor = new FlowChartExecutor(chart());
    await executor.run({});
    held.n = 99;
    const result: any = await executor.resume(executor.getCheckpoint()!, 'yes');
    expect(result.b.result).toEqual({ n: 1 });
  });

  describe('a value that cannot be copied', () => {
    afterEach(() => {
      disableDevMode();
      vi.restoreAllMocks();
    });

    it('does not fail the pause: that branch reads undefined, and dev mode says so', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      enableDevMode();
      const chart = () =>
        flowChart('Seed', () => undefined, 'seed')
          .addListOfFunction([
            { id: 'a', name: 'A', fn: (s: S) => interrupt(s, 'q') },
            { id: 'b', name: 'B', fn: () => () => 'a function' },
          ] as any)
          .build();
      const { result } = await drive(chart, 'cross');
      expect(result).toEqual({
        a: { id: 'a', result: 'answer 1', isError: false },
        b: { id: 'b', result: undefined, isError: false },
      });
      expect(warn.mock.calls.flat().join('\n')).toContain("Branch 'b' returned a value that cannot be copied");
    });
  });

  it('holds what a branch read from its state', async () => {
    const chart = (ask: boolean) => () =>
      flowChart(
        'Seed',
        (s: S) => {
          s.items = [{ n: 1 }, { n: 2 }];
        },
        'seed',
      )
        .addListOfFunction([
          { id: 'a', name: 'A', fn: (s: S) => (ask ? interrupt(s, 'q') : 'answer 1') },
          { id: 'b', name: 'B', fn: (s: S) => ({ items: s.items }) },
        ] as any)
        .build();
    const expected = shape((await drive(chart(false), 'cross')).result);
    expect(expected.b.result).toEqual({ items: [{ n: 1 }, { n: 2 }] });
    expect(shape((await drive(chart(true), 'cross')).result)).toEqual(expected);
  });

  it('holds nothing for a fork whose own function names the next step: the table is not its value', async () => {
    const last = { id: 'last', name: 'Last', fn: () => 'last' };
    const fork: any = {
      id: 'fork',
      name: 'Fork',
      fn: () => ({ id: 'x', name: 'X', next: last }),
      children: [
        { id: 'a', name: 'A', fn: (s: S) => interrupt(s, 'q') },
        { id: 'b', name: 'B', fn: () => 2 },
      ],
    };
    const executor = new FlowChartExecutor(byHand(fork));
    await executor.run({});
    expect(executor.getCheckpoint()!.pausedStageId).toBe('a');
    expect(executor.getCheckpoint()!.settledFanOuts).toBeUndefined();
  });

  describe('an Error can hold anything in its fields, and the pause still resumes', () => {
    const throwing = {
      get message(): string {
        throw new Error('no');
      },
    };
    it.each<[string, () => unknown, S]>([
      [
        'a message that is a list',
        () => ({ message: ['email must be an email'] }),
        { message: 'email must be an email' },
      ],
      ['a message that is an object', () => ({ message: { a: 1 } }), { message: '[object Object]' }],
      ['a message without a text form', () => ({ message: Object.create(null) }), { message: '' }],
      ['no message', () => ({ message: undefined }), { message: '' }],
      ['a message that is a function', () => ({ message: Boolean }), { message: String(Boolean) }],
      ['a name that is a function', () => ({ name: () => 'x' }), {}],
      ['a name that is a symbol', () => ({ name: Symbol('x') }), {}],
      ['a number code', () => ({ code: 404 }), { code: 404 }],
      ['a code JSON cannot hold', () => ({ code: NaN }), {}],
      ['a code that is an object', () => ({ code: { a: 1 } }), {}],
      ['a message that throws when read', () => throwing, { message: '' }],
    ])('%s', async (_name, fields, expected) => {
      const thrown = Object.defineProperties(new Error('bad request'), Object.getOwnPropertyDescriptors(fields()));
      const chart = () =>
        flowChart('Seed', () => undefined, 'seed')
          .addListOfFunction([
            { id: 'a', name: 'A', fn: (s: S) => interrupt(s, 'q') },
            {
              id: 'b',
              name: 'B',
              fn: () => {
                throw thrown;
              },
            },
          ] as any)
          .build();
      const { result } = await drive(chart, 'cross');
      expect(result.a.result).toBe('answer 1');
      expect(result.b.result).toBeInstanceOf(Error);
      expect(shape(result.b.result)).toEqual({ thrown: 'Error', message: 'bad request', code: undefined, ...expected });
    });
  });

  it('does not grow with the passes of a branch that loops back above its own selector', async () => {
    const sizeAfter = async (passes: number) => {
      let pass = 0;
      const chart = flowChart(
        'Seed',
        () => {
          pass++;
        },
        'seed',
      )
        .addSelectorFunction('Pick', () => ['work', 'note'], 'pick')
        .addFunctionBranch('work', 'Work', (s: S) =>
          pass === passes
            ? interrupt(s, 'q')
            : ({ id: 'again', name: 'Again', next: { id: 'seed', name: 'Seed' } } as any),
        )
        .addFunctionBranch('note', 'Note', () => `note ${pass}`)
        .end()
        .build();
      const executor = new FlowChartExecutor(chart);
      await executor.run({});
      return executor.getCheckpoint()!.settledFanOuts;
    };
    const held = (note: string) => [
      { fanOutId: 'pick', subflowPath: [], branches: [{ id: 'note', isError: false, result: note }] },
    ];
    expect(await sizeAfter(2)).toEqual(held('note 2'));
    expect(await sizeAfter(6)).toEqual(held('note 6'));
  });

  it.each([
    ['not a list', { a: 1 }],
    ['an entry without an id', [{ subflowPath: [], branches: [] }]],
    ['a path that is not text', [{ fanOutId: 'seed', subflowPath: [1], branches: [] }]],
    ['no branches', [{ fanOutId: 'seed', subflowPath: [] }]],
    ['a branch without isError', [{ fanOutId: 'seed', subflowPath: [], branches: [{ id: 'b' }] }]],
    [
      'a table inside a branch that is not one',
      [{ fanOutId: 'seed', subflowPath: [], branches: [{ id: 'b', isError: false, table: [{ id: 'c' }] }] }],
    ],
    [
      'an error without a message',
      [{ fanOutId: 'seed', subflowPath: [], branches: [{ id: 'b', isError: true, error: {} }] }],
    ],
    [
      'an error whose name is not text',
      [{ fanOutId: 'seed', subflowPath: [], branches: [{ id: 'b', isError: true, error: { message: '', name: {} } }] }],
    ],
    [
      'an error whose code is neither text nor a number',
      [{ fanOutId: 'seed', subflowPath: [], branches: [{ id: 'b', isError: true, error: { message: '', code: {} } }] }],
    ],
  ])('refuses a damaged record: %s', async (_name, settledFanOuts) => {
    const run = drive(
      () => endsInFanOut('fork', 'inside'),
      'cross',
      (checkpoint) => ({ ...checkpoint, settledFanOuts }),
    );
    await expect(run).rejects.toThrow(/^Invalid checkpoint: settledFanOuts must list fan-outs/);
  });

  it('uses no record of another place: the resume then gives what an older checkpoint gives', async () => {
    const { state } = await drive(
      () => mounted(endsInFanOut('fork', 'inside')),
      'cross',
      (checkpoint) => {
        checkpoint.settledFanOuts[0].subflowPath = ['elsewhere'];
        return checkpoint;
      },
    );
    expect(state.handed).toBe('a done');
  });

  it('takes no branch the chart does not have, and never the resumed branch from the record', async () => {
    const { result } = await drive(
      () => endsInFanOut('fork', 'inside'),
      'cross',
      (checkpoint) => {
        checkpoint.settledFanOuts[0].branches.push(
          { id: 'a', isError: false, result: 'forged' },
          { id: '__proto__', isError: false, result: { polluted: true } },
          { id: 'ghost', isError: false, result: 1 },
        );
        return checkpoint;
      },
    );
    expect(Object.keys(result)).toEqual(['a', 'b', 'c']);
    expect(result.a.result).toBe('a done');
    expect(({} as S).polluted).toBeUndefined();
  });
});

/**
 * Forks, selectors and deciders nested in ONE graph. The builder never makes such a chart, a caller can: the level
 * then has several tables to build, one inside the other.
 */
function byHand(root: any): FlowChart {
  return { root, stageMap: new Map() } as unknown as FlowChart;
}

describe.each<Mode>(['same', 'cross'])('dispatchers nested in one graph, resumed on the %s executor', (mode) => {
  const give = (id: string, value: unknown = id) => ({ id, name: id, fn: () => value });
  const nested = (ask: boolean, middle: S, joinAt?: 'middle' | 'inner') => {
    const question = (id: string, answer: string) => ({
      id,
      name: id,
      fn: (s: S) => (ask ? interrupt(s, id) : answer),
    });
    const after = give('after');
    const inner = {
      ...give('inner', undefined),
      children: [question('a', 'answer 1'), question('b', 'answer 2'), give('c')],
      ...(joinAt === 'inner' && { next: after }),
    };
    const mid = {
      ...give('mid', undefined),
      children: [inner, give('m')],
      ...middle,
      ...(joinAt === 'middle' && { next: after }),
    };
    return byHand({ ...give('outer', undefined), children: [mid, give('r')] });
  };
  const entry = (id: string, result: unknown) => ({ [id]: { id, result, isError: false } });
  const innerTable = { ...entry('a', 'answer 1'), ...entry('b', 'answer 2'), ...entry('c', 'c') };

  it.each<[string, S, 'middle' | 'inner' | undefined, unknown]>([
    ['three forks', {}, undefined, { ...entry('inner', innerTable), ...entry('m', 'm') }],
    ['a selector in the middle', { selectorFn: true, fn: () => ['inner'] }, undefined, entry('inner', innerTable)],
    ['a decider in the middle gives its branch', { deciderFn: true, fn: () => 'inner' }, undefined, innerTable],
    ['a step after the middle fork gives its own value', {}, 'middle', 'after'],
    ['a step after the inner fork', {}, 'inner', { ...entry('inner', 'after'), ...entry('m', 'm') }],
  ])('%s', async (_name, middle, joinAt, midGives) => {
    const expected = { ...entry('mid', midGives), ...entry('r', 'r') };
    expect((await drive(() => nested(false, middle, joinAt), mode)).result).toEqual(expected);
    const resumed = await drive(() => nested(true, middle, joinAt), mode);
    expect(resumed.checkpoints.map((checkpoint) => checkpoint.pausedStageId)).toEqual(['a', 'b']);
    expect(resumed.result).toEqual(expected);
  });

  it('a sibling asked next adds nothing to the tables around a fork with a step after it', async () => {
    const [first, second] = (await drive(() => nested(true, {}, 'inner'), mode)).checkpoints;
    expect(first.settledFanOuts!.map((held) => held.fanOutId)).toEqual(['mid', 'outer']);
    expect(second.settledFanOuts).toEqual(first.settledFanOuts);
  });
});

it('a redaction rule still decides about a failed branch after the resume', async () => {
  const chart = (ask: boolean) =>
    flowChart('Seed', seedToken, 'seed')
      .addListOfFunction([
        { id: 'a', name: 'A', fn: (s: S) => (ask ? interrupt(s, 'q') : 'yes') },
        {
          id: 'b',
          name: 'B',
          fn: (s: S) => {
            throw new Error(`refused ${s.token}`);
          },
        },
      ] as any)
      .build();
  const seen: string[] = [];
  const build = (ask: boolean) => {
    const executor = new FlowChartExecutor(chart(ask));
    executor.setRedactionPolicy({ keys: ['token'], diagnostics: { keys: ['errors'] } } as any);
    executor.attachFlowRecorder({
      id: 'end',
      // The message itself: `JSON.stringify` leaves an Error's message out, so it can prove nothing here.
      onRunEnd: (event: any) => {
        seen.push(event.payload.b.result.message);
      },
    });
    return executor;
  };
  await build(false).run({});
  const first = build(true);
  await first.run({});
  const result: any = await build(true).resume(JSON.parse(JSON.stringify(first.getCheckpoint())), 'yes');
  // The caller gets the real value; an observer never sees the secret, paused or not.
  expect(result.b.result.message).toBe('refused sk-secret');
  expect(seen).toEqual(['[REDACTED]', '[REDACTED]']);
});

it('and about the branch that was asked, when it fails after the answer', async () => {
  const table = async (ask: boolean) => {
    const chart = flowChart('Seed', seedToken, 'seed')
      .addListOfFunction([
        {
          id: 'a',
          name: 'A',
          fn: (s: S) => {
            if (ask) interrupt(s, 'q');
            // Text, not an Error: nothing but the branch's own entry tells an observer to hide it.
            // eslint-disable-next-line no-throw-literal
            throw `refused ${s.token}`;
          },
        },
        { id: 'b', name: 'B', fn: () => 'b done' },
      ] as any)
      .build();
    const executor = new FlowChartExecutor(chart);
    executor.setRedactionPolicy({ keys: ['token'] });
    const seen: unknown[] = [];
    executor.attachFlowRecorder({
      id: 'end',
      onRunEnd: (event: any) => {
        seen.push(event.payload.a);
      },
    });
    let result: any = await executor.run({});
    if (ask) result = await executor.resume(executor.getCheckpoint()!, 'yes');
    expect(result.a.result).toBe('refused sk-secret');
    return seen;
  };

  expect(await table(true)).toEqual([{ id: 'a', result: '[REDACTED]', isError: true }]);
  expect(await table(true)).toEqual(await table(false));
});

// ── Random nested charts ─────────────────────────────────────────────────────

type Leaf = { kind: 'leaf'; asks: number; gives: number | null; fails: boolean };
type Level = {
  kind: 'level';
  end: 'fork' | 'selector' | 'decider';
  branches: Array<Leaf | Level>;
  next: 'none' | 'quiet' | 'value';
};

const leaf = fc.record({
  kind: fc.constant('leaf' as const),
  asks: fc.constantFrom(0, 0, 1, 2),
  gives: fc.option(fc.nat(9)),
  fails: fc.constantFrom(false, false, false, true),
});
const { level } = fc.letrec<{ level: Level; branch: Leaf | Level }>((tie) => ({
  branch: fc.oneof({ maxDepth: 2, depthSize: 'small' }, leaf, tie('level')),
  level: fc.record({
    kind: fc.constant('level' as const),
    end: fc.constantFrom('fork' as const, 'selector' as const, 'decider' as const),
    branches: fc.array(tie('branch'), { minLength: 2, maxLength: 3 }),
    next: fc.constantFrom('none' as const, 'none' as const, 'quiet' as const, 'value' as const),
  }),
}));

/** Stages write nothing, so only what each level GIVES is compared; every mapper reports what it was handed. */
function buildLevel(spec: Level, asking: boolean, handed: Record<string, unknown>, path = 'top'): FlowChart {
  const parallel = spec.end !== 'decider';
  const stage = (one: Leaf) => (s: S) => {
    // A failing branch never asks here. One that fails after its answer: resume-in-branch.property.test.ts.
    if (parallel && one.fails) throw new RangeError(`broke in ${path}`);
    const answers = [];
    for (let n = 0; n < one.asks; n++) answers.push(asking ? interrupt(s, { q: n }) && n : n);
    return one.gives === null && answers.length === 0 ? undefined : { gives: one.gives, answers };
  };
  const mapper = (id: string) => ({
    outputMapper: (out: any) => {
      handed[`${path}/${id}`] = shape(out);
      return {};
    },
  });
  let chart: any = flowChart('Lead', () => undefined, 'lead');
  if (spec.end === 'fork') {
    spec.branches.forEach((one, i) => {
      if (one.kind === 'leaf') chart = chart.addListOfFunction([{ id: `b${i}`, name: `B${i}`, fn: stage(one) }]);
      else
        chart = chart.addSubFlowChart(
          `b${i}`,
          buildLevel(one, asking, handed, `${path}/b${i}`),
          `B${i}`,
          mapper(`b${i}`),
        );
    });
  } else {
    const all = spec.branches.map((_, i) => `b${i}`);
    let list =
      spec.end === 'selector'
        ? chart.addSelectorFunction('Pick', () => all, 'pick')
        : chart.addDeciderFunction('Pick', () => 'b0', 'pick');
    spec.branches.forEach((one, i) => {
      list =
        one.kind === 'leaf'
          ? list.addFunctionBranch(`b${i}`, `B${i}`, stage(one))
          : list.addSubFlowChartBranch(
              `b${i}`,
              buildLevel(one, asking, handed, `${path}/b${i}`),
              `B${i}`,
              mapper(`b${i}`),
            );
    });
    chart = list.end();
  }
  if (spec.next !== 'none') {
    chart = chart.addFunction('After', () => (spec.next === 'value' ? 'after' : undefined), 'after');
  }
  return chart.build();
}

describe('property: a run that paused gives what the run without a pause gives', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each<Mode>(['same', 'cross'])(
    '%s executor',
    async (mode) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined); // the failing branches are contained on purpose
      let asked = 0;
      await fc.assert(
        fc.asyncProperty(level, async (spec) => {
          const plain: Record<string, unknown> = {};
          const paused: Record<string, unknown> = {};
          const control = await drive(() => buildLevel(spec, false, plain), mode);
          const resumed = await drive(() => buildLevel(spec, true, paused), mode);
          asked += resumed.checkpoints.length;
          expect(shape(resumed.result)).toEqual(shape(control.result));
          expect(paused).toEqual(plain);
        }),
        { numRuns: 150, seed: 6 },
      );
      expect(asked, 'the charts really pause').toBeGreaterThan(150);
    },
    60_000,
  );
});
