# How much time does an observer add?

See the [12 December 2026 results](results/2026-12-12/README.md) for both Node versions, all twelve captures and the two timing tables per workload. Keep this archive unchanged for future comparisons.

From the repository root, with the locked development dependencies ready, run one process at a time. The test uses synthetic data and a local Node worker. Choose a fresh results path for each capture.

```sh
node --import tsx bench/worker-recorders/run.mjs > /tmp/worker-run.json
node --import tsx bench/worker-recorders/run.mjs --cpu > /tmp/worker-cpu.json
node bench/worker-recorders/report.mjs /tmp/worker-run.json /tmp/worker-cpu.json
```

Run the reporter under the corresponding Node version for each pair of files. The reporter requires a matching zlib version for gzip verification. It checks the fixture digests, receipt counts and raw samples before printing Markdown tables. Keep each reviewed JSON alongside its report. The `fp-worker-delivery/1` format is separate from the general engine baseline in `bench/results/baseline.json`. Compare runs on the same machine, Node version, peer and fixture. A modified checkout is labelled. The input hash covers the local engine source, benchmark scripts, package manifest and lock.

## What the two clocks mean

A one-stage chart emits a real `trace.batch` event. By default each recorder takes the **delivered** array of 8 or 1,024 synthetic rows, encodes it as JSON, compresses with gzip and checks its SHA-256 digest. The two empty controls only count events. The worker checks its own output before acknowledgement, then independently reports its verified count via a second port. A failed digest, mismatch in counts, drop or unfinished drain aborts the capture.

The optional `--cpu` run deliberately models a **compute-heavy JavaScript hook** with a small payload. For eight rows, it makes 1,024 passes over the JSON, folding each UTF-16 code unit with XOR and integer multiplication. The hook validates the digest of the input and final accumulator. It performs no compression and omits the async gzip mode. This stress scenario does not predict ordinary recorder cost.

- **Return** ends when `executor.run()` resolves. Use this for callers that can continue while optional diagnostics finish.
- **Through drain** starts at the same instant and ends when `executor.drainObservers()` resolves. Use this if the caller needs every recorder to finish. Nothing is saved to a database.

`inline` and `deferred` both perform synchronous compression. `deferred-async-gzip` delegates gzip to Node's native thread pool. `worker` uses the public recorder to post the event to one warm worker. The timing includes payload cloning and message handoff. A worker can cost more than it saves when a large event costs more to copy than to process.

Each fixture rotates the starting mode over 12 warmup rounds and 60 measured rounds. Executors are reused, with one batch outstanding at a time. Every measured pair in `samplesMs` is [return, through drain] in milliseconds. The p50 is the median and p95 uses nearest rank. Startup, fixture construction, filesystem and network I/O are excluded. Measure sustained throughput, event-loop delays and saturation separately before setting service budgets.

The reporter checks the SHA-256 of the compact JSON before the `captureSha256` field was added. Save this checksum with any published table. It detects accidental edits. It cannot establish authenticity if someone changes both the data and the checksum.
