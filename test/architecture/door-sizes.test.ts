/**
 * How much code each public door pulls in, measured on the BUILT package.
 *
 * WHY: "small core, lazy loading" is only real if a bundler can leave code out. This test bundles each
 * door of `dist/esm` with esbuild (foottrace, zod and Node built-ins external, minified) and holds every
 * size under a budget, so the numbers are repeatable and nothing grows back unnoticed. It also bundles a
 * minimal app (build one chart, run it): today that keeps almost all of the main door, because the
 * builder and the executor are classes whose methods reach every feature. A budget is today's measured
 * size plus about 3%. Lower a budget whenever a change makes a door smaller; never raise one without
 * saying why in the commit.
 *
 * Runs only from `npm run test:examples` (vitest.built-package-tests.ts), which builds first.
 */
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const EXTERNAL = ['foottrace', 'foottrace/*', 'zod', 'node:*', 'worker_threads', 'fs', 'path', 'crypto'];

/**
 * Minified bytes, measured 2026-11-10 at v11.2.0 plus the audit fixes, with about 3% headroom then.
 *
 * 2026-11-11: the three doors that carry the engine (index, advanced, detach) and the minimal app each
 * moved up by 4,000. That is what recording a subflow mount's reads costs: the view a mapper is handed
 * (`engine/handlers/mapperScope.ts`, 2,293 bytes) and the mount's read doors on `StageContext`, measured
 * at 3,907 to 3,995 more bytes per door. In bytes the headroom is what main had left that day, which
 * was no longer 3%: between 1.3 and 2.2% on these four. The other doors did not move.
 *
 * 2026-11-12: `advanced` moved up by 1,500 and `zod` by 600. That is what a redaction leak fix costs
 * (a mark ends only where its value lives, and only when the delete has landed: `memory/markPlaces.ts`,
 * `RedactionRule` · `landed` / `unmark`, `StageContext` · `endMarksOfLandedDeletes`, the fan-out's
 * hold): measured at 1,418 more bytes on `index`, `advanced` and the minimal app, 1,465 on `detach` and
 * 575 on `zod`. `advanced` had 73 bytes of room left on main and `zod` 503, less than the fix needs, so
 * those two budgets follow; the others still fit. That leaves `advanced` 155 bytes of room: the next change to
 * that door has to make room or raise it again, with its reason.
 *
 * 2026-11-12, later: the three doors that carry the engine (index, advanced, detach) and the minimal app
 * each moved up by 12,200, and `zod` by 600. That is what following a hidden object costs
 * (`memory/selectedObjects.ts`, `memory/hiddenObjectTrail.ts` and `memory/servedPlaces.ts`: a stage
 * remembers what it read under a hidden name, and every value it writes is searched for it, when it is
 * written and once more at commit; the second search has to tell what was put in after the write from
 * what was there, which is about 3,000 of the bytes; what a stage keeps of each write and what it takes
 * from its input are looked at too, about 2,700; and no step may cost the square of the hidden places
 * under a key, which is about 1,000: a list of paths is read once, and the walk that serves a record
 * asks a node's targets once, `memory/pathTargets.ts`, which `zod` carries too): measured at 12,065
 * more bytes on `index` and the minimal app, 12,072 on `advanced`, 12,215 on `detach`, 951 on `zod`
 * and 22 on `recorders` (which still fits). `advanced` has 283 bytes of room after it, `zod` 177.
 *
 * 12.2.0: the default-off subflow output-handoff capture adds the bounded mapper observer
 * (`engine/handlers/outputHandoff.ts`), the staged-write/commit-boundary tap (`memory/commitTap.ts`)
 * and its native-address/privacy wiring. These are reached through the engine classes even when a
 * minimal app leaves capture off. With the same locked esbuild 0.28.2 and Node 24.21.0, baseline
 * eec350f measured index 400,295, advanced 226,580, detach 309,818 and minimal app 377,032; the
 * candidate measures 404,933, 230,962, 314,537 and 381,670 respectively. Increase only these four
 * budgets by their measured additions, rounded up to 100 bytes: 4,700 / 4,400 / 4,800 / 4,700.
 * This preserves their prior remaining headroom with only 18–81 bytes extra from rounding; it does
 * not reset them to 3%. Recorders, trace, sinks and zod measured byte-identically and keep their budgets.
 *
 * Stage-error privacy: execution-scoped source validity, native pending-failure receipts and retained
 * error-envelope projections add code to doors carrying the redaction rule or engine. At c4fb5295,
 * unchanged checkout CI on Node 22 and 24 with locked esbuild 0.28.2 measured index 411,845,
 * advanced 237,859, detach 321,920, zod 74,962 and minimal app 388,582 bytes. The accepted allowance
 * is only the next 100-byte ceiling for those five measurements, leaving 55 / 41 / 80 / 38 / 18 bytes
 * of headroom. Recorders, trace and sinks remain within their existing budgets and keep them. The
 * bundling options, size assertions and source-file size ratchets are unchanged.
 *
 * Engine 13 nested read provenance: the opt-in member observer, native tracked-read ports and
 * immutable encoding policy add 1,295 bytes to index/advanced/minimal and 413 to detach. With locked
 * esbuild 0.28.2, Node 24.21.0 and identical external/bundling options, the pure heading d688a181
 * measures 411,845 / 237,859 / 321,920 / 388,582; candidate 7cf1ad9e measures
 * 413,140 / 239,154 / 322,333 / 389,877. Set only those four to the next 100-byte ceiling, leaving
 * 60 / 46 / 67 / 23 bytes of room. Recorders, trace, sinks and zod are byte-identical and keep their
 * budgets. Foottrace itself remains external; the added bytes are engine wiring reached by its classes.
 *
 * Native subflow provenance: the opt-in capture wiring is reachable through the engine classes.
 * Current built-package checks on both supported Node versions measure index 415,167, advanced
 * 240,601, detach 324,320, zod 75,235 and the minimal app 391,904 bytes with the same bundling recipe.
 * The approved budgets are only the next 100-byte ceilings for these measurements, leaving
 * 33 / 99 / 80 / 65 / 96 bytes of room. The optional capture door keeps its separate 12,000-byte
 * ceiling. Recorders, trace, sinks, the source-file ratchets and all size assertions are unchanged.
 *
 * 2026-11-17 combined native read authority and subflow provenance: both Node 22 and 24 checks at
 * dd621293 measure index 415,918, advanced 241,351, detach 325,323, zod 75,782 and the minimal app
 * 392,655 bytes with this unchanged bundling recipe. The approved combined budgets are only the
 * next 100-byte ceilings, leaving 82 / 49 / 77 / 18 / 45 bytes of room. The private original-owner
 * admission and capture association remain separate facts; their eager snapshots and existing
 * runtime behavior are preserved. Other package budgets and source-file size ratchets are unchanged.
 *
 * Unset read names: detaching the snapshot's read map and emitting the optional names list
 * measures 416,263 bytes on index, 241,470 on advanced, 325,442 on detach and 392,774 in the minimal
 * app with the locked esbuild 0.28.2 on Node 24.21.0. Only index exports the new reader.
 * These four ceilings follow the measurements to the next 100 bytes with the same size gate.
 * Review revision: keep the read names consistent with capture redaction before freeze. Under
 * the same recipe, index measures 416,659 bytes, detach 325,837 and the minimal app 393,169.
 * These three ceilings follow the measurements. Advanced and trace still fit their ceilings.
 * Following later whole-key marks in snapshot copies adds 110 bytes to the engine doors and
 * minimal app. Set the affected ceilings to the next 100 bytes.
 * Keeping the original address of unset nested reads adds 212 more bytes to these entries.
 *
 * Explain v3: the runtime adds per-log boundaries, redaction admission, and known nested-read and
 * transport gap hooks. The default doors still exclude the optional capture backends. With pinned
 * esbuild 0.28.2 and Node 24.21.0, stage-one 6372c0cf measures 415,918 / 241,351 / 325,323 /
 * 75,782 / 392,655 (index, advanced, detach, zod and minimal app). The v3 wiring measures
 * 421,330 / 245,301 / 329,867 / 75,933 / 398,070. Set only those ceilings to the next 100 bytes.
 * The explain door measures 14,535 bytes and carries its own 14,600-byte ceiling. Other ceilings
 * and the bundling recipe remain unchanged.
 *
 * Expanded Mermaid subflows add a static-graph walker and label unresolved loop targets.
 * Against a6a1fdf3, locked esbuild 0.28.2 on Node 24.21.0 measures the main
 * door at 417,102 bytes (+1,184) and the minimal app at 393,839 bytes (+1,184). Only these two
 * ceilings move to the next 100 bytes. Every other door is byte-identical.
 *
 * Combined main and explain witness measurements give 423,141 for index, 245,724 for advanced
 * and 399,881 for the minimal app. Detach uses the prior 329,867-byte measurement plus this
 * revision's 650-byte increase to account for the platform gap in local measurement.
 * The optional explain door still fits its ceiling at 14,598 bytes.
 *
 * Serving a child's note under the live redaction rule adds 531 bytes to index, detach and the
 * minimal app, and 328 bytes to the explain door. Clean builds with locked esbuild 0.28.2 on Node
 * 24.21.0 measure 423,672 / 331,060 / 400,412 / 14,926 bytes. Only those four ceilings move to the
 * next 100 bytes. The ordinary run adds no work to a stage or reactive trap.
 *
 * Raw nested-read exits report one gap per log. With the same build and bundler, index, advanced,
 * detach, the minimal app and explain measure 424,604 / 246,661 / 331,671 / 401,350 / 15,080 bytes.
 * Only those ceilings move to the next 100 bytes. Ordinary index reads use the selected allowlist
 * directly, without a per-read test for the explain callback.
 *
 * Rechecking the combined tree from the verified revision 5 package with the merged main files
 * gives 418,183 for index, 241,811 for advanced, 323,875 for detach and 394,693 for the minimal app.
 * Hosted Node 22 and 24 both measure detach at 326,177 bytes. Its ceiling follows that measurement.
 *
 * The #229 explain and #230 unset-read names sources together measure 425,685 bytes for index,
 * 247,121 for advanced, 332,525 for detach and 402,204 for the minimal app on Node 24.21.0 with
 * locked esbuild 0.28.2. Round only those ceilings to the next 100 bytes. The other doors fit
 * their existing ceilings, including trace at 46,212 and explain at 15,080.
 *
 * Skipping loop-reference stubs in the runtime index and DFS adds 37 bytes to index.
 * The same recipe measures 425,722 bytes. Only this ceiling moves to the next 100 bytes.
 *
 * Complete default Mermaid drawings track concrete placements and reserve the first loop target.
 * Against b03e71b94abc, the same bundling recipe measures index at 418,275 bytes and the minimal
 * app at 394,785 bytes, each up by 92 bytes. Only these two ceilings move to the next 100 bytes.
 * Against the 14.1.0 main b34ecbc42013, index grows from 425,722 to 425,814 bytes and the minimal
 * app from 402,241 to 402,333 bytes. Both grow by 92 bytes and retain the same rounding rule.
 *
 * The stage snapshot extraction adds the private frame reader and prototype delegation.
 * Compared with 4c65fae16b78, the same recipe (esbuild 0.28.2,
 * Node 24.21.0) measures index 425,814 → 426,166, advanced 247,158 → 247,507, detach
 * 332,562 → 332,963 and minimal app 402,333 → 402,685 bytes. Only these four ceilings move
 * to the next 100 bytes. The other six measurements are unchanged.
 *
 * The standalone chart documentation exports add 2,733 bytes to the full index
 * bundle (426,166 → 428,899). A minimal app omits the documentation and still
 * measures 402,685 bytes. Only the index ceiling moves to the next 100 bytes.
 *
 * Outside-input declarations and native-call commit stamps add builder validation, safe graph
 * copying, and execution-local recording. With the same external dependencies and minifier,
 * the measured sizes are 429,734 bytes for index, 250,088 for advanced, 335,243 for detach,
 * 76,173 for zod, and 406,222 for the minimal app. Each affected ceiling rounds up to the
 * next 100 bytes. The other five ceilings stay fixed.
 *
 * With outside-input evidence and chart documentation together, the index measures
 * 432,467 bytes in the same recipe. The minimal app remains 406,222 bytes. Only the
 * index ceiling moves to account for the chart documentation exports.
 */
// The published recording writer measures 18,094 bytes in the Node-only sinks door. Adding the
// published reader, its admitted scope and prefix selection, and the bounded JSONL decoder measures
// 26,684 bytes with locked esbuild 0.28.2. Round only this door to the next 100 bytes.
// The declared-attempts entry point owns the settlement admission and comparison code (3,815 bytes).
// Core retains only the optional native invocation, write and commit bridge. Measured from the same
// engine base: index 432,467 → 433,635, advanced 250,088 → 251,256, detach 335,243 → 336,411,
// zod 76,173 → 76,607 and the minimal app 406,222 → 407,390 bytes.
// The shared decision record: `decide()`, `select()`, the retry table and `decideFromFacts` share one first-match core
// and one row assembler (`filter/firstMatch.ts`), and the attempt runner bounds its own loop at the ceiling. With
// locked esbuild 0.28.2 on Node 24.21.0, e7949bc7 → candidate measures index 433,471 → 435,405 (+1,934: the three new
// functions, the fact reader and its up-front refusals), advanced 251,092 → 251,604 (+512), detach 336,247 → 336,793 (+546), zod
// 76,642 → 77,154 (+512) and the minimal app 407,226 → 407,738 (+512); the other doors are byte-identical. This machine
// measures 164 bytes below the hosted numbers above on index, advanced, detach and the minimal app, so those ceilings
// are the hosted measurement plus the increase, and zod (35 bytes above) is its local measurement, each rounded up to
// the next 100 bytes.
// Synchronous decision rules refuse promises and thenables in the shared evaluator. Rejection observation
// checks the native prototype, constructor and species before calling then, and leaves custom settlement to callers.
// The paired current-main build (3dceb631) on Node 24.21.0 and esbuild 0.28.2 measures index +1,001,
// advanced +1,001, detach +1,009, zod +1,001 and minimal app +1,001 bytes. Add the growth to the hosted
// references above (435,569 / 251,768 / 336,957 / 407,902 for index, advanced, detach and minimal app) and
// round 436,570 / 252,769 / 337,966 / 408,903 up to the next 100. Zod rounds its larger local 78,155 to 78,200.
// The opt-in skipped-writer adapter adds only native evidence lifecycle hooks to the default doors.
// On c3803c20 with locked esbuild 0.28.2 and Node 24.21.0, index +416, advanced +70, detach +473,
// and the minimal app +416 bytes. The preceding hosted estimates plus this measured growth yield
// 436,986 / 252,839 / 338,439 / 409,319, rounded up to the next 100. The other doors are byte-identical.
// Checking declared writes against the sealed log raises the optional door from 27,205 to 27,841 bytes.
// Round up to the next 100. The validator is reachable only from the optional door.
// Same-executor child evidence retains a separate archive and checks historical disclosure before serving.
// With the same compiler and bundler, the paired base adds 1,844 / 699 / 1,926 / 1,838 bytes to index,
// advanced, detach and the minimal app. Use the higher hosted base estimates above and round up to the
// next 100 bytes. All other doors are byte-identical.
// A decider whose returned id names no branch now says so in its event, narrative line and control edge
// (`engine/handlers/decisionFallback.ts`, 681 bytes, the served id and the dev-mode warning; the rest is the wording).
// Against bac1dbd9 with locked esbuild 0.28.2 and Node 24.21.0: index 438,783 → 440,181, advanced 253,140 → 254,412,
// detach 336,977 → 338,460, recorders 53,019 → 53,471, trace 45,867 → 46,185. The first two had 117 and 460 bytes of
// room, so only those two ceilings move, to the next 100 bytes.
// A stage that asks twice gets each answer back by its question (`pause/answers.ts`, about half of it; the rest is the
// checkpoint field, its check and the dev-mode warning). Against e630b22e with the same tools: index 440,181 → 441,938,
// advanced 254,412 → 254,673, detach 338,460 → 340,251. Only the first two pass their ceilings, so only those move.
// An `outputMapper` result keeps its Dates, Maps and lists (`SubflowInputMapper.ts`, +87 bytes). Against 4d10893b with the
// same tools: index 441,938 → 442,025, advanced 254,673 → 254,760. Those two ceilings move, to the next 100 bytes.
// With `failFast` the first failure stops the other branches (`engine/handlers/stopSignal.ts` and the places that hand its
// signal to stages, mounts and branch hops; about 500 bytes). Together with the change above, against 4d10893b with the same
// tools: index 441,938 → 442,627, advanced 254,673 → 255,356, detach 340,251 → 341,000. Those three ceilings move, to the
// next 100 bytes.
// A resume inside a branch gives the table of branches again (`engine/handlers/branchTables.ts`, 1,936 bytes; which tables a
// resumed level still owes, 1,037; the checkpoint field and its check, 1,053; wiring, about 600). Against f740e967 with the
// same tools: index 442,616 → 447,248, advanced 255,345 → 259,828, detach 340,989 → 345,677. Storing only text and numbers
// of a failed branch's error, and one entry per fan-out, adds about 350 more: 447,602, 260,182 and 346,026. Those three
// ceilings and the minimal app's move, to the next 100 bytes.
// A lazy mount may load its chart with `import()`: index 447,871, advanced 260,451, detach 346,385. A per-item fan-out may
// run a few branches at a time (`engine/handlers/inTurn.ts`, the builder's check, the budget's rounds): 448,843, 261,163
// and 347,135. Those three ceilings move, to the next 100 bytes.
// A step may keep its error and go on (`errors/caughtError.ts`, most of it the reasons a rule is refused;
// `engine/handlers/keptError.ts`; the rest is the builder's doors, the mount's half and the fan-out's): index 453,726,
// advanced 265,277, detach 351,017 and the minimal app 419,143. Those four ceilings move, to the next 100 bytes.
// Three functions of 313 to 534 lines are now files of small steps (`engine/handlers/mount/`, `builder/retryLoop/`, the
// steps of `FlowchartTraverser`). No behaviour changed: what is new is the functions' own heads and the names they hand
// on. Index 453,733 → 457,325, advanced 265,284 → 268,157, detach 351,024 → 354,121, the minimal app 419,150 → 422,741.
// Those four ceilings move, to the next 100 bytes.
// A mapper that fails is the failed step it belongs to, and its record says so (`engine/handlers/mount/failedMapper.ts`,
// 441 bytes; what `SubflowInputMapper` asks of it, 394; the refusal of a question asked in a mapper, 134). A result that
// cannot be stored is taken back while the mount's reads stay (`StageContext · takeBackWrites`, 287). A sub-flowchart that
// finished inside a paused one is listed with the others (`mount/exit.ts`, 139). Against 518a7557 with the same tools:
// index 457,325 → 458,588, advanced 268,157 → 269,491, detach 354,121 → 355,466, the minimal app 422,741 → 424,004. Those
// four ceilings move, to the next 100 bytes with at least 20 to spare.
// A child run takes its parent's tables by reference instead of copying them (`engine/traversal/runTable.ts`, 1,273 bytes;
// `engine/traversal/persistentMap.ts`, 784; the rest is the traverser asking them). Against 8774abeb with the same tools:
// index 458,588 → 460,794, advanced 269,491 → 271,697, detach 355,466 → 357,748, the minimal app 424,004 → 426,210. Those
// four ceilings move, to the next 100 bytes with at least 20 to spare.
// A resume inside a branch goes on in the branch's own place (`engine/handlers/resumedBranch.ts`, 682 bytes; which place
// that is, read from the chart, `ResumeEntry.ts`, 431; the rest is the traverser, the executor and the mounts asking it).
// Against 421ec1d1 with the same tools: index 460,794 → 462,218, advanced 271,697 → 273,056, detach 357,748 → 359,264, the
// minimal app 426,210 → 427,634. Those four ceilings move, by the same rule.
// A stage that calls `$break` and then asks stops the run with an error (`pause/refusedQuestion.ts`, most of it the text
// that says what to do; the rest is `StageRunner` and `attempt/runner.ts` asking it, and the attempt's own reason for the
// stop). The app's logger cannot take a step's error away (`engine/guardedLogger.ts`). With the same tools: index 462,218 →
// 463,496, advanced 273,056 → 274,324, detach 359,264 → 360,590, the minimal app 427,634 → 428,912. Those four ceilings
// move, by the same rule.
// A resumed branch that fails is handled as its fan-out handles any failed branch (`engine/handlers/branchFailure.ts`; who
// carries on after it, `resumedBranch.ts`), and a step can refuse its answer (`scope/refuseAnswer.ts`,
// `pause/answerRefusal.ts`, `engine/handlers/refusedAnswer.ts`); the rest is the entry, the traverser, the stage, the
// attempt runner and the fan-out asking them. Against a1e1429c with the same tools: index
// 463,496 → 466,657, advanced 274,324 → 276,799, detach 360,590 → 363,248, the minimal app 428,912 → 431,435. Those four
// ceilings move, by the same rule.
// A question asked inside a lazy chart can be answered: the chart is loaded before the resume is planned
// (`engine/traversal/chartsOnPath.ts`; the rest is the plan and the entry handing it on). Against 0c83a3f1 with the same
// tools: index 466,657 → 467,849, advanced 276,799 → 276,934, detach 363,248 → 364,509, the minimal app 431,435 →
// 432,627. Those four ceilings move, by the same rule.
// A question asked in an item of `addParallelForEach` can be answered: the pause saves the items that wait and what the
// finished ones gave (`engine/handlers/batchItem.ts`; the rest is `chartsOnPath.ts` making their charts, the tables, the
// per-item step taking the results, and the check of the stored field). Against 2974cf60 with the same tools: index
// 467,849 → 472,708, advanced 276,934 → 280,562, detach 364,509 → 369,459, the minimal app 432,627 → 437,485, and zod
// 78,191 → 78,221 (a pause carries what the finished items gave). Those five ceilings move, by the same rule.
// The step that stores the results after a question says what its record does not lead to (`ParallelForEachHandler.ts`).
// Against d6b66e42 with the same tools: index 472,708 → 472,808, advanced 280,562 → 280,662, detach 369,459 → 369,559,
// the minimal app 437,485 → 437,585. Those four ceilings move, by the same rule.
// A drawing gives a stage whose id is a Mermaid command another id (`runner/mermaidIdOf.ts`, most of it the sixteen words).
// Against 880d06a1 with the same tools: index 472,808 → 473,047, the minimal app 437,585 → 437,824. The other doors are
// byte-identical. Those two ceilings move, by the same rule.
const BUDGET_BYTES: Readonly<Record<string, number>> = {
  index: 473_100,
  advanced: 280_700,
  'declared-attempts': 4_000,
  recorders: 55_000,
  // Optional worker protocol, dispatch and acknowledgement tracking. No Node runtime imports.
  // Raised from 6,400 for the sending-side waiting list (`maxWaiting`), measured at 6,782.
  'worker-recorders': 7_000,
  trace: 46_500,
  detach: 369_600,
  sinks: 26_700,
  'skipped-writers': 27_900,
  zod: 78_300,
};
const MINIMAL_APP_BUDGET_BYTES = 437_900;

const MINIMAL_APP = `
import { flowChart, FlowChartExecutor } from './dist/esm/index.js';
const chart = flowChart('A', (scope) => { scope.x = 1; }, 'a').build();
new FlowChartExecutor(chart).run();
`;

// A parsed module can be tree-shaken. Only bytes that reach the consumer count.
const OPT_IN = ['/lib/decide/derive/', '/lib/scope/derivation.js', '/lib/capture/mutationDiagnostics.js'];

async function bundledBytes(options: Parameters<typeof build>[0], excluded: string[] = []): Promise<number> {
  const result = await build({
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    treeShaking: true,
    platform: 'neutral',
    external: EXTERNAL,
    logLevel: 'silent',
    ...options,
    metafile: true,
  });
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (excluded.some((part) => file.replaceAll('\\', '/').includes(part))) {
        expect(bytesInOutput, `${file} leaked into ${options.entryPoints ?? 'minimal app'}`).toBe(0);
      }
    }
  }
  return result.outputFiles![0].contents.length;
}

describe('door sizes (built package)', () => {
  it('the explicit optional subflow-capture door stays under its own 12KB ceiling', async () => {
    const bytes = await bundledBytes({ entryPoints: ['dist/esm/subflow-capture.js'] });
    console.log(`subflow-capture: ${bytes} bytes`);
    expect(bytes, `subflow-capture: ${bytes} bytes`).toBeLessThanOrEqual(12_000);
  });
  it('the explicit explain door stays under its own 15.1KB ceiling', async () => {
    const bytes = await bundledBytes({ entryPoints: ['dist/esm/explain.js'] });
    expect(bytes, `explain: ${bytes} bytes`).toBeLessThanOrEqual(15_100);
  });
  it.each(Object.keys(BUDGET_BYTES))('the %s door stays under its budget', async (door) => {
    const excluded =
      door === 'zod'
        ? [...OPT_IN, '/lib/memory/StageContext.js']
        : door === 'advanced' || door === 'detach'
        ? OPT_IN
        : [];
    const bytes = await bundledBytes({ entryPoints: [`dist/esm/${door}.js`] }, excluded);
    expect(bytes, `${door}: ${bytes} bytes`).toBeLessThanOrEqual(BUDGET_BYTES[door]);
    // A door that shrank by a fifth deserves a lower budget: fail loudly so the budget follows the code down.
    expect(bytes, `${door}: ${bytes} bytes is far below its budget; lower the budget`).toBeGreaterThan(
      BUDGET_BYTES[door] * 0.8,
    );
  });

  it('a minimal app (one chart, one run) stays under its budget', async () => {
    const bytes = await bundledBytes(
      { stdin: { contents: MINIMAL_APP, resolveDir: process.cwd(), loader: 'js' } },
      OPT_IN,
    );
    expect(bytes, `minimal app: ${bytes} bytes`).toBeLessThanOrEqual(MINIMAL_APP_BUDGET_BYTES);
    expect(bytes, `minimal app: ${bytes} bytes is far below its budget; lower the budget`).toBeGreaterThan(
      MINIMAL_APP_BUDGET_BYTES * 0.8,
    );
  });
});
