---
paths:
  - src/lib/memory/StageContext.ts
  - src/lib/pause/**
  - src/lib/runner/FlowChartExecutor.ts
  - src/lib/runner/checkpoint.ts
  - src/lib/runner/resume.ts
  - src/lib/engine/handlers/SubflowExecutor.ts
  - src/lib/engine/handlers/StageRunner.ts
  - src/lib/engine/handlers/ContinuationResolver.ts
  - src/lib/engine/handlers/NodeResolver.ts
  - src/lib/engine/handlers/ResumeEntry.ts
  - src/lib/engine/traversal/FlowchartTraverser.ts
  - src/lib/recorder/ControlDepRecorder.ts
  - src/lib/recorder/qualityTrace.ts
  - src/lib/recorder/QualityRecorder.ts
---
<!-- analyzed-at: 22953d9 @ 2026-07-02 | model: fable-5 -->
# Backtracking in footprintjs — 7 mechanisms (M6 and M7 are read-time query layers over the others), ZERO rollback

Record implementation notes below refer to the standalone foottrace repository: `TransactionBuffer`, `SharedMemory`, `EventLog`, `RecordFrame`, verb/replay helpers, slices and time-travel readers no longer live in FootPrint. The engine imports only `foottrace`, `foottrace/write` and `foottrace/paths`; internal filenames here explain the historical design, not import paths. The canonical [record contract](https://github.com/footprintjs/foottrace/blob/main/docs/guides/record-contract.md) owns their laws.

There is NO state rollback anywhere. M1 is commit-on-error by engine policy: `StageContext` composes the foottrace writer, and the traverser commits before rethrowing.

**#P1 per-write read provenance (fourth dial):** `writeProvenance: 'reads-prefix'`
(FlowChartExecutorOptions) makes every staged write stamp `TraceEntry.readKeys` —
the keys tracked-read BEFORE that write (temporal prefix; monotone within a
stage, so delta-mode's one-entry-per-path keeps the LAST prefix == the union).
Capture: the frame's `RecordFrame` keeps the readKeys list, filled by
`RecordFrame · noteRead` from `getValue` (INDEPENDENT of readTracking — key
strings only; C3, 9.46.0); `RecordFrame · getTransactionBuffer` (private since C4; the first `RecordFrame · write` builds it) hands the buffer
a live `readKeysProvider` closure; both commit payloads
(`toChangeOnlyPayload` per-op, `toDeltaPayload` last-op-per-path) carry it.
Default `'off'` = byte-identical logs. Same 6-site propagation as the other
three dials. Snapshot discriminant: `getSnapshot().writeProvenance`.

## M1 — TransactionBuffer staging + net-change commit
Record files in foottrace: `TransactionBuffer · constructor` (since 9.29.0 holds the base BY REFERENCE and copies only the root, `ownedRootOf`; `set`/`delete`/`merge` copy their own path, `ownSpine`; `get` → `privatise` (a read after the first write is the stage's own copy); `detachBase` (a read the working copy cannot answer is served LIVE by `RecordFrame · read`, the diff base first gets a private copy at that path); `set`; `commit`; net-change filter `toChangeOnlyPayload` with deepEqual drop `changedSinceBase`; delta encoding `toDeltaPayload`) · `StageContext.ts` (lazy buffer `RecordFrame · getTransactionBuffer` with `RecordFrame · firstTouch` base; `StageContext · commit` — zero-buffer fast path `RecordFrame · commit`, `recordCommit · recordCommit` → `applyPatch`, staging release `RecordFrame · release`; buffer-aware read `RecordFrame · read`) · `SharedMemory · applyPatch` → `verbs · nextGeneration` (copy the root + each written path, apply verbs via `foldRows`, SWAP — copy-on-write since 9.29.0; untouched subtrees shared with the previous generation). Commit sites: `FlowchartTraverser · executeNodeStep` — the `isPauseSignal` branch (pause), the catch after `captureStageFailure` (ERROR), `commitStage` (success).

| Step | SAVED | RESTORED | DISCARDED |
|---|---|---|---|
| first write | baseSnapshot = the committed generation BY REFERENCE; workingCopy = a root copy (9.29.0 — before: 2 whole-state structuredClones) | — | — |
| during stage | ops in workingCopy/overwritePatch/opTrace | own writes readable (read-your-writes) | — |
| commit (success) | net-change CommitBundle → commitLog; new state generation swapped in | — | no-op & write-then-revert paths; buffer + first-touch base released (`RecordFrame · release`) |
| stage THROWS | **same commit still happens** (`FlowchartTraverser · stageStep`, its catch → `failStage`), then rethrow | — | NOTHING — writes never vanish |

Invariant: committed state is immutable-after-swap (a generation is never edited — copy-on-write, 9.29.0), so a bare-reference first-touch view is a stable snapshot & diff base even under parallel-fork sibling commits — unless USER code edits a committed object in place: a raw read before the stage's first write, edited and written back, then records no change (M7; dev mode warns).
Breaks when: code assumes rollback (write-then-throw IS committed), or a consumer mutates production `getSnapshot().sharedState` (zero-copy live view; frozen only in dev mode, `runner/snapshot.ts · servedSnapshot`).

```
onFirstWrite: buf = new TransactionBuffer(firstTouch)   // RecordFrame · firstTouch (C3); base by reference, root copy (9.29.0)
write(p,v):   ownSpine(workingCopy, p); workingCopy[p]=v; overwritePatch[p]=v (ref); opTrace.push
read(p):      privatise(p) — a container still shared with committed state → a private deep copy, once
              nothing at p (deleted/unset) → LIVE state, after detachBase(p): base[p] = a private copy
commit():     keep ops where !deepEqual(base[p], working[p]); payload values cloned once
              sharedMemory.context = nextGeneration(state, bundle)  // copy written paths, share the rest, swap
              eventLog.record(bundle); RecordFrame · release (buffer + first-touch base)
onError:      commit(); rethrow          // NO abort path exists
```

## M2 — Pause/Resume checkpointing (the only resume-from-prior-point)

**TWO raise shapes, ONE checkpoint (9.14.0).** `addPausableFunction` returns
non-void → StageRunner throws PauseSignal → resume runs the node's `resumeFn`.
`interrupt(scope, {reason, expects?})` throws an InterruptSignal that
StageRunner converts to `new PauseSignal(payload, node.id, 'interrupt')` — the
ONE conversion point every stage function passes through (linear, decider,
selector, fork child, subflow body). The checkpoint shape is unchanged apart
from an optional `pausedBy:'interrupt'` and, once a stage asks a second
question, its earlier answers (`answeredQuestions`); `resume()` reads
`pausedBy` to pick the
re-entry, and the interrupt re-entry RE-RUNS THE STAGE'S OWN FUNCTION FROM ITS
TOP (stages are atomic), depositing the answers in a WeakMap keyed by the
scope object: each `interrupt()` call gets the answer to its own question,
matched by payload or `id`, never by position (`pause/answers.ts`). Consequences:
the pre-interrupt half runs twice (keep it idempotent — no rollback exists),
and `onStageEnd` does NOT fire (the fn threw — the error path's shape).

Files: `pause/types.ts` (`PauseSignal` — `captureSubflowScope`, `prependSubflow` (grows the pending siblings' paths too), `addPendingPause`/`pendingPauses`/`toPendingPause`, `addSettledFanOut`/`settledFanOuts`; `FlowchartCheckpoint`, `PendingPause`) · `StageRunner.ts` (pausable stage returns non-void → throw PauseSignal) · `ChildrenExecutor.ts · raisePauses` (9.28.0 — several children of one fan-out paused: the first, in CHILD order, is raised, every other queued on it; fail-fast forks wait for siblings on a pause) · `FlowchartTraverser.ts` (`stageStep`'s catch: commit + onPause + rethrow; invoker stamps replayed innermost-first in `executeNode`; `mountStep` routes a mount's loop-ref `next` through `ContinuationResolver`; `execute` starts at the one-shot `entry` and — `walkResumedLevel` — runs the level (`handlers/resumedBranch.ts`: the branch in its own place, then what follows each fan-out, or the waiting sibling pauses once the branch ends); the node map is built from `root` — the real chart — only) · `SubflowExecutor.ts · executeSubflow` (bubble-up: snapshot nested sharedState onto signal, prepend subflowId; on entry asks `ResumeEntry.enterSubflow` — a hop seeds the nested runtime from its capture (the inputMapper still runs, for the args only), starts the subflow's traversal at the hop's entry and hands it the siblings waiting there) · `engine/handlers/ResumeEntry.ts` (9.28.0 — THE owner of the one-shot law: `plan` resolves the start + one hop per subflow on the path against the chart as built, attaches each level's dispatcher continuation, queues sibling pauses at their fan-out, refuses a path the chart cannot walk or cannot walk unambiguously; `enterSubflow` hands a hop out at most once; `raiseQueuedPause` / `queueBehind`) · `runner/checkpoint.ts · buildPauseCheckpoint` (ONE structuredClone; a value it cannot clone → a descriptive contract error; `pendingPauses` when siblings wait) · `runner/resume.ts` (`planResume` — validation, `standInFor` (the paused node itself, fn swapped; `resumeFn`/`isPausable` dropped, `retry`/streaming kept on the interrupt re-entry only, tags on both), `ResumeEntry.plan`; then `seedCounters`; `announceResume` — `onResume` naming the stand-in's own runtimeStageId) · `FlowChartExecutor.ts · resume` (fresh runId, `preserveRecorders: true`).

**The one-shot law (9.28.0).** The resume's synthetic structure — the stand-in for the paused stage, the captured per-subflow states, the entries — is used EXACTLY ONCE, for the re-entry. The stand-in is where the resumed traversal STARTS (`TraverserOptions.entry`, consumed by the first `execute()`); it is never in a node map or the subflow dictionary. Each subflow on the pause path takes its hop (capture + entry point + waiting siblings) on its FIRST entry. The traverser's `root` and `subflows` stay the REAL chart, so every loop target, every later subflow entry (real root, inputMapper) and every re-visit of the paused stage (which pauses again) resolves as on a run. A pause N subflows deep re-enters each outer subflow AT the next mount on the path.

**One rule at every level (9.28.0).** Each level's entry — the mount of the next subflow on the path, or the stand-in — is the child, and what its DISPATCHER runs after it is planned with it (past a dispatcher with no `next`, outward to the one enclosing it). A DECIDER's branch has no place of its own: the decider's `next` is attached where the child's chain ends (`{ ...child, next: decider.next }`). A FORK's or SELECTOR's branch has one: `ResumedBranch` names its namespace (`runs/<id of the outermost fan-out's child>`), the fan-out's own (`mergesInto`, set when the entry is the branch's first step: what a mount there brings back lands in it, `StageContext.dispatchedFrom` → `memory/mergeFrame.ts`), and the fan-outs around the entry (`fanOuts`, innermost first: the branch it is in, `failFast`, the step after it). `walkResumedLevel` runs the branch under its namespace with a break flag of its own, then does outward what `ChildrenExecutor` does once a branch has ended: keep a failure as the branch's result (`failFast`: fail as well, and drop the questions siblings wait with), ask the next waiting sibling, run the join in its fan-out's place, or close the table; only the last segment has the level's own flag and place. What a fan-out may never keep, and who is told of a failure, is one rule for both (`handlers/branchFailure.ts`). A step of the level that fails in a STOPPED run (cancelled, out of time, or a step refused its answer) is not a failed branch: the level fails and no sibling is asked (`LevelWalker.endsTheRun`), so the caller's checkpoint can be answered again. A branch whose FIRST step wrote a value that cannot be stored fails its innermost fan-out too: a run commits that step once more when the branch ends (`commitAgain`, the `'repeat'` commit).

**A refused answer (`refuseAnswer(scope, error)`).** The run holds it (`ResumeEntry.refusal`, one `AnswerRefusal`), never the error: a catch in the step, a `decide()` rule, a retry loop or an unstorable write can lose an error. It works as a cancellation: `executeNode` starts no step after it, `endsTheRun` lets no fan-out or `catchError` keep a failure, `StageRunner` and the attempt runner give the step that refused no further attempt, `StageRunner · checkMayAsk` lets no step ask a question any more, and `FlowchartTraverser.execute` rejects with it, whatever came out (`handlers/refusedAnswer.ts · runFailure`, which also names the step that refused). A checkpoint without `settledFanOuts` whose level gives a table still fails the run: there is no table to put the failure in. Read from the chart (`ResumeEntry.plan` indexes node → enclosing dispatcher per level), never from the checkpoint. Format 2 no longer writes `continuationStageId`; `pause/record.ts · decodeCheckpoint` drops it from an older checkpoint. So a paused subflow mounted as a branch or fork child hands control back to its parent's continuation AT THE PARENT'S LEVEL.

**Parallel siblings (9.28.0).** Several children of one fan-out paused → the checkpoint asks the first and carries the rest (`pendingPauses`). At that fan-out's level only the branch runs (no join); once it ends the traverser raises the next sibling's pause as recorded (nothing re-runs; `onPause` fires); a pause raised inside the chain carries the queue. The join runs after the last sibling is resumed.

**A fan-out with nothing after it (15.4.1).** Its value is the table of its branches, and a resume enters at one branch. So the pause carries what the finished branches gave (`settledFanOuts`, one entry per such fan-out, written by `ChildrenExecutor` when its caller names the table's owner), `ResumeEntry · openTables` finds the tables a level must still build, and `branchTables.ts · ResumedBranchTables` closes them — or carries them on when a sibling is asked next. A nested table is stored as a table, an `Error` as name/message/code. A checkpoint without the field resumes as before.

**Charts the built one does not hold.** `engine/traversal/chartsOnPath.ts` gets them before the plan, so a failure refuses the resume with nothing touched: a LAZY subflow is loaded again, an item of `addParallelForEach` gets its chart from the step's `branch(item, index)`. A paused per-item step always writes a `settledFanOuts` entry, also when a step follows it: `batch` holds the count and the items that still wait, `branches` what the finished ones gave (`handlers/batchItem.ts`; a result that cannot be stored raises no pause: the step fails at its commit, as on a run). What the `items` selector wrote is committed at the pause (`ParallelForEachHandler · endFailed`), because the resume does not pick again. After the last item `ParallelForEachHandler` runs again with those results (`EndedBranches`) instead of the items: it commits `into`, or fails as the step.

Before 9.28.0 the traversal was rooted at the stand-in and the leaf root was swapped for the whole run (a loop to the paused id re-ran the resume half; a loop target upstream of the resume point hit a bare loop stub and the run ended silently; a 2-deep pause re-ran the outer subflow's pre-mount stages); a branch/fork-child mount lost its dispatcher's continuation; a second pausing sibling was dropped.

| Step | SAVED | RESTORED | DISCARDED |
|---|---|---|---|
| pause throw | pre-pause writes committed (M1); pauseData on signal | — | — |
| fan-out settles | every paused child: the first raised, the rest queued on it as `pendingPauses` (their own captures + questions) | — | — |
| bubble-up | per-subflow sharedState captures + subflowPath (+ the queue's paths) + invoker stamps | — | nested runtimes (GC'd) |
| checkpoint | one deep-cloned detached FlowchartCheckpoint (format 2: `sharedState`, `subflowStates` on the path, `executionCount`/`visitCounts`, `pendingPauses`, `settledFanOuts`, `redactionMarks`, `pauseData`, `answeredQuestions`) | — | no execution tree, no subflowResults (`buildPauseCheckpoint`); recorder state NEVER captured |
| resume() plan | — | the stand-in + `ResumeEntry.plan` (start + one hop per subflow on the path, each with its dispatcher continuation; waiting siblings queued at their fan-out) — refused before anything runs when a mount is unreachable or ambiguous, or a pending record is not a sibling | captures for subflows OFF the path (never handed out) |
| resume() run | fresh runId | sharedState → runtime; each path subflow's FIRST entry seeds from its capture (the inputMapper runs for the args only) and starts at the next mount / the stand-in — or, missing its capture, at its root with its inputMapper; `executionCount`/`visitCounts` re-seed the shared counter + per-stage visit map (by mutation — traverser holds them by ref) so runtimeStageIds stay unique + loopIteration monotonic on cross-executor resume | the hops, as each is taken (one-shot); cross-executor narrative/recorders start empty |
| sibling raise | the next sibling's pause re-raised as recorded, the rest behind it; the levels above capture themselves afresh | — | — |

Invariant: the chart graph is static and id-stable — resume reconstructs the cursor purely from `pausedStageId + subflowPath` against the CURRENT chart (plus the charts gotten before the plan, above); checkpoint fully detached; after the re-entry the run is indistinguishable from one that never paused — same trace, same final state, but for the limits under "Breaks when" — for every placement of every subflow on the path (linear, decider/selector branch, fork child) and with parallel siblings pausing together (pinned as fast-check properties: test/lib/pause/resume-real-chart.property.test.ts, and resume-in-branch.property.test.ts for nested forks, selectors and deciders in one graph). Record-level differences remain by design: the stand-in is one more execution (runtimeStageId, visit) of the paused stage; the loop budget is per LEG.
Breaks when (pinned in test/lib/pause/resume-known-limitations.test.ts): a step that asks after its branch looped back above its own fan-out (the branch's place and joins are read from the chart, which cannot show that the step ran inside another branch: wrong namespace, a skipped join, a lost answer); a branch that loops back above its own terminal fan-out keeps the table of the last pass only (`addSettledFanOut` holds one entry per fan-out, so the checkpoint does not grow with the passes). A subflow id mounted twice → resume refused (the path cannot say which mount). The loop budget is per LEG (`ContinuationResolver`'s counters are per traverser; the checkpoint carries visit counts, not loop counters). Also non-cloneable pauseData (a function) → a descriptive contract error naming the field.

```
pause:  stage returns data → throw PauseSignal(data, stageId)
        fan-out: first paused child raised; others → first.addPendingPause(...)
        each subflow boundary: signal.capture(sfId, nestedState); path.unshift(sfId) (queue too)
        executor: checkpoint = structuredClone({state, cursor, sfStates, counters, pendingPauses?, settledFanOuts?, redactionMarks?, pauseData, answeredQuestions?})
resume: node    = findNodeInGraph(cp.pausedStageId, cp.subflowPath)
        standIn = {...node, fn: resumeHalf} (interrupt: all kept; else − resumeFn/isPausable/retry/streaming)
        entry   = ResumeEntry.plan(chart, cp.subflowPath, cp.subflowStates, standIn, cp.pendingPauses, cp.settledFanOuts)
                  // level i: child = mount(path[i]) | standIn; entry = {...child, next: dispatcher(child).next ...}
                  // hop(path[i]) = {capture, entry(i+1), queue(i+1)} — no capture on an outer level: no entry
        traverser(root = chart.root, entry = entry.start, resume = entry)   // fresh runId
        subflow entry: hop = entry.enterSubflow(id)   // ONE-SHOT: later entries get nothing
        level's entry chain ends with a queue: throw raiseQueuedPause(queue)
```

## M3 — Commit-log replay / time-travel reconstruction
Record files in foottrace: `EventLog.ts` (`materialise(stepIdx)` — clone base ONCE, replay 0..idx into it via `applySmartMergeInto` (the live law below the root, 9.29.0); `record` stamps bundle.idx) · `verbs · applyVerb` = THE single verb law (set/append/delete/merge; an unknown verb is refused, `UnknownVerbError`), folded by `foldRows` (one bundle — behind `nextGeneration` (live), `applySmartMergeInto` (folds), `dryFold` (comparison) and the public `applySmartMerge` (fully detached, the 9.28.0 contract)) and `foldKey` (one path across a log) · `commitLogUtils.ts` (`commitValueAt` = `keyTouches` + `foldKey` anchored at the last set/delete; `findLastWriter`). Delta producer: `TransactionBuffer.toDeltaPayload`.

Invariant: replaying trace verbs in order over the base reproduces committed state byte-for-byte in BOTH `commitValues` modes (property-tested).
Breaks when: a key seeded into the run's INITIAL state (executor `initialContext`, resume's `checkpoint.sharedState`, or a subflow inputMapper seed) is only ever `merge`d — no `set` anchor in the log, `commitValueAt` folds from absent (documented blind spot `commitLogUtils.ts · commitValueAt`). (`run({input})` is the frozen args channel and never enters shared state.) Also reading `bundle.overwrite[key]` as "the full value" under delta mode — an `append` bundle holds only the tail.

```
materialise(k): out = clone(base); for i in 0..k-1: applySmartMergeInto(out, steps[i])
commitValueAt(log, idx, key):
  touches = trace entries on key in log[0..idx]
  start   = last touch with verb set|delete            // full-value anchor
  fold forward: set→clone; delete→undefined; append→concat; merge→deepSmartMerge
```

## M4 — Loop re-entry (loopTo): retry-from-prior-point WITHOUT state reset
Files: `DeciderList · _applyBranchLoop` (branch loopTo) / `FlowChartBuilder · loopTo` (chain loopTo) — both plant stub `next = {id, isLoopRef: true}` · `FlowchartTraverser` (`deciderStep`'s own `next`, `stageStep` → `moveTo` for a linear or returned next, `hopPast` for the `next` of a mount, a selector or a per-item fan-out) → `ContinuationResolver.ts` (`resolveTarget`; iteration guard `getAndIncrementIteration` throws past maxIterations, default 1000 `DEFAULT_MAX_ITERATIONS`; dynamic-next run-total budget `dynamicNextHops`, guard in `resolveTarget`). Resume interaction: since 9.28.0 a resumed traversal walks the REAL chart (its node map is built from the chart root, never from the resume's stand-in), so a loop-ref stub resolves after a resume exactly as on a run — including a loop back to the paused stage, which reaches the real stage and pauses again, and a decider-level `loopTo` taken right after the stand-in (its `next` is the decider's real stub). A SUBFLOW MOUNT's loop-ref `next` (a subflow mounted as a decider branch with `loopTo`) routes through `ContinuationResolver` too (`FlowchartTraverser · mountStep`) — before 9.28.0 it hopped into the bare stub, even on a normal run: one stage ran and the run ended.

| Step | SAVED | RESTORED | DISCARDED |
|---|---|---|---|
| loop edge taken | iteration counter++ (per node id); visitCount++; new StageContext in tree | NOTHING — target re-reads live committed state | — |
| each iteration | its own CommitBundle (distinct `stage#N`) | — | previous iteration's staging (released at its commit) |

Invariant: loop re-entry is FORWARD execution over accumulated state — never a rewind; flat trampoline hops mean the stack never bounds a loop.
Breaks when: a stage returns a fresh fn-bearing StageNode each visit — no stable id, bypasses the per-node counter (`ContinuationResolver · resolveTarget`); bounded only by the run-total dynamicNextHops budget.

```
loopTo(id):  next = {id, isLoopRef:true}                        // build time
at runtime:  if next.isLoopRef: {node,ctx} = resolveTarget(id)  // count++, throw if > max
             return hop(node, ctx)                              // flat re-entry, state as-is
```

## M6 — slice/ query layer (variable-first triage over M3+M5)

Record files in foottrace (foottrace's `slice/` folder) — `sliceForKey.ts` (anchor at `findLastWriter` →
delegate to causalChain; honest absence `missing: 'empty-log'|'never-written'`;
DEFAULTS to `edgeAttribution: 'per-write'` + `rootLinkKeys: [key]` — safe, logs
without readKeys degrade to stage level per node) · `elementProvenance.ts`
(append-fold: replays the commitValueAt verb fold from the FIRST touch — never
anchor-skip, that erases full-mode births — carrying index-aligned
`ElementBirth`s labeled `'append-verb'`(exact)/`'prefix-inference'`(heuristic)/
`'whole-value'`(reset); absence `missing: …|'not-an-array'`) ·
`keysReadSources.ts` (strategy interface; execution-tree source carries
`coverage` — `stepsWithReads === 0` is the readTracking-off signature) ·
`serialize.ts` (`sliceToJSON` flat/linear; `formatSlice` bounded string —
**never `JSON.stringify` a slice root**: shared-node DAG explodes
combinatorially on diamonds).

Invariants: births index-aligned with the folded value (property-pinned
against commitValueAt); per-write slice ⊆ stage-level slice (property-pinned).
Breaks when: slicing across a subflow MOUNT (isolated runtime — re-anchor with
the subflow's own `treeContext.history` + tree, see foottrace's slice/README.md); an
initial-state-seeded key (never-written blind spot shared with findLastWriter).

## M5 — Backward causal slicing over the commit log (read-only analysis)
Files: foottrace: `backtrack.ts` (`causalChain` · `causalChainFromCommit` — idxMap `buildCommitIndex`, the BFS queue, `linkParent` with control edges + weigher isolation, truncation flags `truncatedByDepth` / `truncatedByNodes`; strategy switch linear-scan vs reverse-index at N=256 `REVERSE_INDEX_THRESHOLD`) · foottrace: `commitLogUtils.ts · findLastWriter` · `ControlDepRecorder.ts` (controlDeps lookup) · `qualityTrace.ts · qualityTrace` (per-step scores; root cause = biggest score drop).

**edgeAttribution (#P1):** `'stage'` (default) expands every node through ALL its stage reads; `'per-write'` expands a node reached via key k through only k's write-prefix `readKeys` (worklist: late links via other keys re-enqueue the DELTA, monotone toward the stage ceiling; `rootLinkKeys` anchors the root; any entry lacking readKeys → per-node stage-level fallback — mixed logs degrade exactly, never narrower).

Invariant: every data edge the slice follows is a tracked read matched to a `trace.path` in an earlier bundle; untracked consumption (args/env/silent) flags the node `incompleteSources` — never silently complete. Per-write refinement is SUBSET-safe: it removes spurious edges, never adds.
Breaks when: a stage derives its write purely from `$getArgs()`/`getEnv()`/silent reads — the slice stops early (marked `⚠ slice may be incomplete`, `backtrack.ts · formatCausalChain`); or `getKeysRead` comes from a different run's recorder (ids don't match → empty slice).

```
root = log[idx(startId)]; queue=[root]
while queue: node = pop
  for key in getKeysRead(node.id):
    writer = lastWriterBefore(key, node.idx)
    link(node → writer, 'data', key); enqueue if new & under maxDepth/maxNodes
  if controlDeps: link(node → governingDecider, 'control', ruleLabel)
stamp root.truncated if any budget cut
```

## M7 — time-travel/ read-time cursor (the reader's cursor over M3)

Record files in foottrace (foottrace's `time-travel/` folder) — `types.ts` (Stop/Move/Mark/FoldedState/
TimeTravelStrategy — the seam) · `commitStops.ts` (THE shipped strategy: one
stop per executed stage, a mount's entry/exit bundles collapsed onto the first,
`'start'`/`'end'` bookends; `Stop.lastCommitIdx` is the end of the stop's slice
— fold through IT, not `commitIdx`, or a mount's state lags its own output
mapping) · `stateAt.ts` (detached frozen fold via `applySmartMergeInto` — the ONE
replay primitive, never a fifth verb-switch replica; `basis: 'initial+log' |
'log-only'` is the honesty channel) · `timeTravel.ts` (the cursor; `drill()`
returns a SEPARATE cursor over the subflow's own log) · 9.18.0: `axis.ts`
(`splitAxis` reads the `[start,…stages,end]` contract; `filterStops` composes a
filtering strategy — re-partition, `Stop.meta`, `Stop.prologue`) · `bundles.ts`
(`unknown[]` rows narrowed per bundle; a non-bundle is an index-holding GAP in
`FoldedState.skipped`) · `chain.ts` (`timeTravel([paused, resumed])` — one axis
over a cross-executor resume, run-local indices + `Stop.sourceIdx`, refused when
an id repeats, execution indices are not monotonic across legs, or a leg's
`initialState` is not the state the earlier legs fold to — the last check is
SKIPPED, not faked, when a leg has no base) · 9.21.0: `tagStops.ts` (the stops
a chart DECLARED — `filterStops(commitStops(...))` keeping stops whose FIRST
bundle's `CommitBundle.tags` shares any name with the list, `meta` = the
array; a declared tag is a build-time NAME stamped by the traverser, never a
runtime value). Exported from `foottrace`.

Substrate this needed (9.17.0): the fold base now TRAVELS with the log —
`RuntimeSnapshot.initialState` (`ExecutionRuntime.getSnapshot`) and
`SubflowResult.treeContext.initialState` — and `snapshot.commitLog` is a
detached frozen copy instead of the live `EventLog.list()` array.

| step | what happens |
|---|---|
| derive | `strategy.stopsFor(log, tree)` partitions the log into stops. Read-only; a strategy may group/filter/label what was recorded, never synthesize a stop for something never committed. |
| move | `first/last/prev/next/jumpTo/jumpToMark` return a `Move`. A refusal NEVER touches the position (`reason: 'clamped' \| 'miss' \| 'empty'`). |
| fold | `stateAt(stop)` replays `initialState` → `commitLog[0..stop.lastCommitIdx]` and deep-freezes the result. |
| diff | `changedSince(from)` reads keys straight off the bundles' traces — no fold. |
| drill | `drill(mountRuntimeStageId)` opens a new cursor over `subflowResults[mount].treeContext.history` + its own base. |

Laws: ONE cursor (drill is a separate cursor, never a second position) · a miss
never moves · a fold result is detached · marks live BESIDE the log (never
written into it) · stops are derived from the recorded log.

Breaks when: `getSnapshot({ redact: true })` — `initialState` is deliberately
OMITTED there (the raw pre-run seed never passed a redaction policy), so a
redacted snapshot folds `basis: 'log-only'` · a key seeded before the run and
only MERGED afterwards needs the base, which is exactly why it travels · a
fresh-executor resume restarts `bundle.idx` at 0, so commit indices are
RUN-LOCAL — a cursor over ONE snapshot spans one leg; `timeTravel([paused,
resumed])` (9.18.0) chains the legs into one axis of STEPS while every stop's
`commitIdx` keeps indexing its own leg (`Stop.sourceIdx`) — no global index is
invented, and a chain is refused when an id repeats, execution indices are not
monotonic, or a leg's `initialState` is not the state the legs before it fold to
(that third check needs the base on the record; without it the chain rests on
the two index checks and `basis` says so).

## Cross-mechanism blast radius
- M1's trace verbs are the contract everything replays, and `verbs · applyVerb` is the ONE place a verb is interpreted: `foldRows` has its consumers through four doors — live commit and the redacted mirror (`SharedMemory · applyPatch` → `nextGeneration`), the folds (`EventLog.materialise`, `stateAt` → `applySmartMergeInto`), the admitted record's comparison (`dryFold`), and external callers (the public `applySmartMerge`); `commitValueAt` and `arrayProvenance` fold one path through `foldKey` (same step, same clone discipline). A new/renamed verb is one arm of `applyVerb` + its row in `TRAITS`; the compiler lists the rest, and foottrace's verb-law differential and delta-parity tests pin it.
- M2 depends on M1's commit-on-pause (`FlowchartTraverser · stageStep`, its catch → `failStage`) — pre-pause writes reach `checkpoint.sharedState` only because pause commits first.
- M2 checkpoints exclude recorder state and per-subflow commit logs (`runner/checkpoint.ts · buildPauseCheckpoint`); M5 on a cross-executor-resumed run sees only post-resume commits.
- M2 does NO graph surgery (9.28.0): the resume's stand-in and entries are only start nodes (never registered), and M4's loop-ref stubs resolve against the real chart through `ContinuationResolver` exactly as on a run. Changing the stub shape (`isLoopRef`) still breaks every loop, resumed or not.
- M2 depends on the fan-out's settle order: `ChildrenExecutor` raises the FIRST paused child in child order and queues the rest; a fork that re-threw on the first pause would drop the others (the fail-fast mode waits for its siblings on a pause for this reason).
- Parallel fan-out (`ChildrenExecutor`, failFast) is not rollback — a failed branch's committed writes persist either way, and so do those of a sibling it stopped.
