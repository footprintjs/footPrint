/**
 * The witness, judged (F1b). The differentials lean on one instrument
 * (fixture · `witnessing` / `witnessClause`): a commit "folds back" when its
 * bundle, replayed onto the stage's diff base, gives what the stage read, and
 * a run may differ from 9.28.0's only where 9.28.0's bundle did NOT fold back.
 * An instrument that cannot go red proves nothing, so this file tells the
 * build's buffer two lies on purpose and asks the clause to name each:
 *
 *   - C1 BACK (`cutAdmission`): the compact rows go out unchecked — the
 *     accumulated merge delta replayed at every `merge` row of a path, the
 *     lie 9.29.0 told. The build then commits the very bytes 9.28.0 does
 *     (`firstDifference` is empty — a byte differential is blind to it) and
 *     the clause is red all the same, at the commit that does not fold back.
 *   - A BYTE CHANGE THAT LIES ABOUT NOTHING (`rewriteCommits`): a commit that
 *     already folded back is written differently. The build folds back too;
 *     the clause names the commit because 9.28.0's bundle there did not lie.
 *
 * The lies run over every shape the witness must read — a root key, a
 * redacted field, a nested path, a run-namespaced key, fork children's
 * namespaces — and, as a generative property, over the programs of the
 * differential itself: with the admission cut it goes red inside a few dozen
 * programs; with it on, the same seed is green. The real 9.28.0 engine
 * (which has C1) is offered to the clause as a candidate, too.
 *
 * What turns what red — each tried by hand on 2026-10-02:
 *   - `witnessClause` without its build half (the `unadmitted` line): every
 *     "does not fold back" case below.
 *   - `witnessClause` without its baseline half (the `foldsBack` test at the
 *     first differing commit): the byte change that lies about nothing, the
 *     branch table, `witnessLegs`' leg 1 and the pause differential's two
 *     per-leg cases.
 *   - the patched commit's `foldsBack` forced true: the shape table (9.28.0
 *     must read as lying) and every cut.
 *
 * The read-window law (foottrace 1.13.0, fixture · `runChart`): the stamps the build puts on a fork
 * child that ran beside a sibling are taken out of its compared bytes (9.28.0 cannot write them); the
 * CHART family must reach them, on fork children only, with the admission on.
 *
 * The view-mark law (foottrace 1.14.0, fixture · `comparedRecord`): the mark the build puts on a `set`
 * row its writer built on the stage's view is taken out of every family's compared bytes (9.28.0 cannot
 * write it). The witness's own bytes leave it out too (fixture · `patchWitness`): the witness judges
 * what a row HOLDS, and the mark says how the writer built the row. So a cut admission still reads as
 * the same lie here, with or without marks in the build's log.
 *
 * #124 oracle domain: the historical cross-engine claims above apply only
 * where the native 9.28 run does not return a defined value after an
 * unreestablished same-frame tombstone. Other programs keep BUILD fold-back,
 * native undefined-read and the original valid generation/alias/checkpoint
 * obligations; exclusion counts/lists are pinned from actual fixed-seed runs.
 * A bug confined to excluded programs and escaping those laws/direct witnesses
 * is no longer caught by this differential. Generated operations stay unchanged.
 *
 * A SECOND WAY OUT OF THAT DOMAIN, for a `set` (fixture · `oracleVerdict`). A `set` hides the value
 * below it as a delete does, and 9.28.0 answered a read there from live state all the same
 * (`set list = 's'`, then read `list.y`). No program at the fixed seeds has that shape, so nothing
 * above moves: no count, no list. A fresh seed (`COW_DIFF_SEED`) makes such programs, and the two runs
 * then differ in what the read returned and in nothing the witness can explain. Such a program is
 * taken out of the comparison AFTER it failed, never before, and only when both hold: 9.28.0 is seen
 * answering a read its own buffer could not, below a hard write of the same stage; and the difference
 * starts where that read could put it (no commit differs, or the first that does is the commit of a
 * stage that made such a read). That does not prove the read made the difference, and nothing after
 * the point where the difference starts is judged: with no differing commit, every difference outside
 * the commits is excused; with a stale-reading stage's commit first, that commit and every later one,
 * a fault of the build in a later stage included. Only a run whose FIRST differing commit is another
 * stage's still fails. The build's side of the law is asked of every run. The small programs behind
 * it: `scenario/read-under-own-hard-write.test.ts`.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { type Receipt, assertDomainCount } from '../../../helpers/readWitness.js';
import {
  type ChartProgram,
  type ChartRun,
  type Engine,
  type NestedProgram,
  type Witnessed,
  BASELINE,
  BUILD,
  bytes,
  chartProgramArb,
  cutAdmission,
  firstDifference,
  FORK_CHILD,
  nestedProgramArb,
  observing,
  observingSync,
  oracleVerdict,
  rewriteCommits,
  runChart,
  runNested,
  witnessClause,
  witnessLegs,
} from '../property/copy-on-write-fixture.js';
import { readerControl } from '../property/copy-on-write-reader-control.js';

const row = (bytes: string, foldsBack = true): Witnessed => ({ bytes, foldsBack });
const names = (n: number) => `the build's commit ${n} does not fold back to what its stage read`;
const LIE = /^the build's commit \d+ does not fold back to what its stage read$/;

describe('witnessClause — every branch, on hand-made rows', () => {
  it('a build commit that does not fold back is named — identical bytes or not', () => {
    expect(witnessClause([row('a'), row('b')], [row('a'), row('b', false)], false)).toBe(names(1));
    // the shape a byte differential cannot see: the build says what 9.28.0 said, and both lie
    expect(witnessClause([row('a', false)], [row('a', false)], false)).toBe(names(0));
    expect(witnessClause([row('a')], [row('A', false)], true)).toBe(names(0));
  });

  it('a difference where 9.28.0 lied is explained, and is the only one judged', () => {
    expect(witnessClause([row('a'), row('b', false)], [row('a'), row('B')], true)).toBe('');
    // after the first difference the engines hold different states: a later one is not compared
    expect(witnessClause([row('a', false), row('b')], [row('A'), row('B')], true)).toBe('');
  });

  it('a difference where 9.28.0 folded back is named', () => {
    expect(witnessClause([row('a'), row('b')], [row('a'), row('B')], true)).toBe(
      "commit 1 differs, but 9.28.0's bundle there folded back",
    );
  });

  it('a different number of commits, and runs that differ with every commit identical, are named', () => {
    expect(witnessClause([row('a')], [row('a'), row('b')], true)).toBe(
      'the engines made a different number of commits (1)',
    );
    expect(witnessClause([row('a'), row('b')], [row('a')], true)).toBe(
      'the engines made a different number of commits (1)',
    );
    expect(witnessClause([row('a')], [row('a')], true)).toBe('the runs differ but every commit is byte-identical');
  });

  it('identical and honest is silent', () => {
    expect(witnessClause([row('a'), row('b')], [row('a'), row('b')], false)).toBe('');
    expect(witnessClause([], [], false)).toBe('');
  });
});

describe('the redaction-law relation — what it admits, and the live heaps it never does', () => {
  /** A kept output with one subflow whose LIVE heap and recorded history are given. */
  const kept = (heap: unknown, history: unknown, field = 'subflowResults') => ({
    sharedState: bytes({ token: 'sk' }),
    [field]: bytes({ sub: { subflowId: 'sub', treeContext: { globalContext: heap, history } } }),
  });

  it('locates a changed amount after a permitted redaction and bounds long diagnostic lines', () => {
    const record = (token: string, amount: number) => ({
      commits: [bytes({ token }), bytes({ amount, notes: 'x'.repeat(1_500) })].join('\n'),
    });
    const original = record('token-value', 20);
    expect(firstDifference(original, record('REDACTED', 20), true)).toBe('');
    const report = firstDifference(original, record('REDACTED', 21), true);
    expect(report).toContain('the law refuses line 1:');
    expect(report).toContain('20');
    expect(report).toContain('21');
    expect(report).not.toContain('x'.repeat(901));
  });

  it.each(['subflowResults', 'leg0.sub'])(
    '%s: a placeholder in the recorded history is the law; one in the LIVE heap is a difference',
    (field) => {
      const base = kept({ tok: 'sk', n: 1 }, [{ overwrite: { tok: 'sk' } }], field);
      const lawful = kept({ tok: 'sk', n: 1 }, [{ overwrite: { tok: 'REDACTED' } }], field);
      expect(firstDifference(base, lawful, true)).toBe('');
      // The guard bites: the subflow's live heap is compared byte for byte, like the run's own.
      const injected = kept({ tok: 'REDACTED', n: 1 }, [{ overwrite: { tok: 'REDACTED' } }], field);
      expect(firstDifference(base, injected, true)).toMatch(new RegExp(`^${field.replace('.', '\\.')} differs`));
      // Without a policy nothing is admitted at all.
      expect(firstDifference(base, lawful, false)).not.toBe('');
    },
  );

  it('the run’s own live state is never admitted either', () => {
    const base = { sharedState: bytes({ token: 'sk' }) };
    expect(firstDifference(base, { sharedState: bytes({ token: 'REDACTED' }) }, true)).toMatch(/^sharedState differs/);
  });
});

describe('witnessLegs — a resumed leg is judged on its own when both engines start it together', () => {
  const together = () => true;
  const apart =
    (...legs: number[]) =>
    (leg: number) =>
      !legs.includes(leg);

  it('leg 1 is read even though leg 0 already differed — and named when 9.28.0 did not lie there', () => {
    const baseline = [[row('a', false)], [row('b')]];
    const build = [[row('A')], [row('B')]];
    // run-wide, the first difference (leg 0) is explained and the clause stops
    expect(witnessClause(baseline.flat(), build.flat(), true)).toBe('');
    expect(witnessLegs(baseline, build, together).broken).toBe(
      "leg 1: commit 0 differs, but 9.28.0's bundle there folded back",
    );
  });

  it('counts the legs it judged, explained, judged again after a difference, and left to the build’s half', () => {
    const baseline = [[row('a', false)], [row('b', false)], [row('c')]];
    const build = [[row('A')], [row('B')], [row('C')]];
    expect(witnessLegs(baseline, build, apart(2))).toEqual({
      broken: '',
      tally: { legs: 3, explained: 2, rejudged: 1, downstream: 1 },
    });
  });

  it('a leg that starts apart is held to the build’s half only: a difference there follows from an earlier leg', () => {
    const baseline = [[row('a', false)], [row('b')]];
    expect(witnessLegs(baseline, [[row('A')], [row('B')]], apart(1)).broken).toBe('');
    expect(witnessLegs(baseline, [[row('A')], [row('B', false)]], apart(1)).broken).toBe(`leg 1: ${names(0)}`);
  });

  it('the build’s half applies to every leg, and a missing leg counts as no commits', () => {
    expect(witnessLegs([[row('a')], [row('b')]], [[row('a')], [row('b', false)]], together).broken).toBe(
      `leg 1: ${names(0)}`,
    );
    expect(witnessLegs([[row('a')]], [[row('a')], [row('b')]], together).broken).toBe(
      'leg 1: the engines made a different number of commits (0)',
    );
  });
});

// ─── The real engines ────────────────────────────────────────────────────

/** `redacted`: the program runs under a policy, where the restored redaction law may serve more placeholders. */
type BuildLaws =
  | { family: 'chart'; value: ChartRun['laws'] }
  | { family: 'nested'; value: { editedGenerations: number }; inContract: boolean };
type Ran = {
  program?: ChartProgram;
  out: Record<string, string>;
  seen: Witnessed[];
  native: Receipt;
  redacted?: boolean;
  buildLaws?: BuildLaws;
};
type Run = (engine: Engine) => Promise<Ran>;

const cfg: ChartProgram['cfg'] = {
  commitValues: 'full',
  readTracking: 'full',
  writeTracking: 'full',
  writeProvenance: 'off',
  policy: false,
  initial: false,
};

/** probe1 of the admitted-record plan: `$update k {x:1}; k = {y:2}; $update k {z:3}` — the stage reads back `{y:2,z:3}`. */
const lie: ChartProgram['stages'][number] = [
  { t: 'update', k: 'obj', v: { x: 1 } },
  { t: 'set', k: 'obj', v: { y: 2 } },
  { t: 'update', k: 'obj', v: { z: 3 } },
];
const PROBE1: ChartProgram = { seed: [], stages: [lie], cfg };

const chart =
  (p: ChartProgram): Run =>
  async (engine) => {
    const [r, seen, native] = await observing(engine, () => runChart(engine, p));
    return {
      program: p,
      out: r.out,
      seen,
      native,
      redacted: p.cfg.policy,
      ...(engine === BUILD ? { buildLaws: { family: 'chart' as const, value: r.laws } } : {}),
    };
  };

const nested =
  (p: NestedProgram): Run =>
  async (engine) => {
    const laws = { editedGenerations: 0 };
    const [out, seen, native] = observingSync(engine, () => runNested(engine, p, engine === BUILD ? laws : undefined));
    return {
      out,
      seen,
      native,
      ...(engine === BUILD ? { buildLaws: { family: 'nested' as const, value: laws, inContract: !p.mutate } } : {}),
    };
  };

/** The same three ops at `path` (0 = the root, 2 = `obj/deep`), in a stage with run namespace `runId`. */
const nestedProbe = (path: number, runId: '' | 'r1'): NestedProgram => ({
  initial: undefined,
  stages: [
    {
      runId,
      ops: [
        { t: 'merge', path, k: 'k', v: { x: 1 } },
        { t: 'set', path, k: 'k', v: { y: 2 } },
        { t: 'merge', path, k: 'k', v: { z: 3 } },
      ],
    },
  ],
  commitValues: 'full',
  mutate: false,
});

/** Run `run` on the build with `lie` told; the buffer is put back whatever happens. */
async function told(tell: () => () => void, run: Run): Promise<Ran> {
  const restore = tell();
  try {
    return await run(BUILD);
  } finally {
    restore();
  }
}

describe('C1 on the real engines', () => {
  it('9.28.0 commits probe1 as a lie; the build commits what the stage read', async () => {
    const old = await chart(PROBE1)(BASELINE);
    const honest = await chart(PROBE1)(BUILD);
    // the old accumulated delta {x:1,z:3} replays at both merge rows: x comes back after the hard write
    expect(JSON.parse(old.out.sharedState).obj).toEqual({ x: 1, y: 2, z: 3 });
    expect(JSON.parse(honest.out.sharedState).obj).toEqual({ y: 2, z: 3 });
    expect(old.seen.filter((c) => !c.foldsBack)).toHaveLength(1);
    expect(honest.seen.every((c) => c.foldsBack)).toBe(true);
    expect(witnessClause(old.seen, honest.seen, firstDifference(old.out, honest.out) !== '')).toBe('');
  });

  it('9.28.0, offered to the clause as the candidate, is named at its lying commit', async () => {
    const old = await chart(PROBE1)(BASELINE);
    const honest = await chart(PROBE1)(BUILD);
    const lying = old.seen.findIndex((c) => !c.foldsBack);
    expect(lying).toBeGreaterThanOrEqual(0);
    expect(witnessClause(honest.seen, old.seen, true)).toBe(names(lying));
  });

  it('the build with its admission cut commits 9.28.0’s bytes exactly — and is red all the same', async () => {
    const old = await chart(PROBE1)(BASELINE);
    const cut = await told(() => cutAdmission(BUILD), chart(PROBE1));
    expect(firstDifference(old.out, cut.out)).toBe('');
    const lying = old.seen.findIndex((c) => !c.foldsBack);
    expect(lying).toBeGreaterThanOrEqual(0);
    expect(cut.seen.map((c) => c.foldsBack)).toEqual(old.seen.map((c) => c.foldsBack));
    expect(witnessClause(old.seen, cut.seen, false)).toBe(names(lying));
  });
});

describe('every shape the witness must read', () => {
  const FORK: ChartProgram = { seed: [], stages: [[]], fork: { at: 0, children: [lie, lie] }, cfg };
  const SHAPES: Array<[string, Run]> = [
    ['a root key through the typed scope', chart(PROBE1)],
    ['a redacted field (obj.y under a redaction policy)', chart({ ...PROBE1, cfg: { ...cfg, policy: true } })],
    ['a nested path (obj/deep/k)', nested(nestedProbe(2, ''))],
    ['a run-namespaced key (runs/r1/k)', nested(nestedProbe(0, 'r1'))],
    ['a nested path under a run namespace (runs/r1/obj/deep/k)', nested(nestedProbe(2, 'r1'))],
    ['fork children, each in its own namespace', chart(FORK)],
  ];

  it.each(SHAPES)('%s: 9.28.0 lies, the build does not, and the cut build is caught', async (_shape, run) => {
    const old = await run(BASELINE);
    const honest = await run(BUILD);
    expect(old.seen.some((c) => !c.foldsBack)).toBe(true); // the shape is a real lie on 9.28.0
    expect(honest.seen.every((c) => c.foldsBack)).toBe(true);
    expect(witnessClause(old.seen, honest.seen, firstDifference(old.out, honest.out) !== '')).toBe('');
    const cut = await told(() => cutAdmission(BUILD), run);
    expect(firstDifference(old.out, cut.out)).toBe('');
    expect(witnessClause(old.seen, cut.seen, false)).toMatch(LIE);
  });

  it('a subflow’s seed is a commit like any other: its nested rows are read, and fold back', async () => {
    const SEEDED: ChartProgram = {
      seed: [],
      stages: [[]],
      sub: { at: 0, inner: [[]], seedObj: true, mergeObj: false, arrayReplace: false },
      cfg,
    };
    const { seen } = await chart(SEEDED)(BUILD);
    const seed = seen.find((c) => c.bytes.includes('obj\\u001fx'));
    expect(seed?.foldsBack).toBe(true);
  });
});

describe('a byte change that lies about nothing', () => {
  const CLEAN: ChartProgram = { seed: [], stages: [[{ t: 'set', k: 'a', v: 1 }]], cfg };
  /** The last row of a commit, said twice — a `set` replays to the same value. */
  const sayLastSetTwice = (payload: { trace: Array<{ verb: string }> }) => {
    const last = payload.trace[payload.trace.length - 1];
    if (last?.verb === 'set') payload.trace.push({ ...last });
  };

  it('is named: the build folds back, and so did 9.28.0 at that commit', async () => {
    const old = await chart(CLEAN)(BASELINE);
    const honest = await chart(CLEAN)(BUILD);
    expect(firstDifference(old.out, honest.out)).toBe('');
    expect(witnessClause(old.seen, honest.seen, false)).toBe('');
    const changed = await told(() => rewriteCommits(BUILD, sayLastSetTwice), chart(CLEAN));
    expect(changed.seen.every((c) => c.foldsBack)).toBe(true); // it lies about nothing
    expect(firstDifference(old.out, changed.out)).not.toBe('');
    const first = old.seen.findIndex((c, i) => c.bytes !== changed.seen[i]?.bytes);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(witnessClause(old.seen, changed.seen, true)).toBe(
      `commit ${first} differs, but 9.28.0's bundle there folded back`,
    );
  });
});

describe('the generative differentials, with the admission cut', () => {
  /** What a differential asks of one program: the clause over 9.28.0's run and the build's. */
  const verdict = async (
    run: Run,
    counted?: { programs: number; excluded: number; windowed: number },
  ): Promise<string> => {
    const a = await run(BASELINE);
    const b = await run(BUILD);
    // counted is supplied for EVERY normal run, and omitted only by the deliberate cut/replay phase below.
    // The cut controls retain their original native/fold/domain verdict and exact LIE message.
    if (counted) {
      const laws = b.buildLaws;
      if (!laws) throw new Error('Normal BUILD witness run has no measured law result.');
      if (laws.family === 'chart') {
        expect(laws.value.servedSharesLog).toBe('');
        expect(laws.value.editedGenerations).toBe(0);
        // The read-window law: stamps only on fork children, counted so the family must reach them.
        for (const w of laws.value.readWindows) expect(w.runtimeStageId).toMatch(FORK_CHILD);
        if (laws.value.readWindows.length > 0) counted.windowed += 1;
      } else if (laws.family === 'nested') {
        // Match the original NESTED differential: intentional mutable-read programs claim no zero here.
        if (laws.inContract) expect(laws.value.editedGenerations).toBe(0);
      } else throw new Error('Unknown measured BUILD witness-law family.');
    }
    // Under a policy the restored redaction law may serve MORE placeholders than 9.28.0 (fixture · `sameUnderLaw`).
    const redacted = a.redacted === true;
    const result = oracleVerdict(
      a.seen,
      b.seen,
      a.native,
      b.native,
      () =>
        !(counted && a.program && readerControl('chart', a.program, [a.out, a.seen], [b.out, b.seen])) &&
        firstDifference(a.out, b.out, redacted) !== '',
      redacted,
    );
    if (counted) {
      counted.programs += 1;
      if (result.excluded) counted.excluded += 1;
    }
    return result.broken;
  };

  const FAMILIES: Array<[string, fc.Arbitrary<{ run: Run; label: string }>]> = [
    ['NESTED', nestedProgramArb.map((p) => ({ run: nested(p), label: JSON.stringify(p) }))],
    ['CHART', chartProgramArb.map((p) => ({ run: chart(p), label: JSON.stringify(p) }))],
  ];

  it.each(FAMILIES)(
    '%s programs: green with the admission on, red within 200 programs with it cut',
    async (_family, arb) => {
      const counted = { programs: 0, excluded: 0, windowed: 0 };
      let count = true;
      const holds = fc.asyncProperty(arb, async ({ run }) => {
        const broken = await verdict(run, count ? counted : undefined);
        // Shrink the deliberate mutation to a genuine fold-back failure.
        // A typed Date difference from 9.28.0 cannot kill the mutant.
        return count ? broken === '' : !LIE.test(broken);
      });
      const options = { numRuns: 200, seed: 20261003 };
      await fc.assert(holds, options);
      assertDomainCount('witness:' + _family, counted.programs, counted.excluded, true);
      if (_family === 'CHART') expect(counted.windowed).toBeGreaterThan(0);
      count = false;
      const restore = cutAdmission(BUILD);
      try {
        const found = await fc.check(holds, options);
        expect(found.failed).toBe(true);
        const [minimal] = found.counterexample ?? [];
        expect(await verdict((minimal as { run: Run }).run)).toMatch(LIE);
      } finally {
        restore();
      }
    },
  );
});
