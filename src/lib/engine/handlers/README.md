# engine/handlers/ — the specialists the traverser hands each node shape to

One class per concern, built by the traverser's constructor from `HandlerDeps` (`../types.ts`) — `StageRunner`, `NodeResolver`, `ChildrenExecutor`, `SelectorHandler`, `DeciderHandler`, `ContinuationResolver`, `ParallelForEachHandler`, `SubflowExecutor` — beside four helpers that are not built from it (`RuntimeStructureManager`, `ResumeEntry`, and the functions in `SubflowInputMapper` and `servedSubflowResults`). They own what happens *at* a fork, a decider, a loop edge, a subflow mount or a resume entry; the walk itself — one step per kind of node, the trampoline, `executeStage` and its retry loop — stays in `../traversal/FlowchartTraverser.ts`.

| File | Owns |
|---|---|
| `StageRunner` | running one stage function: scope from the factory, the protection proxy, streaming callbacks |
| `NodeResolver` | DFS lookup by id (loop targets) and subflow-reference resolution |
| `ChildrenExecutor`, `SelectorHandler`, `DeciderHandler` | parallel fan-out (`allSettled`, or fail-fast) · filtered multi-choice fan-out · single-choice branching |
| `failStage` | what happens when a stage throws: its writes are committed, then a pause goes to `onPause` and anything else to `onError` and then the logger (the app's own code: one that throws must not take the event with it). The linear, decider, selector, `parallelForEach` and lazy-mount paths all end here. It answers whether the run goes on |
| `keptError` | `catchError`: which failures a step keeps, the error it stages on its own frame before its commit, and taking its own earlier one away (`CaughtError.caughtBy` says whose it is, so steps may share a key). `failStage` asks it for a step's own failure; `SubflowExecutor` and `ParallelForEachHandler` ask it for one that the work below them has already reported |
| `lazyChart` | asking a lazy mount for its chart: the chart itself, or a promise of it raced with the stop signal |
| `stopSignal` | what stops the work under a frame: the run's signal, or the stop of the fail-fast fan-out it is in |
| `ParallelForEachHandler` | dynamic fan-out: one generated subflow branch per item, `<stageId>~<index>` |
| `inTurn` | running pieces of work at most N at a time, in the order given. `ChildrenExecutor` uses it when a `parallelForEach` has `concurrency`: a branch whose turn has not come has not begun, and one that fails stops the others before it gives its place on |
| `ContinuationResolver` | back-edges and dynamic `next`: iteration counting (`DEFAULT_MAX_ITERATIONS`), `onLoop` |
| `mapperScope` | what a subflow mapper is handed in place of the parent's state: a view of its root keys whose reads are tracked as the MOUNT's reads (`StageContext · readLiveRoot`). WHY: a mapper handed the state itself left no trace, and the walk back stopped at every mount. WHY a proxy that is closed after the mapper: the view must cost what the mapper reads, not what the state holds, and a view kept past its mapper would be a read on no step's record |
| `handoff.ts` / `handoff/` | Independent mapped-input and generated fanout observation, with adjacent tests and bounded parent collection metadata; native inventories always remain partial |
| `mappedInput` | Detach mapped values from parent state and evaluate result getters before the parent view closes; whole helper units moved from the mount executor |
| `mountAddress` | where a mount writes: at its parent's address |
| `SubflowExecutor`, `mount/`, `SubflowInputMapper` | the isolation boundary: a fresh `ExecutionRuntime`, `inputMapper` seeds, `outputMapper` merges back. `executeSubflow` is the order of the steps; each step is a file of `mount/`: `mount.ts` (what one mount is, `enterMount`), `input.ts`, `child.ts` (the run inside), `output.ts` (the merge-back), `exit.ts` (the break it passes on, the result it files); `servedSubflowResults` picks the state a result serves under `getSnapshot({ redact: true })` |
| `ResumeEntry`, `RuntimeStructureManager` | a resume's one-shot re-entry · the run's structure, and `computeNodeType`, the one flag → node-type mapping |

**The laws.**

- *Handlers never import the traverser.* They take its entry points as callbacks (`ExecuteNodeFn`, `RunStageFn` in `types.ts`), which is what lets the traverser import them.
- *Two doors per dispatcher.* `DeciderHandler.prepareDispatch` (runs the decider stage) and `ContinuationResolver.resolveTarget` (a loop edge or dynamic next) each resolve their target **without executing it**, so the trampoline takes a branch or a loop edge as a flat hop, and a loop whose decider has no continuation of its own stays flat on the stack (`test/lib/engine/traversal/trampoline.test.ts`); a decider that does have a `next` nests instead — see the known gap in [`../traversal/`](../traversal/README.md). `handleScopeBased` and `resolve` execute it for direct callers.
- *A decider commits before it resolves its branch*, so its writes are in the log when `onDecision` fires.
- *A selector-body `$break(reason?)` finishes and commits its stage, then stops before selecting children.* It emits `onStageExecuted` with `stageType: 'selector'`, then `onBreak` at the selector's own runtime id; it does not emit `onSelected`. It returns `undefined` (no branch result), so `SubflowExecutor` can pass its committed state to an `outputMapper`; a completed selection of zero children still returns `{}`. `breakFlag.ts · createBreakHandler` keeps the first explicit reason for selector and linear stages, including an empty string. The traverser skips the selector's continuation; selected-child breaks remain branch-local.
- *A mount records its own acts (R13).* The `outputMapper` merge-back is staged and committed on the MOUNT's frame — for a branch or fork-child mount at its parent's address (`StageContext · useAddressOf`), so the values land where they always did — and the subflow's seed (`history[0]`) is stamped with the mount's `stage` / `stageId` / `runtimeStageId`. So `findLastWriter` names the mount, `causalChain` reaches the mount's commit, and `timeTravel` folds the merge-back into the mount's stop. Through 9.33.0 the merge-back carried the stage before the mount (or the decider) and the seed carried `''` (`test/lib/slice/nested-rows.engine.test.ts`).
- *A mapper only reads.* The view (`mapperScope`) hands out the live committed values, so a change inside one (`parent.profile.name = 'x'`, `parent.list.push(1)`) edits committed state itself and no row records it. Stopping that would mean wrapping every value a mapper reads, which is the cost the view exists to avoid. So it is reported, as it is for a stage: in dev mode each mapper CALL is judged when it ends (`mapperEdits.ts`). The first read of an object-valued key in the call takes a copy; at the end the copy is held against the object, and a difference names the mount, the mapper, the key and the path. WHY per call and not at the mount's commit: a mapper runs in one go, so a difference is its own doing, while a mount stays open for the whole run of its subflow; judged at the commit, a mount that only read a value was blamed for a parallel sibling's edit, and an edit could be hidden by the merge-back's own read (both shown by the second reader of the first cut). When the run has a redaction rule that selects anything, the report names the key and not the place inside it: a path is made of the value's own field names, which are part of the value, and a value can be selected in more ways than by its key's name. Not reported: a value kept from one call and changed in a later one, and a value that cannot be copied (`test/lib/engine/unit/mapperEdits.test.ts`, `test/lib/engine/scenario/mapper-reads.test.ts`).
- *A load that fails is a failed step.* A lazy mount's resolver may give a promise, so a child chart can come from `import()`. When it throws, rejects or gives something that is not a chart, the mount commits, `onError` fires at the mount's own id, and the original error goes on. WHY: no event named the mount before, so in a best-effort fork only the logger and the fork's own result said that a branch never ran. A chart that is already there is not awaited: one more await would change the order in which parallel siblings commit (`test/lib/engine/scenario/lazy-import.test.ts`).
- *A resume re-enters once.* `ResumeEntry`'s stand-in is only where the resumed traversal starts, never a node an id resolves to (`test/lib/pause/resume-real-chart.property.test.ts`).
- *A fail-fast fan-out stops its branches, then ends.* The first child to fail aborts the signal its siblings run under (`stopSignal.ts · siblingStop`), and the fan-out rejects with that first error once all of them have ended. WHY: a run that rejected at once went on committing, and wrote to its record after the `closed` entry. The stop travels on the frames (`StageContext.stopSignal`, inherited, and handed to a mounted subflow's root frame), because the executor's signal is one for the whole run (`test/lib/engine/scenario/fail-fast-stops-siblings.test.ts`).
- *A reached depth cap is never a contained child result*: `ChildrenExecutor` rethrows a child's `TraversalDepthError` (the child never ran) whatever the fan-out's error mode — in `allSettled` mode after every sibling settles; under `failFast` it stops the siblings, as any child error does — so `run()` rejects instead of resolving with dropped work. So does a child whose SETTLE rejects — e.g. a write nothing can clone fails the child's commit (`onError` fires from `commitStage`) and then its settle commit. A child whose stage function throws stays in the result bundle as before (in `allSettled` mode).
- *Known gap:* `ChildrenExecutor` can break a fork's parent when every child broke, but every call site passes no parent flag, so a fork's break does not propagate in a real run.

```typescript
import { decide, flowChart, type FlowRecorder } from 'footprintjs';

const seen: string[] = [];
const watcher: FlowRecorder = { id: 'watcher', onDecision: (e) => seen.push(`${e.decider} chose ${e.chosen}`) };

await flowChart<{ score: number }>('Score', (scope) => { scope.score = 720; }, 'score')
  .addDeciderFunction('Route', (scope) => decide(scope, [{ when: { score: { gt: 700 } }, then: 'approve' }], 'review'), 'route')
    .addFunctionBranch('approve', 'Approve', () => {})
    .addFunctionBranch('review', 'Review', () => {})
    .end()
  .build()
  .recorder(watcher)
  .run();

console.log(seen); // ['Route chose Approve'] — DeciderHandler's event, observed from outside
```

Layer L6 (`scripts/layering.config.cjs`): the `engine/**` layer — it may import `memory/`, `scope/`, `reactive/`, `decide/`, `pause/` and `engine/narrative/` (all lower), and the traverser and `runner/` import it. See also [`../README.md`](../README.md).

StageRunner marks error-source provenance pending before setup and invoking only beside the actual body call. [stageError](stageError.ts) samples it at existing late serving points before diagnostics/events; [the retention helper](../../memory/stageErrorRetention/README.md) rejects stale/setup bindings. Original rejection, attempt scheduling and native counts stay with their existing owners.
