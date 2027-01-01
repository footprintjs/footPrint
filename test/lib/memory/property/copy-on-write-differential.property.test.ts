/**
 * Copy-on-write commit (9.29.0) — the DIFFERENTIAL: every byte a consumer
 * keeps is the same as on 9.28.0, the last release before copy-on-write.
 *
 * `footprintjs-baseline` is the PUBLISHED 9.28.0 (an npm alias, pinned
 * exactly in package.json and kept out of Renovate on purpose). Each property
 * generates a program (copy-on-write-fixture.ts), runs it on 9.28.0 and on
 * this tree's `src`, and compares field by field:
 *
 *   1. CHART programs (in contract) — the commit log in both encodings, live
 *      state, the fold base, the execution tree, subflow results, the
 *      redacted mirror and redacted subflow results, the fold at EVERY stop,
 *      every error. Two laws checked on the build alone: no container of the
 *      record is reachable from served state (D2), and no generation a stage
 *      saw was edited by a later commit.
 *   2. BORROWED programs (out of contract, dev mode) — reads mutated in place
 *      AFTER the stage's first write (M1/M2): rows, state, folds, execution
 *      tree and the borrowed-mutation warnings, identical (option D), but for
 *      one named law: a read is kept once for each object a key holds, so a
 *      stage that edits a read value in place and reads it again is said to
 *      have read what the state held (`engine/scenario/read-kept-once-law.ts`).
 *   3. NESTED programs — `StageContext` driven directly at nested and
 *      run-namespaced paths (the doors `/zod`, the subflow seed and
 *      merge-back and fork children use), reads interleaved with writes —
 *      in contract, and mutating reads after the first write. On an
 *      in-contract program the build must also edit no committed generation
 *      (each captured just before the next commit) — byte comparison alone
 *      cannot see a replay that edits the generation it builds on.
 *      Seed 102938 runs too: at its program 1,976 a read the working copy
 *      could not answer handed out committed state the diff base shared —
 *      an in-place edit moved the base, and the write-back recorded nothing
 *      (fixed: `TransactionBuffer · detachBase`).
 *   4. WRITE-BACK programs — that law on every run, not at one seed: a read
 *      after the first write that the working copy cannot answer (the stage
 *      deleted the key, or a write replaced a container above it), edited in
 *      place and written back with `set` or `merge` (fixture ·
 *      `writeBackProgram`). The same comparison and generation check as
 *      NESTED, minus M3 (skipped — see `writesThroughWriteBack`). The original
 *      pre-#124 recheck reached detachBase. Corrected same-frame hard-write
 *      reads return undefined before LIVE fallback, so the current fixed
 *      sample is judged by its native law, counted oracle domain, fold-back
 *      and existing generation checks rather than a required private copy.
 *
 * The pause/resume family lives in copy-on-write-pause-differential.property.test.ts.
 *
 * THE READ WINDOW (foottrace 1.13.0) is the one named change of the CHART family's record: a step's first
 * bundle carries `beganAt` (and `sawUntil` when it looked again) where another step committed while it
 * ran, and 9.28.0 cannot write either field. The fixture takes them out of the BUILD's bytes only, each
 * checked to sit beside another step's commit (`runChart` · `laws.readWindows`,
 * `../../engine/scenario/read-window-law.ts`). Here every stamp must be on a fork child (the one kind of
 * step these programs run side by side) and the fixed seed must reach some; the baseline's bytes are
 * compared as they are, so a stamp there would show as a difference.
 *
 * THE VIEW MARK (foottrace 1.14.0) is the second named change, and it reaches every family: a `set` row
 * the record's writer built on the stage's view carries `builtOnView: true` (a merge of a key and a write
 * inside it under 'delta'; rows read back because they would not fold, under either encoding), and
 * 9.28.0 cannot write it. The fixture takes the mark out of the BUILD's bytes only, in every family alike,
 * each checked to sit on a `set` row (fixture · `comparedRecord`, `../../engine/scenario/view-mark-law.ts`).
 * Here the NESTED and WRITE-BACK families' fixed seeds must reach marked rows, and no mark of theirs may
 * carry a `viewAt`: their stages run one after another, so no commit lands between a stage's first touch
 * and its own commit. The CHART family's fixed seed must reach some too. With the marks left in the
 * compared logs, that family passed and the two above failed: at its seed every commit that carries a
 * mark is one the writer read back, which differs from 9.28.0's anyway and which the witness explains,
 * while a NESTED or WRITE-BACK stage also gets a marked row at a commit whose bytes are otherwise
 * 9.28.0's. The BORROWED family is treated the same way and asked for no count. None of these tests
 * says WHERE a mark belongs (fixture, above `comparedRecord`).
 *
 * THE ADMITTED RECORD (9.30.0) changes the bytes of exactly the commits whose
 * rows did not fold back to what the stage read — and 9.28.0 wrote those rows
 * too. So every program's two runs are compared byte for byte, and where
 * they differ the WITNESS (fixture · `witnessClause`) must explain it: the
 * first commit at which the two logs differ is one where 9.28.0's bundle did
 * not fold back, and every commit the build made did. Each family's fixed
 * seed must reach explained differences and leave at least a quarter of its
 * programs byte-identical, so neither half of the clause is vacuous.
 *
 * THE WITNESS IS JUDGED TOO (F1b): scenario/copy-on-write-witness.test.ts
 * tells the build's buffer lies on purpose — C1 put back, a byte change that
 * lies about nothing — and requires the clause to name them, in every shape
 * these programs reach and as a generative property over them. The clause
 * stays at the FIRST differing commit of a run (after it the engines hold
 * different states, so a later difference may merely follow from it); the
 * pause legs, which restart from a checkpoint, are judged one by one in
 * copy-on-write-pause-differential.property.test.ts. The baseline stays
 * 9.28.0 (fixture header).
 *
 * Five hundred programs a family by default (seed 102938's sample is 2,000);
 * fixed seeds; `COW_DIFF_RUNS=<n>` changes every property's run count (the
 * release gate runs 6,000 chart programs; the recheck ran 3,000 write-back
 * programs per seed) and `COW_DIFF_SEED=<n>` replaces the fixed seeds with n,
 * n+1, n+2 (chart / borrowed / nested) and n+4 (write-back; the pause family
 * takes n+3) — a fresh sample. The recheck's 9,000 write-back programs:
 * `COW_DIFF_RUNS=3000 COW_DIFF_SEED=7297` (then 7298, 7299) `-t WRITE-BACK`.
 * Give a seed whenever you change the run count: with the fixed seeds the
 * out-of-domain counts are pinned for the default count only, and another
 * count is refused AFTER its programs have run ("Unmeasured fixed-seed
 * oracle-domain profile").
 * A counterexample prints the first differing field with both engines' bytes
 * around it.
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
import { appendFileSync } from 'node:fs';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { type Receipt, assertDomainCount } from '../../../helpers/readWitness.js';
import { withoutKeptOnce } from '../../engine/scenario/read-kept-once-law.js';
import { mayMoveIn } from './borrowed-edits.js';
import {
  type NestedProgram,
  type RecordLaws,
  type Tally,
  type Witnessed,
  type WriteBackProgram,
  BASELINE,
  borrowedProgramArb,
  BUILD,
  chartProgramArb,
  firstDifference,
  FORK_CHILD,
  nestedProgramArb,
  observing,
  observingSync,
  oracleVerdict,
  runBorrowed,
  runChart,
  runNested,
  runWriteBack,
  writeBackProgramArb,
  writesThroughStagedValue,
  writesThroughWriteBack,
  writesThroughWriteBackOrSet,
} from './copy-on-write-fixture.js';
import { readerControl } from './copy-on-write-reader-control.js';

const RUNS = Number(process.env.COW_DIFF_RUNS ?? 0);
const runs = (fallback: number) => (RUNS > 0 ? RUNS : fallback);
const SEED = process.env.COW_DIFF_SEED === undefined ? undefined : Number(process.env.COW_DIFF_SEED);
const seed = (family: number, fixed: number) => (SEED === undefined ? fixed : SEED + family);
const TIMEOUT = 3_600_000;

const tally = (): Tally => ({ programs: 0, explained: 0, outOfDomain: 0 });

/** One program's two runs, held to the witness clause (header: THE ADMITTED RECORD). */
function compare(
  p: unknown,
  base: Record<string, string>,
  baseSeen: Witnessed[],
  build: Record<string, string>,
  buildSeen: Witnessed[],
  seen: Tally,
  baselineNative: Receipt,
  buildNative: Receipt,
  checked = false,
): void {
  // Under a policy the restored redaction law may serve MORE placeholders than 9.28.0 (fixture · `sameUnderLaw`).
  const redacted = (p as { cfg?: { policy?: boolean } } | undefined)?.cfg?.policy === true;
  let diff = '';
  const { excluded, broken } = oracleVerdict(
    baseSeen,
    buildSeen,
    baselineNative,
    buildNative,
    () => {
      if (checked) return false; // The complete pair of outputs was checked separately.
      diff = firstDifference(base, build, redacted);
      return diff !== '';
    },
    redacted,
  );
  if (broken) throw new Error(`${broken}${diff ? `\n${diff}` : ''}\nprogram: ${JSON.stringify(p)}`);
  seen.programs += 1;
  if (excluded) seen.outOfDomain += 1;
  else if (diff) seen.explained += 1;
}

/**
 * The fixed seed reached both halves of the clause: some programs differ
 * (explained), and at least a quarter are byte-identical (the NESTED family,
 * merges at nested paths through primitives, differs in ~45%).
 * `COW_DIFF_TALLY=<file>` appends each family's tally to that file as a JSON
 * line.
 */
function bothHalvesReached(seen: Tally, family: string): void {
  if (process.env.COW_DIFF_TALLY)
    appendFileSync(process.env.COW_DIFF_TALLY, `${JSON.stringify({ family, ...seen })}\n`);
  assertDomainCount(
    'property:' + family,
    seen.programs,
    seen.outOfDomain,
    SEED === undefined || family === 'nested-102938',
  );
  if (SEED !== undefined) return; // a fresh seed's sample may not
  expect(seen.explained).toBeGreaterThan(0);
  expect(seen.programs - seen.outOfDomain - seen.explained).toBeGreaterThan((seen.programs - seen.outOfDomain) / 4);
}

/**
 * The view-mark law on one program of a `StageContext` family (header: THE VIEW MARK). The fixture has
 * checked each mark and taken it out of the compared bytes; what is left to say here is what these
 * programs can and cannot reach. Returns whether the program reached a marked row.
 */
function viewMarksOf(laws: RecordLaws, p: unknown): boolean {
  const marks = laws.viewMarks ?? [];
  for (const mark of marks) {
    if (mark.viewAt !== undefined) {
      throw new Error(
        `a view stamp on a stage that ran alone (${JSON.stringify(mark)})\nprogram: ${JSON.stringify(p)}`,
      );
    }
  }
  return marks.length > 0;
}

/** One NESTED program on both engines: bytes identical; on an in-contract program, no generation edited. */
function nestedAgrees(p: NestedProgram, seen: Tally): boolean {
  const [a, aSeen, aNative] = observingSync(BASELINE, () => runNested(BASELINE, p));
  const laws: RecordLaws = { editedGenerations: 0 };
  const [b, bSeen, bNative] = observingSync(BUILD, () => runNested(BUILD, p, laws));
  // M8 (pinned in copy-on-write-commit.test.ts): a write THROUGH a value the
  // same stage set no longer edits that value in place, so its retained
  // `stageWrites` entry is the value as written.
  if (writesThroughStagedValue(p)) {
    delete a.snapshots;
    delete b.snapshots;
  }
  compare(p, a, aSeen, b, bSeen, seen, aNative, bNative);
  if (!p.mutate && laws.editedGenerations !== 0) {
    throw new Error(`${laws.editedGenerations} committed generation(s) edited\nprogram: ${JSON.stringify(p)}`);
  }
  return viewMarksOf(laws, p);
}

/** One WRITE-BACK program on both engines — as `nestedAgrees`, M3 programs skipped (fixture · `writesThroughWriteBack`). */
function writeBackAgrees(p: WriteBackProgram, seen: Tally): boolean {
  fc.pre(!writesThroughWriteBack(p));
  const [a, aSeen, aNative] = observingSync(BASELINE, () => runWriteBack(BASELINE, p));
  const laws: RecordLaws = { editedGenerations: 0 };
  const [b, bSeen, bNative] = observingSync(BUILD, () => runWriteBack(BUILD, p, laws));
  if (writesThroughWriteBackOrSet(p)) {
    delete a.snapshots;
    delete b.snapshots;
  }
  compare(p, a, aSeen, b, bSeen, seen, aNative, bNative);
  if (!p.mutate && laws.editedGenerations !== 0) {
    throw new Error(`${laws.editedGenerations} committed generation(s) edited\nprogram: ${JSON.stringify(p)}`);
  }
  return viewMarksOf(laws, p);
}

/** The fixed seed's programs reached rows the writer built on a view: the law was met, not only passed by. */
function viewMarksReached(marked: number): void {
  if (SEED !== undefined) return; // a fresh seed's sample may not
  expect(marked).toBeGreaterThan(0);
}

describe('copy-on-write differential — 9.28.0 vs this build', () => {
  it('the baseline really is 9.28.0', async () => {
    const pkg = await import('footprintjs-baseline/package.json');
    expect((pkg as { version: string }).version ?? (pkg as any).default?.version).toBe('9.28.0');
  });

  it(
    'CHART programs: log (both encodings), state, mirror, subflow results, execution tree and the fold at every stop are identical',
    async () => {
      const seen = tally();
      // The read-window law (header): programs whose build record carried stamps, taken out by the fixture.
      let windowed = 0;
      // The view-mark law (header): programs whose build record carried marked rows, taken out the same way.
      let viewMarked = 0;
      await fc.assert(
        fc.asyncProperty(chartProgramArb, async (p) => {
          const [a, aSeen, aNative] = await observing(BASELINE, () => runChart(BASELINE, p));
          const [b, bSeen, bNative] = await observing(BUILD, () => runChart(BUILD, p));
          const checked = readerControl('chart', p, [a.out, aSeen], [b.out, bSeen]);
          compare(p, a.out, aSeen, b.out, bSeen, seen, aNative, bNative, checked);
          expect(b.laws.servedSharesLog).toBe('');
          expect(b.laws.editedGenerations).toBe(0);
          for (const w of b.laws.readWindows) expect(w.runtimeStageId).toMatch(FORK_CHILD);
          if (b.laws.readWindows.length > 0) windowed += 1;
          if (b.laws.viewMarks.length > 0) viewMarked += 1;
        }),
        { numRuns: runs(500), seed: seed(0, 20261001) },
      );
      bothHalvesReached(seen, 'chart');
      // The law was reached by the generated programs, not only passed by.
      expect(windowed).toBeGreaterThan(0);
      viewMarksReached(viewMarked);
    },
    TIMEOUT,
  );

  it(
    'BORROWED programs: a read mutated in place after the first write behaves as on 9.28.0, warnings included, but for the read kept once',
    async () => {
      const seen = tally();
      // The one named difference: what a stage is said to have read, when it edited that value in place
      // and read it again (`engine/scenario/read-kept-once-law.ts`). Asserted on each program, then taken out.
      let keptOnce = 0;
      await fc.assert(
        fc.asyncProperty(borrowedProgramArb, async (p) => {
          const [a, aSeen, aNative] = await observing(BASELINE, () => runBorrowed(BASELINE, p));
          const [b, bSeen, bNative] = await observing(BUILD, () => runBorrowed(BUILD, p));
          // Preserving the Date can also change the old sequence of reads. The
          // control records all reads and warnings, before any normalization.
          if (readerControl('borrowed', p, [a, aSeen], [b, bSeen])) {
            compare(p, a, aSeen, b, bSeen, seen, aNative, bNative, true);
            return;
          }
          const law = withoutKeptOnce(a, b, mayMoveIn(p));
          if (law.moved.length > 0) keptOnce += 1;
          compare(p, a, aSeen, law.build, bSeen, seen, aNative, bNative);
        }),
        { numRuns: runs(500), seed: seed(1, 20261002) },
      );
      bothHalvesReached(seen, 'borrowed');
      // The law was reached by the generated programs, not only passed by.
      expect(keptOnce).toBeGreaterThan(0);
    },
    TIMEOUT,
  );

  it(
    'NESTED programs: StageContext at nested and namespaced paths — reads, log, state and folds identical',
    () => {
      const seen = tally();
      let marked = 0;
      fc.assert(
        fc.property(nestedProgramArb, (p) => {
          if (nestedAgrees(p, seen)) marked += 1;
        }),
        { numRuns: runs(500), seed: seed(2, 20261003) },
      );
      bothHalvesReached(seen, 'nested');
      viewMarksReached(marked);
    },
    TIMEOUT,
  );

  it(
    'NESTED programs, seed 102938 (the review’s sample: a read served from live state after the first write) — identical',
    () => {
      const seen = tally();
      let marked = 0;
      fc.assert(
        fc.property(nestedProgramArb, (p) => {
          if (nestedAgrees(p, seen)) marked += 1;
        }),
        { numRuns: Math.max(runs(2000), 2000), seed: 102938 },
      );
      bothHalvesReached(seen, 'nested-102938');
      expect(marked).toBeGreaterThan(0); // this seed is fixed whatever COW_DIFF_SEED says
    },
    TIMEOUT,
  );

  it(
    'WRITE-BACK programs: a read served from live state after the first write, edited in place and written back — identical (B2)',
    () => {
      const seen = tally();
      let marked = 0;
      fc.assert(
        fc.property(writeBackProgramArb, (p) => {
          if (writeBackAgrees(p, seen)) marked += 1;
        }),
        { numRuns: runs(500), seed: seed(4, 7301) },
      );
      bothHalvesReached(seen, 'write-back');
      viewMarksReached(marked);
    },
    TIMEOUT,
  );
});
