# Flow Recorders

Pluggable observers for control flow events. Observe decisions, loops, forks, subflows, and errors — without modifying execution.

---

## Why Flow Recorders?

FootPrint captures two kinds of trace:

```
Scope Recorders (data layer)   → "wrote riskScore = 0.87"
Flow Recorders (engine layer)  → "chose Reject because riskScore > 0.5"
```

Scope Recorders observe data operations. Flow Recorders observe control flow decisions. Together they tell the complete story of *what happened and why*.

The FlowRecorder system mirrors the scope-level Recorder pattern:
- Same shape: `id` + optional hooks
- Same dispatch: fan-out to N observers
- Same safety: errors swallowed, never break execution
- Same lifecycle: attach/detach by ID

---

## Quick Start

### Default Narrative

```typescript
import { flowChart, FlowChartExecutor } from 'footprintjs';

const chart = flowChart('Validate', () => true, 'validate').build();
const executor = new FlowChartExecutor(chart);
executor.enableNarrative(); // auto-attaches the CombinedNarrativeRecorder
await executor.run();

// getNarrativeEntries() is the single public narrative API — structured
// entries with { type, text, depth }. Map to text for a flat string[].
console.log(executor.getNarrativeEntries().map((e) => e.text));
// Includes: "The process began with Validate."
```

### Custom Observer

```typescript
import { flowChart, FlowChartExecutor, type FlowRecorder } from 'footprintjs';

const chart = flowChart('Start', () => undefined, 'start')
  .addDeciderFunction('Choose', () => 'done', 'choose')
  .addFunctionBranch('done', 'Done', () => undefined)
  .end().build();

const metrics: FlowRecorder = {
  id: 'metrics',
  onLoop: (event) => {
    console.log(`Loop ${event.iteration} → ${event.target}`);
  },
  onDecision: (event) => {
    console.log(`Decision: ${event.decider} → ${event.chosen}`);
  },
};

const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(metrics);
await executor.run();
```

### Loop Compression Strategy

```typescript
import {
  flowChart,
  FlowChartExecutor,
  WindowedNarrativeFlowRecorder,
} from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new WindowedNarrativeFlowRecorder(3, 2));
await executor.run();

// Output: first 3 iterations, "... (45 iterations omitted)", last 2
```

---

## The FlowRecorder Interface

```typescript
interface FlowRecorder {
  readonly id: string;
  onStageExecuted?(event: FlowStageEvent): void;   // every stage kind (carries stageType)
  onNext?(event: FlowNextEvent): void;
  onDecision?(event: FlowDecisionEvent): void;
  onFork?(event: FlowForkEvent): void;
  onSelected?(event: FlowSelectedEvent): void;
  onSubflowEntry?(event: FlowSubflowEvent): void;
  onSubflowExit?(event: FlowSubflowEvent): void;
  onSubflowRegistered?(event: FlowSubflowRegisteredEvent): void;
  onLoop?(event: FlowLoopEvent): void;
  onBreak?(event: FlowBreakEvent): void;
  onError?(event: FlowErrorEvent): void;
  onAttempt?(event: FlowAttemptEvent): void;       // end of every attempt, with its record and decision
  onStageRetry?(event: FlowStageRetryEvent): void; // each failed attempt that will be retried
  onThrottled?(event: FlowThrottledEvent): void;   // a fork child's error classified as throttling
  onPause?(event: FlowPauseEvent): void;
  onResume?(event: FlowResumeEvent): void;
  onRunStart?(event: FlowRunEvent): void;          // once per executor.run(), before traversal
  onRunEnd?(event: FlowRunEvent): void;            // once per run, after clean completion
  onRunFailed?(event: FlowRunFailedEvent): void;   // once per run on a non-pause error (terminal)
  clear?(): void;                                  // reset per-run state (stateful recorders)
  toSnapshot?(): { name: string; data: unknown };  // expose data for getSnapshot()
}
```

All hooks are **optional**. Implement only the events you care about. The `id` field is used for `detachFlowRecorder(id)`.

### Reading recorder data off the snapshot

A recorder that implements `toSnapshot()` is collected into
`executor.getSnapshot().recorders` — the hand-off to anyone who does not have
the executor (a trace viewer, an exported run, a UI panel handed a frozen JSON
blob).

```ts
const story = narrative();
executor.attachCombinedRecorder(story);
await executor.run();

const rows = executor.getSnapshot().recorders ?? [];
rows.find((r) => r.name === 'Narrative');  // { id, name, description?, preferredOperation?, data, meta? }
```

Three rules worth knowing:

- **One row per recorder `id`.** A recorder that implements a shared hook name
  (`onError` / `onPause` / `onResume` — declared on both the data-flow and
  control-flow interfaces) is registered on both channels so each can call it
  with its own payload variant. It is still a single recorder, so it is a
  single row.
- **Rows must survive `structuredClone` / `JSON.stringify`.** The snapshot is a
  detached artifact. Built-ins hold to this: the narrative's rows drop the
  `rawValue` field, which is a live reference to scope/emit payloads by
  contract — read it in-process via `getEntries()` instead.
- **Only the listed fields make the trip.** The row is rebuilt field by field
  (so a recorder cannot rename itself in the snapshot), which means anything
  else you return from `toSnapshot()` is dropped in silence. If your recorder
  can emit more than one shape of bundle, say which one this is in `meta` —
  the one free-form field that is copied through:

```ts
toSnapshot() {
  return {
    name: 'BoundaryEvents',
    description: 'boundary log, without captured content',
    data: this.events.map(stripContent),
    meta: { mode: 'lean' },   // what an offline reader BRANCHES on
  };
}
```

  `description` is the sentence a human reads; `meta` is what code reads. A
  consumer that has to string-match prose to tell a stripped bundle from a
  complete one usually doesn't — and then renders an empty panel instead of
  saying "this recording carries structure only".

### Event Types

| Event | When it fires | Key fields |
|---|---|---|
| `FlowStageEvent` | A stage executed (any kind) | `stageName`, `description?`, `stageType` |
| `FlowNextEvent` | Linear next transition | `from`, `to`, `description?` |
| `FlowDecisionEvent` | Decider picks a branch | `decider`, `chosen`, `rationale?`, `description?`, `evidence?`; `fellBack?` and `returned?` when the returned id named no branch and `setDefault()` ran |
| `FlowForkEvent` | Children dispatched in parallel | `parent`, `children[]` |
| `FlowSelectedEvent` | Selector filters children | `parent`, `selected[]`, `total`, `evidence?` |
| `FlowSubflowEvent` | Entering/exiting a subflow | `name`, `subflowId?`, `description?`, `mappedInput?`, `outputState?` |
| `FlowSubflowRegisteredEvent` | Dynamic subflow registered | `subflowId`, `name`, `description?`, `specStructure?` |
| `FlowLoopEvent` | Back-edge loop iteration | `target`, `iteration`, `description?` |
| `FlowBreakEvent` | Break function called | `stageName`, `reason?`, `propagatedFromSubflow?` |
| `FlowErrorEvent` | Stage threw an error | `stageName`, `message`, `structuredError` |
| `FlowPauseEvent` / `FlowResumeEvent` | Pausable stage paused / resumed | `stageName`, `stageId`, `pauseData?` / `hasInput` |
| `FlowRunEvent` | `executor.run()` started / ended cleanly | `payload?` (input on start, return value on end) |
| `FlowRunFailedEvent` | `executor.run()` terminated on a non-pause error | `structuredError`, `failure` |

Every event also carries a read-only `traversalContext` (runId, stageId,
runtimeStageId, subflowPath, depth, …). `onStageExecuted` fires uniformly for
**every** stage kind — switch on `event.stageType`
(`'linear' | 'decider' | 'fork' | 'selector' | 'subflow-mount'`) for kind-specific
handling, and return early on non-`'linear'` types if you only want plain stages.

### Structured Errors in FlowErrorEvent

`FlowErrorEvent` carries an optional `structuredError` field that preserves the full error structure. For `InputValidationError`, this includes field-level `.issues`:

```typescript
const errorRecorder: FlowRecorder = {
  id: 'error-handler',
  onError(event: FlowErrorEvent) {
    // event.message — always a string (backward-compatible)
    // event.structuredError — StructuredErrorInfo with full details

    if (event.structuredError?.issues) {
      // InputValidationError: access field-level issues
      for (const issue of event.structuredError.issues) {
        console.log(`${issue.path.join('.')}: ${issue.message}`);
      }
    }

    // event.structuredError.code — 'INPUT_VALIDATION_ERROR', 'ENOENT', etc.
    // event.structuredError.raw  — original error object
  },
};
```

See [Error Handling — Structured Error Preservation](./error-handling.md#structured-error-preservation) for full details.

---

## Built-in Loop Strategies

Loops can generate hundreds of narrative sentences. These strategies compress loop output while preserving the important information.

### NarrativeFlowRecorder (default)

Full detail — every event generates a sentence. Best for short loops or debugging.

```typescript
import { flowChart, FlowChartExecutor, NarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new NarrativeFlowRecorder());
await executor.run();
// "On pass 1 through Retry."
// "On pass 2 through Retry."
// ... every iteration
```

### WindowedNarrativeFlowRecorder

Shows first N and last M iterations, skips the middle. Best for moderate loops (10–200) where you want to see start and end.

```typescript
import { flowChart, FlowChartExecutor, WindowedNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new WindowedNarrativeFlowRecorder(3, 2));
await executor.run();
// "On pass 1 through Retry."
// "On pass 2 through Retry."
// "On pass 3 through Retry."
// "... (45 iterations omitted)"
// "On pass 49 through Retry."
// "On pass 50 through Retry."
```

**Parameters:** `new WindowedNarrativeFlowRecorder(head = 3, tail = 2, id?)`

### SilentNarrativeFlowRecorder

Suppresses all per-iteration sentences, emits a single summary. Best when iteration details are irrelevant.

```typescript
import { flowChart, FlowChartExecutor, SilentNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new SilentNarrativeFlowRecorder());
await executor.run();
// "Looped 50 times through Retry."
```

Access counts programmatically: `recorder.getLoopCounts()` → `Map<target, count>`.

### AdaptiveNarrativeFlowRecorder

Full detail until a threshold, then samples every Nth iteration. Best for unknown loop counts where short loops should be fully detailed.

```typescript
import { flowChart, FlowChartExecutor, AdaptiveNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new AdaptiveNarrativeFlowRecorder(5, 10));
await executor.run();
// Iterations 1–5: full detail
// After 5: every 10th (15, 25, 35, ...)
```

**Parameters:** `new AdaptiveNarrativeFlowRecorder(threshold = 5, sampleRate = 10, id?)`

### ProgressiveNarrativeFlowRecorder

Emits at exponentially increasing intervals: 1, 2, 4, 8, 16, 32... Best for convergence-style loops where early iterations are most informative.

```typescript
import { flowChart, FlowChartExecutor, ProgressiveNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new ProgressiveNarrativeFlowRecorder(2));
await executor.run();
// Emits: pass 1, 2, 4, 8, 16, 32 (and 64 if the loop continues that far)
```

**Parameters:** `new ProgressiveNarrativeFlowRecorder(base = 2, id?)`

### MilestoneNarrativeFlowRecorder

Emits every Nth iteration for regular progress markers.

```typescript
import { flowChart, FlowChartExecutor, MilestoneNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new MilestoneNarrativeFlowRecorder(10));
await executor.run();
// Emits: pass 1, 10, 20, 30, 40, 50
```

**Parameters:** `new MilestoneNarrativeFlowRecorder(interval = 10, alwaysEmitFirst = true, id?)`

### RLENarrativeFlowRecorder

Run-Length Encoding — collapses consecutive same-target loops into a single summary. Best for simple retry loops.

```typescript
import { flowChart, FlowChartExecutor, RLENarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);
executor.attachFlowRecorder(new RLENarrativeFlowRecorder());
await executor.run();
// "Looped through Retry 50 times (passes 1–50)."
```

### SeparateNarrativeFlowRecorder

Two-channel design: main narrative stays clean (no loop sentences), full loop detail available via `getLoopSentences()`. Best for UIs with collapsible sections or LLM pipelines where loop context should be available but not in the main prompt.

```typescript
import { flowChart, FlowChartExecutor, SeparateNarrativeFlowRecorder } from 'footprintjs';

const chart = flowChart<{ pass: number }>('Start', (scope) => { scope.pass = 0; }, 'start')
  .addFunction('Retry', (scope) => { if (++scope.pass > 50) scope.$break(); }, 'retry')
  .loopTo('retry').build();
const executor = new FlowChartExecutor(chart);

const recorder = new SeparateNarrativeFlowRecorder();
executor.attachFlowRecorder(recorder);
await executor.run();

const mainNarrative = recorder.getSentences();      // this recorder's clean channel — no loops
const loopDetail = recorder.getLoopSentences();     // full loop detail
const loopCounts = recorder.getLoopCounts();         // Map<target, count>
```

---

## Choosing a Strategy

| Scenario | Recommended strategy |
|---|---|
| Debugging / short loops (< 10) | `NarrativeFlowRecorder` (default) |
| Moderate loops, show start & end | `WindowedNarrativeFlowRecorder` |
| Loop count only, no detail | `SilentNarrativeFlowRecorder` |
| Unknown loop count, auto-adapt | `AdaptiveNarrativeFlowRecorder` |
| Convergence / refinement loops | `ProgressiveNarrativeFlowRecorder` |
| Regular progress markers | `MilestoneNarrativeFlowRecorder` |
| Simple retry collapser | `RLENarrativeFlowRecorder` |
| UI with collapsible loop section | `SeparateNarrativeFlowRecorder` |
| Custom domain logic | Implement `FlowRecorder` interface |

---

## Building Custom FlowRecorders

### Minimal: Object literal

```typescript
const logger: FlowRecorder = {
  id: 'console-logger',
  onDecision: (e) => console.log(`${e.decider} → ${e.chosen}`),
  onLoop: (e) => console.log(`Loop ${e.iteration}`),
};
```

### Full class

```typescript
import { type FlowRecorder, type FlowLoopEvent, type FlowDecisionEvent } from 'footprintjs';

class AuditFlowRecorder implements FlowRecorder {
  readonly id = 'audit';
  private log: string[] = [];

  onDecision(event: FlowDecisionEvent): void {
    this.log.push(`Decision: ${event.decider} → ${event.chosen} (${event.rationale ?? 'no reason'})`);
  }

  onLoop(event: FlowLoopEvent): void {
    this.log.push(`Loop: ${event.target} iteration ${event.iteration}`);
  }

  getLog(): string[] { return [...this.log]; }
}
```

### Extending NarrativeFlowRecorder

For custom loop strategies, extend `NarrativeFlowRecorder` and override `onLoop()`:

```typescript
import { NarrativeFlowRecorder, type FlowLoopEvent } from 'footprintjs';

class MyStrategy extends NarrativeFlowRecorder {
  constructor() { super('my-strategy'); }

  override onLoop(event: FlowLoopEvent): void {
    // Custom logic — call super.onLoop(event) to emit, or skip
    if (event.iteration % 7 === 0) {
      super.onLoop(event); // only every 7th iteration
    }
  }
}
```

---

## Causal Completeness (RFC-003 Part A)

A causal slice built from `causalChain()` follows **data** edges (read→write
from the commit log). Two things make a naive slice silently WRONG, and the
library now surfaces both:

1. **Control dependence.** A branch stage often reads nothing — it ran
   BECAUSE a decider chose it. Attach `controlDepRecorder()` (from
   `footprintjs/trace`) before running, then pass its lookup to the
   backtracker:

   ```typescript
   import { decide, flowChart, FlowChartExecutor } from 'footprintjs';
   import { causalChain, formatCausalChain } from 'foottrace';
   import { controlDepRecorder, QualityRecorder } from 'footprintjs/trace';

   interface LoanState { creditScore: number; status: string }
   const chart = flowChart<LoanState>('PullBureau', (scope) => {
     scope.creditScore = 750; // Local credit-service fixture.
   }, 'pull-bureau')
     .addDeciderFunction('ClassifyRisk', (scope) => decide(scope, [
       { when: { creditScore: { gt: 700 } }, then: 'approved', label: 'Good credit' },
     ], 'rejected'), 'classify-risk')
     .addFunctionBranch('approved', 'Approve', (scope) => { scope.status = 'approved'; })
     .addFunctionBranch('rejected', 'Reject', (scope) => { scope.status = 'rejected'; })
     .end().build();
   const executor = new FlowChartExecutor(chart);
   const quality = new QualityRecorder(() => ({ score: 1 }));
   executor.attachScopeRecorder(quality);

   const ctrl = controlDepRecorder();
   executor.attachFlowRecorder(ctrl);
   await executor.run();

   const { commitLog } = executor.getSnapshot();
   const statusCommit = commitLog.find((commit) => commit.trace.some((write) => write.path === 'status'));
   if (!statusCommit) throw new Error('No stage wrote status');
   const keysRead = (id: string) => quality.getByKey(id)?.keysRead ?? [];

   const dag = causalChain(commitLog, statusCommit.runtimeStageId, keysRead, {
     controlDeps: ctrl.asLookup(),
   });
   if (!dag) throw new Error('Status stage not found in commit log');
   console.log(formatCausalChain(dag));
   // Approve (approved#2) [wrote: status]
   //   ClassifyRisk (classify-risk#1) ← [control: Good credit]
   //     PullBureau (pull-bureau#0) ← via creditScore [wrote: creditScore]
   ```

   The recorder builds the runtime ancestor chain from
   `TraversalContext.parentRuntimeStageId` and resolves the NEAREST
   governing decision per step — deciders, selectors, nested subflow
   branches, and loop re-entries all correlate by runtime ids.

2. **Honesty markers.** Reads through `getArgs()`/`getEnv()`/unshadowed
   `getValueSilent` bypass tracking — the slice CANNOT follow them. Nor can it
   follow the results of an `addParallelForEach` that were stored after a
   question in one of its items: what `items` read is in the record of the
   earlier execution, so that commit says `'silent'`. The stage's commit
   carries `untrackedSources`, the slice node carries `incompleteSources`,
   and the formatted chain prints
   `⚠ also consumed args — slice may be incomplete here`, with the name of
   each such path (`args`, `env` or `silent`, joined by `/`). A truncated
   slice (depth/node limits) is equally explicit: `root.truncated` +
   a `⚠ slice truncated …` footer (data only — since 9.48.0 there is no
   dev-mode console warning; read the field). A consumer —
   human or LLM — debugging from a slice must be TOLD when the slice is
   incomplete; never present a partial slice as the whole story.

3. **A default that no rule chose.** When a decider returns an id that names
   no branch, the `setDefault()` branch runs. Its control edge reads
   `[control: default path: returned "aprove", which names no branch]`, never
   the label of the rule that returned the id.

Edge weights are consumer-injected via `causalChain(..., { weigh })` — the
engine never computes them (plug in embedding similarity, influence scores,
etc., the same pattern as `NarrativeFormatter`).

Example: [examples/runtime-features/causal-control-deps/01-credit-fixture.ts](../../examples/runtime-features/causal-control-deps/01-credit-fixture.ts)

---

## Multiple Recorders

Attach as many recorders as you need. Each receives every event independently.
`attachFlowRecorder` is **idempotent by ID** — attaching a recorder whose `id`
matches an already-attached one replaces it (prevents accidental double-counting);
distinct IDs coexist.

```typescript
executor.attachFlowRecorder(new WindowedNarrativeFlowRecorder(3, 2)); // narrative
executor.attachFlowRecorder(metricsRecorder);  // telemetry
executor.attachFlowRecorder(auditRecorder);    // compliance
```

### Error Isolation

If a recorder throws, the error is swallowed and execution continues to the next recorder. A failing recorder never breaks your pipeline.

### Detaching

```typescript
executor.detachFlowRecorder('metrics'); // removes by ID
```

---

## Performance

- **Optional prose:** Disabling narrative omits prose recording; eligible component observers still receive their own events.
- **Empty delivery path:** A hook returns without delivery when neither global recorders nor eligible component ports are attached.
- **Separate strategies:** Import only the built-in recorder strategies you use. Whether unused exports are removed depends on your bundler.
- **Measure your graph:** Recording cost depends on attached hooks, event payloads and recorder behavior; no fixed timing or allocation bound is promised.

---

## How It Works Internally

```
FlowchartTraverser
     │
     └── HandlerDeps.narrativeGenerator = FlowRecorderDispatcher
              │
              ├── implements IControlFlowNarrative
              │
              ├── attach(recorder) / detach(id) — manages N FlowRecorders
              │
              └── Each hook: for (const r of recorders) { try { r.onX?.(event); } catch { } }
```

The `FlowRecorderDispatcher` implements the existing `IControlFlowNarrative` interface, so it drops into the traverser without any handler changes. The handlers call `narrativeGenerator.onLoop(...)` etc. exactly as before — but now the call fans out to N observers instead of one.

For reference, see:
- [src/lib/engine/narrative/types.ts](../../src/lib/engine/narrative/types.ts) — FlowRecorder interface and event types
- [src/lib/engine/narrative/FlowRecorderDispatcher.ts](../../src/lib/engine/narrative/FlowRecorderDispatcher.ts) — Dispatcher implementation
- [src/lib/engine/narrative/NarrativeFlowRecorder.ts](../../src/lib/engine/narrative/NarrativeFlowRecorder.ts) — Default narrative recorder
- [src/lib/engine/narrative/recorders/](../../src/lib/engine/narrative/recorders/) — built-in narrative strategies (7 loop strategies + `ManifestFlowRecorder`)
