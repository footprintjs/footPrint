# Deferred observers — "one beat behind" (RFC-001)

Every recorder in footprintjs historically ran **synchronously inline**: an
`onWrite` hook executes inside the producing `scope.setValue(...)` statement,
an `onStageExecuted` hook inside the traversal step. A slow or allocating
observer therefore taxes every stage of every run.

The deferred tier inverts the deal with **one option** on the attach call:

```ts
executor.attachScopeRecorder(metrics, { delivery: 'deferred' });
executor.attachFlowRecorder(audit, { delivery: 'deferred' });
executor.attachEmitRecorder(tokenMeter, { delivery: 'deferred' });
executor.attachCombinedRecorder(observer, { delivery: 'deferred' });

// CombinedRecorder also supports the FIELD form — declare the tier on the object:
executor.attachCombinedRecorder({ id: 'audit', delivery: 'deferred', onWrite, onDecision });
```

Each event is captured into a shared queue. At a microtask checkpoint the dispatcher calls listeners in order. A terminal flush starts outstanding callbacks before returning, subject to a safety cap. The caller decides when to wait for asynchronous work. See [worker delivery](#worker-delivery) to run the callback on another JavaScript thread.

Ordinary observers remain inline by default. The executor creates the dispatcher on the first queued attachment.

## The options bag

Accepted by all four `attach*Recorder` methods:

| Option | Default | Meaning |
|---|---|---|
| `delivery` | `'inline'` | `'deferred'` uses the queue. The worker factory uses that same `'deferred'` queue. |
| `capture` | `'clone'` | Payload materialization — see below |
| `maxQueue` | `10000` | Queue bound (envelopes) |
| `overflow` | `'drop-oldest'` | Policy at the bound: `'drop-oldest'` / `'sample'` / `'block'` |
| `sampleEvery` | `10` | `'sample'` only — admit 1 in N saturated arrivals |
| `flushBudgetMs` | `2` | Per-checkpoint delivery budget; `Infinity` = full drain |

**One queue per executor.** `capture` / `maxQueue` / `overflow` /
`sampleEvery` / `flushBudgetMs` configure the executor's single shared
dispatcher and are applied by the **first** deferred attach; a later attach
passing different values keeps the original configuration and dev-warns
(per-recorder queues would break the total cross-channel event order).

An ordinary recorder can move between inline and deferred by ID. Keep worker IDs distinct and attach the original worker recorder directly.

## Capture policies — what your hooks receive

A deferred hook receives the envelope's **materialized payload**, not the
live event:

- **`'clone'` (default)** — a `structuredClone` of the event: the **same
  shape an inline recorder sees** for ordinary data. Shared memory can retain a live backing store. `{ delivery: 'deferred' }`
  is therefore a drop-in port — `event.key` / `event.value` /
  `event.runtimeStageId` all keep working unchanged. Unclonable payloads
  degrade to `'summary'` with a dev-warn.
- **`'summary'`** — a bounded, reference-free `PayloadSummary` tree
  (depth ≤ 3, ≤ 16 entries/level, ≤ 128 nodes, 80-char previews). Cheapest
  and detached — but it is **not the original event shape**: a recorder
  reading `event.key` must be written against the summary shape instead.
  Choose it explicitly for "what happened" telemetry at minimum cost.
- **`'ref'`** — the live event object, zero copy. The event WRAPPERS the
  engine dispatches are fresh per event, but nested values (e.g. an
  `onWrite`'s `value`) can alias engine state — you assert immutability for
  the delivery window. Dev-warned on every capture.

Redaction always wins: capture happens strictly **after** the redaction
decision at each dispatch site, so a deferred envelope can never contain a
pre-redaction value — under any policy, including `'ref'`.

## Source time positions

When present, `EmitEvent.sourcePosition` records the emitting frame's `runId`,
the owning log's `logRunId` and runtime mount-ID `drillPath`, and the inclusive
`committedThroughIdx` **when `$emit()` ran**, not when the observer receives it.
Successful `clone` capture preserves those values but does not preserve freezing;
`ref` retains the original frozen source metadata. `summary` capture, including a
clone fallback, can lose these fields. Missing position means unknown; do not
replace it with a commit count sampled at delivery.

The position names a committed prefix, not the emitting stage's own commit, its
working/read view or an order among events. Match the snapshot's `logAddress`
and check the index bounds before folding with `stateAt`; the addressed log may
be unavailable, especially for a paused subflow. See the
[source position contract](../../src/lib/recorder/README.md#source-positions-in-emitted-events)
for resume identity and nested-log handling.

## Backpressure — honest, never silent

When a single stage bursts more events than `maxQueue` between two
checkpoints:

- **`'drop-oldest'`** — evict the oldest envelope. Every loss increments
  `observerStats.drops` and leaves a visible gap in the delivered stream.
- **`'sample'`** — under saturation admit 1 in `sampleEvery`; the rest are
  counted drops. A thinned but fresh stream under sustained overload.
- **`'block'`** — lose NOTHING: the overflow event is delivered
  synchronously **inline** instead (you explicitly buy back blocking
  delivery for zero loss; counted in `observerStats.inlineDeliveries`).
  Ordering caveat: an inline-delivered overflow event overtakes the queued
  backlog.

## Terminal boundaries + shutdown

- On completion, rejection or pause, the terminal flush starts queued callbacks synchronously. The safety cap counts any remainder in `observerStats.terminalStranded`.
- A synchronous request to drain from inside a deferred listener returns pending work so it cannot reorder delivery to siblings. Drain from outside the listener.

- **Async listeners** (hooks returning Promises) are never awaited by a
  flush. Before process exit / serverless freeze, settle them explicitly:

```ts
await executor.run({ input });
const { done, failed, pending } = await executor.drainObservers({ timeoutMs: 5_000 });
// Also check queue losses and any recorder-specific receipts.
```

## Stats — `snapshot.observerStats`

Present on `executor.getSnapshot()` only when a deferred observer was
attached (zero-cost discipline for everyone else):

```ts
{
  depth: 0,              // current backlog
  drops: 0,              // events LOST to overflow — also visible as gaps
  flushes: 51,           // completed checkpoint flushes
  budgetExhausted: 0,    // flushes cut short by flushBudgetMs
  p95FlushMs: 0.4,       // rolling p95 flush duration
  inlineDeliveries: 0,   // 'block' refusals delivered synchronously
  inflight: 0,           // async listener continuations not yet settled
  terminalStranded: 0,   // events cut off by the terminal-flush cascade cap
  perListener: { audit: { events: 51, totalMs: 12.3, lastFlushMs: 0.2 } }, // name the hog
}
```

## Worker delivery

Use a worker when each event triggers **expensive JavaScript** and the app can move on before that work finishes. A small event that triggers a large calculation is a good candidate. A large event that only increments a count is a poor one. First measure a deferred listener using a native async operation if one is available.

### A complete Node example

Save these two files together. The app chooses the worker, hooks, queue, deadline and shutdown point. Reuse the worker across runs. This example counts a single event in the worker so the handoff is easy to test. In an app, keep a simple count inline.

`main.mjs`

```js
import { Worker } from 'node:worker_threads';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { workerRecorder } from 'footprintjs/worker-recorders';

const chart = flowChart('Sample', s => s.$emit('batch', [1, 2, 3]), 'sample').build();
const executor = new FlowChartExecutor(chart);
const worker = new Worker(new URL('./metrics.mjs', import.meta.url));
// Keep your own listener until exit, including after close or a timeout.
worker.on('error', () => console.error('Metrics worker failed'));
let metrics;
try {
  metrics = workerRecorder({
    id: 'metrics', worker, hooks: ['onEmit'], maxPending: 64, maxWaiting: 4096, timeoutMs: 30_000,
  });
  executor.attachCombinedRecorder(metrics, { maxQueue: 256, capture: 'clone' });
  await executor.run();
  // The caller can continue here, even while the worker is busy.
} finally {
  try {
    const drain = await executor.drainObservers({ timeoutMs: 5_000 });
    const queue = executor.getSnapshot().observerStats;
    const receipt = metrics?.stats();
    if (!receipt || receipt.done !== 1 || receipt.failed || receipt.refused ||
        receipt.pending || receipt.waiting || receipt.closed || drain.pending || drain.failed ||
        !queue || queue.drops || queue.terminalStranded) {
      console.warn('Metrics incomplete');
    }
  } finally {
    metrics?.close();
    await worker.terminate();
  }
}
```

`metrics.mjs`

```js
import { parentPort } from 'node:worker_threads';
import { listenForRecorderEvents } from 'footprintjs/worker-recorders';

let rows = 0;
listenForRecorderEvents(parentPort, ({ method, payload }) => {
  if (method !== 'onEmit' || payload?.name !== 'batch' || !Array.isArray(payload.payload)) {
    throw new Error('Expected a complete batch');
  }
  rows += payload.payload.length;
});
```

### What crosses the thread boundary

- Use a fresh, trusted worker dedicated to one recorder. Install the listener once. The disposer stops new events while earlier work may still finish. Neither endpoint can be reassigned. The app owns worker start, error handling, recovery and termination.
- Import the executor and factory from the same package instance and module format. Pass the original recorder directly to `attachCombinedRecorder`. Its delivery tier is `'deferred'`. The factory connects the queue to your worker. Supplying a string alone cannot create that connection. A spread copy and a `CompositeRecorder` that contains one are both refused. Moving an existing function into a worker is unsupported. Keep synchronous lifecycle and snapshot logic local.
- Each selected hook receives a captured envelope with `method`, `channel`, `seq`, `runId`, `runtimeStageId`, `capturedAt` and `payload`. A missing run ID can be an empty string. Sequence numbers belong to the executor's shared queue. Filtering and drops can both produce gaps. The listener finishes each accepted message before starting the next, in posting order.
- Capture uses the ordinary event after its channel's privacy rules. A scope recorder's own exception stays local. Selecting `onError` subscribes to flow errors only. Review the selected fields, including flow outputs and message text. An emit name or scope key policy does not scrub every nested value. The worker is trusted app code.
- Send compact plain objects, arrays and primitives. Use data properties and keep other listeners from mutating captured events. The sender refuses captured binary views, shared buffers, maps, `Error` instances and other special objects. A flow error or `onRunFailed` event containing a raw `Error` can therefore increment `refused`. Choose summary capture when a preview suffices. A clone failure can instead produce a `__payloadSummary`. Explicit `capture: 'summary'` also changes the payload shape. Summaries may include previews. The main thread still captures, checks and posts each payload.

### Limits and shutdown

The first queued attach configures the executor. The caller can choose `clone` or `summary` and `drop-oldest` or `sample`. A worker refuses `ref`, `block` and conflicting capture requests. Give it a unique ID. The shared queue counts events. The separate `maxPending` limit counts posted messages awaiting a reply across runs. A flush hands the worker recorder everything queued before any reply can arrive, so events past `maxPending` are held on the main thread, in order, and posted as replies come back. `maxWaiting` (default 4096) bounds that list. None of the three limits bytes.

| What to check | What it tells you |
| --- | --- |
| `executor.getSnapshot().observerStats` | Check `drops` and `terminalStranded` before the worker handoff. |
| `await executor.drainObservers({ timeoutMs })` | Wait for outstanding callbacks and replies. A short wait can leave work pending. Previously settled failures may be absent. Call from outside listeners. |
| `metrics.stats()` | Lifetime counts satisfy `sent = done + failed + pending`. `waiting` counts events accepted but not yet posted. Compare `done` with expected work and inspect `refused` separately. |
| `metrics.close()` | Stop accepting events and fail any outstanding replies. This leaves worker termination to the caller. |

A closed transport, an unsupported payload, a failed post, or an event that arrives while both `maxPending` and `maxWaiting` are reached increments `refused`. A rejected handler fails its message. The deadline is for the next reply: `timeoutMs` with a message outstanding and no reply closes the transport, and each reply restarts it, so a worker that keeps answering stays open however long its backlog. An error, exit, lost message or missed deadline closes the transport, fails all posted messages and refuses those still waiting. A late reply cannot revive them. There is no automatic retry. A failed acknowledgement leaves the remote effect unknown. Use a new worker and recorder for recovery.

An acknowledgement means the trusted handler returned or its promise resolved. Await any work you want included in that reply. For required persisted records use the [record sink](../../src/lib/runner/README.md) and check its flush and storage results separately.

## FAQ

**Can a deferred listener slow down my chart?**

Yes. Events are cloned or summarized on the main thread. The flush budget checks time between events. It cannot interrupt synchronous JavaScript inside a hook. An async function still runs synchronously until it yields.

**What order do I get?**

For ordinary event data the shared queue uses capture order across all three channels. Under `block` overflow a refused event is delivered inline and can overtake the backlog. A worker rejects that policy. Concurrent async listeners can finish in any order.

**What if the process exits?**

A crash or serverless freeze can interrupt work. Drain while the process is still running, check losses and guard the caller's own shutdown deadline.

## When to stay inline

- The executor-owned combined narrator (`enableNarrative()`) stays inline
  and feeds `getNarrativeEntries()` synchronously. An attached `narrative()`
  is an independent view, read through `recorder.getEntries()`; it can run
  inline or deferred without displacing the executor's narrator or changing
  that view's formatting options.
- Recorders whose results you read MID-run with zero lag (e.g. a live UI
  polling between stages) — deferred data is one beat behind until the next
  checkpoint.
- Optional metrics and exporters can use the queue. A required action belongs in an awaited stage or sink.

## See also

- Design: [docs/design/rfc-001-deferred-observers.md](../design/rfc-001-deferred-observers.md)
- Examples: [examples/runtime-features/deferred-observers/](../../examples/runtime-features/deferred-observers/)
  — 01 basic (inline vs deferred, same record), 02 backpressure,
  03 terminal flush, 04 slow-listener bench
- Scheduling background: [execution-model.md — "Stage boundaries are scheduling points"](./execution-model.md#stage-boundaries-are-scheduling-points)
