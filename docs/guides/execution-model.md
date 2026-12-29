# Execution Model — the supported envelope

> **Like:** a rental car contract. The engine is happy to be driven hard — but
> here is what the warranty actually covers, in writing, so you find out from
> this page and not from a corrupted trace.

This page states footprintjs's *operating envelope* honestly: what one executor
is for, where the depth budget actually sits, what each read/write costs today,
and exactly what a pause checkpoint does and does not capture.

## One executor = one in-flight execution

`FlowChartExecutor` holds **per-run state on the instance** — the active
traverser, the `runId`, the execution counter, the last checkpoint — and
`run()` clears attached recorders when it starts. Two concurrent `run()` (or
`resume()`) calls on the same executor would interleave runIds and
cross-contaminate recorder/narrative state, so the executor **throws** on
concurrent entry:

The error is `RunInFlightError`, exported from `footprintjs`, with code
`ERR_RUN_IN_FLIGHT`. Its `runnerId` is the display label `FlowChartExecutor`;
it is not a unique identity or an authentication claim. `activeRunId` is present
only after native ID generation. Admission happens before schema and option
callbacks, recorder reset or resume notification, and remains held through the
native returned promise, including recorded sink settlement.

**The server pattern:** build the chart once (module level — charts are
immutable), create a **fresh executor per request**:

```ts
const chart = flowChart(...).build();   // once

app.post('/run', async (req, res) => {
  const executor = new FlowChartExecutor(chart);   // per request
  res.json(await executor.run({ input: req.body }));
});
```

**Sequential reuse is fine** (run → run, run → pause → resume). After multiple
runs on one executor, the introspection getters — `getSnapshot()`,
`getCheckpoint()`, `getNarrativeEntries()` — are **last-run-wins**: they report
whichever run/resume most recently executed. Capture values you need to retain;
these raw getters do not become per-run handles.

## A reusable logical runner

`createRunLifecycle` is the ownership boundary for a reusable component built
around a compiled chart. Build it once per logical runner. Different lifecycle
objects can run concurrently, even when they share a display label or chart.
One object's `withRun` reserves synchronously, before caller code, and holds
ownership through setup, native execution, postchecks and registered cleanup.

```ts
import {
  createRunLifecycle, flowChart,
  type RunLifecycle, type RunSlot,
} from 'footprintjs';

let owner: RunLifecycle;
let counts: RunSlot<{ count: number }>;
const chart = flowChart<{ result?: number }>('Count', async (scope) => {
  const bound = owner.forScope(scope);
  const local = bound.local(counts, () => ({ count: 0 }));
  local.count += 1;
  scope.result = local.count;
}, 'count').build();

owner = createRunLifecycle(chart, { runnerId: 'counter' });
counts = owner.slot('runtime');

async function count() {
  return owner.withRun(async (run) => {
    await run.execute({ kind: 'run' });
    // Typed validation and required filing belong inside this owned body.
    return run.snapshot()?.sharedState.result;
  });
}
```

The body may request zero or one native execution. A body that omits `await`
does not release early: its started native promise is observed and joined.
A body failure requests cancellation through the existing native signal path
and still joins settlement. This does not prove that abandoned underlying I/O
stopped. `onFinalize` registers cleanup in reverse order; pending cleanup keeps
the runner busy. Every cleanup runs even after another fails. The original
body failure wins, otherwise the native/setup failure, otherwise the first
cleanup failure. Secondary failures are observed and reported as value-free
counts through the existing logger; diagnostic logging is not a new awaited
dependency.

### Finish inside the body

By default the finalizers run after the body returns, so they run outside any
async context the body set up. Code that wraps the body's work, for example in
an `AsyncLocalStorage`, cannot see what they file. `run.finish()` runs them
from inside the body instead, while the lease is still held:

```ts
import { createRunLifecycle, flowChart } from 'footprintjs';

// An AsyncLocalStorage<string> from node:async_hooks.
declare const turn: { run<R>(store: string, work: () => R): R; getStore(): string | undefined };
const owner = createRunLifecycle(flowChart('Work', () => undefined, 'work').build(), { runnerId: 'turns' });

await owner.withRun((run) =>
  turn.run('turn-1', async () => {
    run.onFinalize((end) => console.log(turn.getStore(), end.kind)); // "turn-1 completed"
    await run.execute({ kind: 'run' });
    await run.finish();
  }),
);
```

- `finish()` waits for a started execution, then decides the end from it:
  `failed` (cancellation included), `paused`, or `completed`. The finalizers
  get that end, once, in reverse order. A body that requested no execution
  finishes as `completed`.
- Calling it is the body's word that its own part did not fail. A body that
  throws afterwards still rejects `withRun` with its error and still withdraws
  the SAME continuation, but the finalizers do not run again and the end they
  saw stands. Call `finish()` only once the body's outcome is settled.
- It rejects with the first cleanup failure, unless the run paused (a pause
  wins, as before). `withRun` keeps the same failure precedence.
- A second call shares the first and runs nothing again. A call after the body
  settled refuses (`Owned run body has closed`, then `Owned run has retired`):
  the point is to run inside the body.
- After `finish()`, `onFinalize` refuses with `Owned run has finished`, so a
  cleanup can never be registered and then silently skipped; `execute` refuses
  the same way.
- The lease and pause ownership do not change: a second `withRun` is still
  refused until the body returns, and `continuation()` is offered only after it.
  `withRun` releases the lease as before and finalizes nothing again.
- A body that never calls `finish()` behaves exactly as before.

Runnable: `examples/runtime-features/run-lifecycle/02-finish-inside-body.ts`.

Private slots have two lifetimes. A `leg` slot is shared through one native
root leg. A `runtime` slot is separate for each runtime invocation, including
each mount of a shared child. Inside compiled stages use `forScope(scope)`;
`view()` is the external read door and cannot identify a mounted invocation.
A child mounted by two parents gets separate banks, without calling its public
run method or starting a second executor. Arbitrary application closure state
is not automatically isolated: move per-run values into these explicit slots.

Declare keys before first admission or valid mounted use. `read` distinguishes
absent from stored `undefined`; `local` initializes synchronously once; `set`
replaces a cell; `take` reads and deletes it synchronously. Wrong-owner or
fabricated keys refuse. A retired binding can read an existing old cell but
cannot initialize or replace one. Values themselves are opaque and are not
deep-frozen; a stored Promise is not automatically awaited. Cells, credentials
and programs never automatically enter state, env, checkpoints or recorder
payloads. They are not a persistence or authorization mechanism.

`run.origin` is undefined before native origin admission. Optional synchronous
`onOrigin(cells, origin)` setup runs after the native ID is bound and before the
first run-start/stage hook. Its temporary cell capability expires when the
callback returns. A returned thenable is a contract error; the lifecycle still
observes and joins it, with no stage started. Setup also accepts ordered native
recorder attachment descriptors, each with its existing `AttachRecorderOptions`,
redaction and optional native narrative options. Inline evidence and deferred
observers keep their different existing delivery semantics. `narrative: {}`
explicitly enables the native narrator with its defaults; absence adds no new
enable call.

`view()` exposes the active execution, then the latest actual execution between
admissions. During preparation a snapshot is undefined, not the preceding run's
heap. A captured view stays attached to that execution; if its executor starts
another native leg, its methods throw `TypeError` before reading the newer leg.
The native snapshot's borrowed-value and redaction rules still apply: a captured
view fixes identity, not the mutability of a live heap. Unknown redaction coverage
in a framework adapter must still refuse public serving.

After a native pause, `continuation()` returns its opaque token only while idle.
Resume with `{ kind: 'resume', mode: 'same', continuation, input }` to retain that
executor's native log/counters/narrative. It consumes the latest token once,
including an attempt later refused during setup or native validation. A new
native leg gets a new native ID and new private banks. Old scope bindings keep
their old origin and bank; they do not follow a reused runtime. The retained
native log address is not rewritten to equal the new leg ID.

For persistence, save `token.checkpoint()` and use
`{ kind: 'resume', mode: 'fresh', checkpoint, input }` after loading it. The
export is detached native checkpoint data; serializing the token itself cannot
restore its process-local capability. Framework history-only continuations
remain a separate validated domain contract. No private cell or token supplies
a distributed lock, authentication or exactly-once execution guarantee.

## Depth budget — what the 500 actually limits

The traverser is a **trampoline**: linear `next` hops, loop edges
(`loopTo` / dynamic next), and dynamic re-entries are followed in an
iterative driver loop, so neither the call stack nor the retained promise
chain grows with chain length or loop count. `MAX_EXECUTE_DEPTH = 500` caps
**tree nesting only** — one tick per fork child, per decider/selector branch
dispatch that must return to its invoker (a decider with its own
continuation), per subflow mount frame in the parent (the subflow body runs
on a fresh traverser with its own budget).

Practical consequences:

- **Linear chains and loop iterations are unbounded by depth.** A 5,000-stage
  chain or a 10,000-iteration `loopTo` loop runs at the default `maxDepth`
  with a flat stack (measured: 10k iterations of an agent-style loop chart
  in ~0.5 s, peak engine depth 1 — pre-trampoline the same chart hit the
  depth wall at iteration 249).
- **The loop-iteration limit is the binding constraint for loops** — default
  1000 per node, with its own actionable error
  (`Maximum loop iterations (N) exceeded for node '…'`). Raise it per run
  via `RunOptions.maxIterations` (propagates to subflows); the documented
  limit is now actually reachable instead of the depth guard firing first.
- **Fn-bearing dynamic-next chains share that budget.** A stage that returns
  a fresh function-bearing `next` node bypasses the per-node loop counter
  (no back-edge to count), so the run-total chain of such hops is bounded by
  the same `maxIterations` (default 1000) with its own error
  (`Maximum dynamic-next continuations (N) exceeded at stage '…'`) — a
  runaway dynamic chain errors instead of running forever on the flat
  trampoline.
- **Memory still bounds long loops.** Per-iteration state deltas, commit-log
  entries, and narrative entries all accumulate. In particular, appending to
  a tracked **array** each iteration makes every commit record the full
  changed array — retained commit-log size grows O(N²) and OOMs around a
  couple thousand iterations on an 8 GB machine. Keep tracked state bounded
  (scalars, windowed arrays) for long loops, or accept the cost deliberately.
- `RunOptions.maxDepth` still guards runaway **recursive composition**
  (unbounded nested dispatch). It counts NESTING along the call path —
  parallel siblings share one level, so a fork of any width is one level.
  500 covers any realistic chart shape; raising it is rarely needed now that
  chains, loops and fan-out width don't consume it. A reached cap fails the
  run: `onError` fires and `run()` rejects with `TraversalDepthError`.

Splitting long linear chains into subflows is no longer necessary for depth —
compose subflows for meaning, not to dodge a frame budget.

## Stage boundaries are scheduling points — by design

The traverser `await`s every stage function, so the JavaScript microtask
queue runs at **every stage boundary** — even in a pure-CPU chart with no
I/O anywhere. This is a deliberate structural guarantee, not an accident
of async style:

- As a chart **grows** — more stages, deeper subflows, longer loops — its
  number of scheduling points grows with it. The engine never degenerates
  into one long synchronous block.
- Consumer stage code is free to be heavy: the boundary awaits guarantee
  the platform (timers, promise continuations, and anything scheduled on
  microtasks) gets the thread between stages, regardless of what a stage
  did inside.
- The granularity is the **stage**: JavaScript cannot preempt, so a
  synchronous loop *inside* one stage runs to completion before the next
  boundary. If you need finer-grained breathing, split long CPU work
  across stages — the boundaries do the rest.

## Clone-cost model — what a stage pays today

State safety is bought with structured clones. Current costs per stage:

| Operation | Cost today |
|---|---|
| Stage's first **write** | Constructs the transaction buffer: **zero state clones** since 9.29.0 (copy-on-write) — it holds committed state by reference and copies its root; each write copies only the containers on its own path. (Before 9.29.0: two `structuredClone`s of the entire shared state.) |
| First read of a committed container AFTER the stage's first write | One `structuredClone` of THAT value — the stage's private copy, taken once per container per stage (so an in-place edit of a read stays private, as before) |
| Reads before any write (`getValue`/`getValueDirect`) | **Zero state clones** — reads never construct the buffer; they read straight from shared memory until a write exists (#13) |
| Each tracked read (`getValue`) | Policy-gated (#14): under the DEFAULT `readTracking: 'full'` one `structuredClone` of the value, taken ONCE for each object a key holds in the stage, not at every read (a text or a number is kept without a clone). A key the stage itself has written is cloned at every read from then on, so a loop that writes the list it walks (`s.items[i].done = true`) still pays per read: take the list into a variable first. A cheap type/size/preview marker under `'summary'`; **zero** under `'off'` |
| Each net-changing write | **Zero clones at write time** since 9.23.0: the buffer and write tracking hold references until commit. At commit, one clone per surviving path for the record, plus the write-TRACKING retained form, taken once per key. That retained form is policy-gated (#13c-A): a clone under the DEFAULT `writeTracking: 'full'`; a cheap type/size/preview marker under `'summary'`; **zero** under `'off'` |
| TypedScope object/array write | The same as any write: since 9.24.0 the proxy hands the value over as assigned (no JSON round-trip) |
| `getValueDirect` | No tracking, no per-read clone (the escape hatch for hot reads) |
| Commit of a writing stage | The next state generation copies the root and the containers on each written path and SHARES the rest (9.29.0) — independent of everything the stage did not write. (Before: one `structuredClone` of the entire state per commit, two with a redaction mirror.) |
| Commit of a read-only / no-touch stage | **Zero clones** — the (empty) commit bundle is still recorded, but without buffer construction or state replay |

Rules of thumb: a huge key costs a stage only when the stage writes it, or reads
it after its first write (since 9.29.0 nothing clones the whole state; before,
one huge key taxed every **writing** stage); prefer `getValueDirect` for read-hot inner loops;
batch array writes with `$batchArray`. For read-dominated production workloads
(agent loops), turn the read snapshot off wholesale:
`new FlowChartExecutor(chart, { readTracking: 'off' })` (or
`executor.setReadTracking('off')` before `run()`). The policy changes ONLY the
snapshot's `stageReads` payload — `onRead` events pass the live reference (never
cloned), so narrative and recorder output are identical in every mode. Measured:
50 tracked reads of a 1MB value take 1.9ms under `'full'` (one clone, kept for the
stage) and **6µs** under `'off'` — `bench/BASELINE.md` §A. (Up to 11.2.0 `'full'`
cloned the value at every read: 85ms for the same 50 reads.)

The write side has the independent sibling dial (#13c-A):
`new FlowChartExecutor(chart, { writeTracking: 'summary' })` (or
`executor.setWriteTracking(mode)` before `run()`). It gates ONLY the
write-tracking clone into `stageWrites` — and, because the commit observer
payload is a spread of that view, `ScopeRecorder.onCommit` mutations carry the
same markers (`'summary'`) or arrive empty (`'off'`). Everything else is
untouched in every mode: the write still commits (shared state, commit log,
`onWrite` events, narrative are byte-identical), and redaction takes precedence
over the dial (`'[REDACTED]'` under `'full'`/`'summary'`, nothing retained
under `'off'`). The commit log's full value payloads are deliberately NOT
gated by this dial — the separate `commitValues: 'delta'` dial (#13c-B) encodes them as deltas.

`onWrite` reports each staged scope operation. With write tracking enabled,
`onCommit` and `stageWrites` retain the stage's last tracked write per key,
including writes that leave the value unchanged. The commit log records net
value changes per stage. A retained write can show that the stage wrote a key
even when an earlier stage remains the source of its value. If the recording
has no retained write evidence, that recording cannot establish whether the
stage wrote the key.

For example, Seed sets `complete = true`, then Audit sets `complete = true`
again. With full write tracking, the recording shows the following for Audit.

| Where you look | What you see |
| --- | --- |
| `onWrite` | One write of `complete` with the value `true`. |
| Saved `stageWrites` | An entry for `complete` holding `true`. |
| Commit log | An Audit bundle with no trace row for `complete`. |

One contract to know when reading at the `ScopeFacade`/`StageContext` tier:
**read values are borrowed — do not mutate them.** Pre-write reads return
references into committed shared state (edited in place and written back, such a
value records NO change since 9.29.0 — the diff base is that same object; dev
mode warns); post-write reads return the stage's own copy (taken on the first
read of each container). Write changes back via `setValue`/`updateValue`.
TypedScope consumers are safe automatically (the proxy routes every mutation
through tracked writes). See `src/lib/memory/README.md`.

### Outside-input evidence

Use `.outside('clock')` on a stage that reads a clock. For example, a Quote
stage can read a tracked `price`, read the clock to choose an expiry, and
write `expiresAt`. The walk back from `expiresAt` retains the recorded price
dependency and shows `outside: clock` beside Quote.

A native `scope.$call('quotes.price', fn)` marks the owning commit when the
call starts. It lists distinct public target names from retained native
attempts. The target list is marked incomplete when a started attempt has
no retained row. Refused calls that never enter the callback supply no marker.

Use public labels from code for declarations and call targets. Arguments,
answers, credentials, and error text stay out of `outsideInputs`. A clock,
closure or other outside value used without a declaration can go undetected.

### Staging-state lifetime — released at commit (#13b)

A stage's transaction buffer (before 9.29.0 two full-state clones; now a root
copy plus whatever its writes and reads copied) and its first-touch state view (a
reference pinning one committed-state **generation** — generations share every
unchanged subtree since 9.29.0) live exactly as long as the stage **executes**. `StageContext.commit()` releases both at its end; they
re-create lazily if the engine touches the context again (fork double-commits,
subflow output double-commits — all observably identical, byte-for-byte).

This is what keeps LONG RUNS bounded by the audit trail instead of by state
history: the execution tree retains one `StageContext` per executed stage for
the lifetime of the run, and before the release each context pinned a distinct
full-state generation plus two clones — O(N²) retained heap on loop charts
(measured 849MB at 500 iterations on a growing-history chart; a 500-iteration
agent OOMed a default Node heap). After the release the tree retains **zero**
buffers and **zero** state generations; what still grows per iteration is the
audit surface by design — the commit log (each bundle records the full changed
value) and the per-stage `stageReads`/`stageWrites` snapshot clones
(`readTracking` (#14) gates the read half; `writeTracking` (#13c-A) the write
half; `commitValues: 'delta'` (#13c-B) shrinks the commit log's payloads).

### A list that grows every turn

An agent conversation reads the whole list each turn, to send it to a model, and adds a message. By default the run keeps
a copy of what each turn read and wrote, so the saved record grows with the square of the turns. The
[growing-list example](../../examples/runtime-features/long-loops/03-growing-list.ts) reads the list, adds one 2 KB
message per turn and saves the snapshot with `stringifySnapshot`:

| How the list grows | 50 turns | 100 turns | 200 turns |
| --- | --- | --- | --- |
| `push`, default options | 7.79 MB | 30.80 MB | 122.48 MB |
| `scope.$update('messages', [m])`, default options | 2.82 MB | 10.72 MB | 41.72 MB |
| The larger of the two, with the three options below | 0.25 MB | 0.49 MB | 0.98 MB |

```typescript
const executor = new FlowChartExecutor(chart, {
  commitValues: 'delta',
  readTracking: 'summary',
  writeTracking: 'summary',
});
```

Use these three options for a long loop. The commit log then stores what each stage changed, and `commitValueAt` from
`foottrace` still gives the full list at any step. A stage's own `stageReads` and `stageWrites` hold a type and a size in
place of a list (a text or a number also keeps a short preview), and so do the mutations handed to
`ScopeRecorder.onCommit`. `$update` alone is not enough: it records only the new message, but the read still keeps a copy
of the list.


**Per-call limits:** `maxDepth` and `maxIterations` are options of the CALL —
`resume()` does not inherit the values passed to `run()`; supply them again
(iteration counters reset on resume).

## Pause / resume — what a checkpoint captures

A checkpoint is JSON-safe and contains what `resume()` reads, plus the
pause's own record: `sharedState`, the paused stage id + subflow path (and
`pausedBy`), the pre-pause scope of each subflow on that path
(`subflowStates`), the execution and visit counters, any parallel siblings
still waiting (`pendingPauses`), the redaction marks (names only), and
`pauseData` / `pausedExecution` / `invokerStageId` / `pausedAt`. When one stage
asks a second question, it also holds that stage's earlier answers
(`answeredQuestions`).

A fork or selector with nothing after it gives the table of its branches. When
one branch pauses, the checkpoint also holds what the finished branches gave
(`settledFanOuts`): they do not run again, and the table is the same as without
the pause. Real values in full, so a branch's returned value must be JSON-safe
to store the checkpoint as JSON. A failed branch comes back as an `Error` with
its name, message and code, without its stack or other fields. An `Error` deeper
inside a returned value is not rebuilt: JSON turns it into `{}`. This includes a
failed branch of a fork inside an `addParallelForEach` item. If a branch loops
back above its own fork or selector, the resume gives the table of the last pass
only.

A step in a branch of a fork or selector writes under `runs.<branch id>`, before
the pause and after it. So the step after the fan-out reads an answer kept by the
branch `review` as `scope.$read('runs.review.approved')`, or
`runs.sf/review.approved` in a chart mounted as `sf`. For a chart used both ways,
make the branch a mounted sub-flow whose `outputMapper` gives the answer back.
A decider's branch has no place of its own: `scope.approved` is the same key for
both.

Ask before a branch loops back above its own fork or selector, not after. The
resume reads a step's place from the chart, which cannot show that the step ran
inside another branch, so its answer can be lost and a later step skipped.

A question can be asked inside a lazy sub-flow. Its chart is not in the
checkpoint: `resume()` loads it again first, with the same loader and within its
own signal and time limit. If the load fails, `resume()` rejects before it
touches anything, and the question stays open. The charts of questions that still
wait beside it are loaded too. If one of those fails to load, this answer is
refused as well, and you can give it again.

A question can be asked in an item of `addParallelForEach`. The checkpoint then
holds the items that still wait and what the finished ones gave
(`settledFanOuts`), so it grows with them, and both must be JSON-safe to store it
as JSON. Items that wait together are asked in turn, and no finished item runs
again. `resume()` calls `branch(item, index)` again for the waiting items, with
the item from the checkpoint. So let `branch` depend on nothing but its
arguments. If it throws, `resume()` rejects before it touches anything, and the
question stays open. `items` is not called again. What it wrote to the state is
saved with the question, and the record shows the step twice: once with what
`items` wrote, once with the results.

A resume runs an interrupted stage from its top, so a stage may ask more than
one question:

```typescript
const name = interrupt<string>(scope, { reason: 'Name?' });
const city = interrupt<string>(scope, { reason: 'City?' }); // `name` keeps its own answer
```

Every call returns the answer to its own question, on every run. To ask again
after an answer you refuse, assign what the second call returns:

```typescript
let amount = interrupt<number>(scope, { reason: 'Amount?' });
while (amount > 100) amount = interrupt<number>(scope, { reason: 'Over the limit of 100. Amount?' });
```

A step made with `addPausableFunction` may do both: ask with `interrupt()` in
`execute`, then return its own question, which `resume` answers. `execute` runs
from its top until it returns, and what it returns is asked like any other
question.

A step may not ask after it has called `$break`. A pause would forget the
`$break`, so such a step stops the whole run with an error. `$break` does not
leave the function, so leave it yourself:

```typescript
if (!allowed) return scope.$break('refused'); // ends here, and asks nothing
return { reason: 'Approve the payment?' };
```

To ask and then end, ask first. `$break` after the last answer is fine, also in
the `resume` handler:

```typescript
scope.why = interrupt<string>(scope, { reason: 'Why is it refused?' });
scope.$break('refused');
```

In a mounted chart, or in a branch of a fork or selector, `$break` ends only that
part, and the steps after it still run. Hand the refusal on, so that the next
step can read it. `propagateBreak: true` on a mount also ends the chart around
it, but not from a fork or a selector: the step after those still runs.

With `retry`, a `$break` counts for the step, not for the attempt that called it.
One from an attempt that failed, or one that arrives late from an attempt that
ran out of time, also stops a later attempt that asks. The late one depends on
timing, so the error can come and go.

The error ends the run past a `catchError`, and past a fork that goes on without
a failed branch. It does not where another error takes its place, may be kept
like any other, and the next step runs. That happens when the step, another
branch of its fork, or a per-item step around it also wrote a value that cannot
be stored, and when another branch of a `failFast` fan-out failed first.

Do not call `interrupt()` in the `resume` handler. It runs `execute` again, not
`resume`, so the step asks its own question again, and a handler that always
calls it may never end. Its answer can also reach an `interrupt()` in `execute`
that has no `id`.

The engine tells the questions apart by the JSON text of their payload. Give a
question an `id` when two have the same text, or when the text changes from run
to run (a time, a model's wording): `interrupt(scope, { id: 'city', reason })`.
Keep the `id` the same on every run of the stage: a random one is asked for
ever. A question with an `id` takes only an answer given for that `id`. For an
approval, put what is approved in it (`refund-4200`), so a changed amount is
asked again. A question whose text changed and has no `id` still gets the new
answer, and dev mode warns.

A step that does not accept its answer calls `refuseAnswer(scope, error)`:

```typescript
resume: (scope, answer) => {
  const { by } = answer as { by: string };
  if (by !== scope.approver) refuseAnswer(scope, new Error('Not the right person'));
  scope.approvedBy = by;
},
```

It ends the resume, as a cancellation does. `resume()` rejects with that error,
wherever the step is, and no other step starts. The question stays open: call
`resume()` again with the same checkpoint. Any other error is a failed step. In
a branch without `failFast`, or under a `catchError`, the run then goes on, and
the question is closed.

- The refusing step drops its pending writes, including edits made after catching
  the refusal. They stay out of shared state and replay. The failed step and its
  recorded reads remain visible. A refusal cannot undo work already committed
  by this or another step, or effects outside the run.
- It cannot be taken back. Catching the error changes nothing, and neither does
  another error that comes after it.
- A step that already runs beside it finishes, with the retries it has. What it
  did outside the run is done, and it runs again with the next answer. If it asks
  a question after the refusal, `onPause` tells nobody: that question could not
  be answered.
- It counts as long as the resume goes on, also from a step whose own time limit
  has passed. That step can no longer read its scope then, so read what the check
  needs first. When the resume has already ended, it is too late.
- Pass the scope that the step was given for this answer, or another view of it,
  such as `scope.$toRaw()`. A mapper of a sub-flow has none: check the answer in
  a step.
- Most other objects are seen as a mistake, also a scope kept from before the
  pause: the run stops with an error that says so, even in a rule of `decide()` or
  in an `addRetryLoop`. Do not count on that error. These mistakes are not seen,
  and the run can then go on as if nobody had refused:
  - a `catch` around the call, another failure of the same step, or another branch
    that fails first under `failFast`, hides the error;
  - the scope of another run that still goes on speaks for that run, not for this
    one: for example the scope of a step that runs this chart itself;
  - a [custom scope](scope.md#custom-scope-runtime-capabilities) with no
    `ScopeFacade` behind it is known only by the very object that the step was
    given. An older one, or another view of it that you registered, is not
    recognised;
  - a host that drives its own `FlowchartTraverser` (`footprintjs/advanced`):
    there too only the very scope that the step was given counts, so
    `scope.$toRaw()` is not recognised.
- Import `refuseAnswer` from the same build of the package that runs the chart.
  The other build (CommonJS beside ESM) knows only the very scope that the step
  was given.
- A step that resumes another executor itself gets that resume's refusal as an
  ordinary error. To refuse its own answer too, it calls `refuseAnswer` with its
  own scope.
- In a `run()` nobody has answered yet: there it throws the error like any other.

The checkpoint's size is the state's, and that of the items and results named
above, never the run's length (format 2, the lean checkpoint). The earlier answers of a stage that asks more than once are in it
in full, and must be JSON-safe like the state. Format 1 also carried the execution tree and the finished
subflows' results — the run's record, which no resume read: after 60 agent
turns whose resumable state (root plus captures) is 0.13 MB the checkpoint
was 19.3 MB, and is now 0.13 MB (`npx tsx bench/checkpoint-size.ts`). That
record is the snapshot's: keep `executor.getSnapshot()` from before
`resume()` if you want it. A format 1 checkpoint still resumes — the codec's
upcaster drops the two fields.

**Not captured — by design:**

- **The run's history.** The execution tree, the commit log and the finished
  subflows' results are served by `getSnapshot()`, not carried by the
  checkpoint. A subflow that finished inside a paused one is among them. A
  subflow that is itself waiting has no result until it ends.

- **Recorder state.** Checkpoints never capture recorder state. **Cross-
  executor resume** (a fresh executor/process restoring a stored checkpoint)
  therefore starts with an empty narrative — collect what you need before
  discarding the paused executor. **Same-executor resume** preserves and
  accumulates narrative/recorder state across the pause boundary. A fresh
  `runId` is generated for the resumed run either way.
- **Detached children.** `DetachHandle`s and in-flight children started via
  `footprintjs/detach` are invisible to checkpoints — they are fire-and-forget
  by contract. Drain them with `flushAllDetached()` before persisting a
  checkpoint if you need them settled.
- **In-flight timers/aborts.** `timeoutMs`/`signal` belong to the call, not
  the checkpoint; supply them again on `resume()`.

Same-executor resume keeps earlier child results addressable by their runtime
mount IDs. A static subflow path resolves to the latest mount. If the engine
cannot verify that an earlier result is safe under both its original and
current redaction policy, the snapshot reports
`subflowEvidenceGap: 'retained-child-evidence-withheld'`.

Call `executor.getSnapshot({ resumePrefix: true })` or
`view.snapshot({ resumePrefix: true })` to report
`resumePrefixGap: 'resume-prefix-unavailable'` for a restored runtime that
started without its earlier log. Later resumes on that runtime preserve the
gap along with any evidence they do collect.

One more honesty note — now resolved: the checkpoint **is deep-copied at
creation** (one `structuredClone` of every field — `sharedState`,
`subflowStates`, `pendingPauses`, `settledFanOuts`, `pauseData`). It shares
no structure with the engine: mutating a checkpoint you hold cannot corrupt
engine state, and a later same-executor resume cannot mutate a checkpoint
you already persisted. `resume()` is isolated in the other direction too —
it clones the checkpoint pieces it seeds into the engine, so the engine
never holds a reference to your object.

**Where non-serializable values can enter a checkpoint, and what happens to
each:**

- **Diagnostic values** (`$debug`/`$error`/`$metric`/`$eval`) — these accept
  ANY value at write time without cloning, so a logged function/Promise/etc.
  can legitimately be present when a run pauses. They never enter a
  checkpoint (it carries no execution tree), so the pause **succeeds**; the
  live engine diagnostics — `getSnapshot()`, a same-executor resume — keep
  the raw value.
- **`pauseData`** (returned by a pausable stage's `execute()`) — consumer-owned
  checkpoint data, so the JSON-safe contract applies. A non-cloneable value
  here fails the pause with a **descriptive contract error** naming the
  offending checkpoint field (the raw `DataCloneError` is preserved as
  `error.cause`) — instead of silently surviving in-process and breaking on
  real persistence. A naked `DataCloneError` never escapes the executor.
- **Shared state** (stage writes, the executor's `initialContext` /
  `defaultValuesForContext` options) — must be structured-cloneable from the
  start: a function here fails the stage at **commit**, when the transaction
  buffer `structuredClone`s the staged value — long before any pause. A
  `try`/`catch` inside the stage does not see it, and none of that stage's
  writes land.

`getSnapshot().sharedState` is different: in production it remains a
**zero-copy live view** of working memory — treat it as read-only. In dev
mode (`enableDevMode()`) it is a **deep-frozen clone**, so any accidental
consumer mutation throws immediately instead of silently corrupting engine
state. Clone-always in production is deferred until benchmarked (a 1 MB
state costs ~4 ms per `structuredClone`, measured on Node 22/M-series —
fine for a one-off pause, real money for snapshot-polling consumers).

## Saving a run so something else can draw it

A snapshot is what HAPPENED. It is not what the chart LOOKS like — and a
viewer needs both. Save three things together:

```ts
const chart = flowChart<State>('Seed', seedFn, 'seed').addFunction(/* … */).build();

const executor = new FlowChartExecutor(chart);
executor.attachCombinedRecorder(narrative());   // the story, on the snapshot
await executor.run({ input });

const recording = {
  snapshot:  executor.getSnapshot(),      // state + commit log + every recorder's data
  structure: chart.buildTimeStructure,    // THE CHART. Nothing else can draw it.
};
fs.writeFileSync('run.json', JSON.stringify(recording));
```

`buildTimeStructure` is stamped on the built chart by the build-time structure
recorder — stages, edges, and nesting, with no run in it. It is the one
required ingredient `getSnapshot()` deliberately does NOT carry: the snapshot
is per-run and the structure is per-chart, and a chart executed a thousand
times would otherwise ship a thousand copies of the same drawing.

The practical consequence is worth stating plainly: **a saved `getSnapshot()`
on its own cannot draw a chart.** It can colour one — the commit log says
which stage wrote what, in order — but the shape has to come from
`buildTimeStructure`. Save one without the other and the viewer that reads it
has to either go dark or invent a shape; a good one goes dark and says so.

## Summary — the envelope in one box

| Dimension | Supported today |
|---|---|
| Concurrency | one in-flight execution per executor (guarded); executor-per-run on servers |
| Chain length | unbounded (flat trampoline); depth guards tree NESTING only (default 500) |
| Loop iterations | bounded by `maxIterations` (default 1000 per node, raisable per run) and by memory — not by stack depth |
| Dynamic-next chains | fn-bearing dynamic `next` hops bounded by the same `maxIterations` budget (run-total, default 1000) |
| State size | a write costs what it writes (copy-on-write, 9.29.0); a value is cloned when a stage writes it, or reads it after its first write — never the rest of the state |
| Introspection | last-run-wins getters; `sharedState` is a read-only live view (dev mode: frozen clone) |
| Checkpoints | what a resume reads — state, the pause path's subflow states, counters — plus the pause data, **deep-copied at creation**; size independent of the run's length (format 2: no execution tree); **not** recorders, detached children or the run's history |


### Private cells in subflow mappers

Native input mappers receive `(parentData, binding)` and output mappers receive
`(childOutput, parentData, binding)`. The separately supplied
`NativeMappingBinding` captures the mount's parent stage frame before the child
starts. Input and output receive distinct frozen objects naming that same parent
runtime and stage origin. A branch's output write address does not change this
binding. Resolve it with the component owner's `forScope(binding)`; do not resolve
raw parent data or look up the owner's latest run.

The carrier exposes only readonly native `origin` metadata. It can resolve the
existing active private-cell operations, including writes; readonly metadata is
not read-only cell authority. The engine never inserts the binding or its private
cells into mapped data, state, env, records or checkpoints. The existing data,
taint, detachment and merge rules still apply. Retained bindings keep their old
frame and bank after resume; retired writes refuse. Copies or serialized origins
cannot recreate the weak identity registration. This is process-local ownership,
not authentication, deep freezing of host values or a hostile-host sandbox.

The callback binding type is optional because the exported pure mapping helpers
also work outside an engine. Those calls supply `undefined`, which `forScope`
refuses. Actual native mapper calls require an explicitly registered parent stage
frame; a missing frame fails before either mapper rather than guessing an origin.


## Private component state across internal charts

`createRunLifecycle` has three private slot lifetimes. A `leg` slot spans the
native leg. A `runtime` slot belongs to one native runtime, so every subchart
mount gets a different value. A `component` slot fills the middle: one runner's
internal charts share its value, while each independently mounted runner entry
gets a fresh value. The chart is still built once.

Declaring a component slot declares that chart root as a boundary process-wide.
Every entry of the same compiled chart is then a boundary for every lifecycle,
including lifecycles that use only leg/runtime slots. This creates stricter
isolation, never shared state between separate entries. Lifecycles still have
separate slot namespaces. This is cooperative chart configuration, not identity
authentication.

```ts
import {
  createRunLifecycle, flowChart, FlowChartExecutor,
  type RunLifecycle, type RunSlot,
} from 'footprintjs';

let owner: RunLifecycle;
let counter: RunSlot<{ visits: number }>;
const seen: object[] = [];
const internal = flowChart('Internal', (scope) => {
  const cell = owner.forScope(scope).local(counter, () => ({ visits: 0 }));
  cell.visits++;
  seen.push(cell);
}, 'internal').build();
const component = flowChart('Entry', (scope) => {
  const cell = owner.forScope(scope).local(counter, () => ({ visits: 0 }));
  cell.visits++;
  seen.push(cell);
}, 'entry').addSubFlowChartNext('inside', internal, 'Inside').build();
owner = createRunLifecycle(component, { runnerId: 'example' });
counter = owner.slot('component');
const parent = flowChart('Parent', () => undefined, 'parent')
  .addSubFlowChartNext('first', component, 'First')
  .addSubFlowChartNext('second', component, 'Second').build();
await new FlowChartExecutor(parent).run();
console.log(seen[0] === seen[1]); // true: entry and internal chart share
console.log(seen[0] === seen[2]); // false: the second mount is independent
```

Declare component slots before entry. Declaration after graph prefixing works;
declaration after entry does not retarget an existing frame, and access without
the captured boundary refuses. Each new native leg, including same-executor
resume, starts with fresh private banks. Rebuild private computation from
admitted continuation facts; cells never become checkpoint storage. A declared
component retires at its own terminal, even while its parent is still running:
captured bindings keep their reads, and their writes and new finalizer
registrations refuse. The owner's `run` handle stays open until the `withRun` body
closes. An undeclared internal subchart does not retire the component around it.
Input/output mapper bindings name the parent component;
stages inside a declared child name that child's component.


### Advanced mapper execution

The mapper helpers on `footprintjs/advanced` are still pure data helpers. Running
`SubflowExecutor` directly with mappers is not supported: it refuses, because only
the engine's own traversal captures the parent stage a mapper is bound to. Run a
compiled chart through `FlowChartExecutor` or `createRunLifecycle`; there is no
public way to register a parent stage yourself. During a run, an input mapper
receives the binding as its second argument, and an output mapper as its third.
Wrap a function whose extra parameters have another meaning, for example
`inputMapper: (data) => hostMapper(data)`, instead of passing it by reference.

### When `chart.root` is read

Each `run()` and `resume()` reads `chart.root` once, as soon as the call is accepted
and before any caller or setup callback runs. That one value is used for resume
planning, component identity, the runtime's name, traversal, the saved record's
opening metadata and budget warnings. Replacing `chart.root` during setup affects
the next run or resume, not this one. Graph nodes and subflow maps can still be
changed as before.
