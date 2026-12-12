# Choosing a recorder with two clocks

**12 December 2026** · Apple M5 Pro · macOS arm64 · Foottrace 2.3.1 · Local source at `674c20ff7fe7814bcf2980e427f3844bea26b969`

A shop wants to show a receipt as soon as checkout finishes. Can extra diagnostics finish later? Measure the time until the chart returns. If the process must shut down after every checkout, measure the time through drain too. The second clock starts with the first, so **never add the two times**.

## What we learned

- **Keep small hooks inline.** In the 785-byte gzip case, sending work to a worker increased median time through drain on both Node versions. Tiny differences in return time varied between runs.
- **Use native async operations when available and measure the event copy.** With 105,714 bytes on Node 24, async gzip in a deferred listener returned in 0.611 ms versus 0.981 ms for synchronous gzip in a deferred listener. Inline returned in 0.609 ms. Those inline and native async return times are too close to rank confidently. The worker returned in 0.850 ms and finished in 1.716 ms. Even the deferred event counter took 0.446 ms, including capture.
- **Try a warm worker for expensive JavaScript on small inputs.** With 1,024 passes over 785 bytes, Node 24 returned in 0.098 ms with a worker versus 0.842 ms inline. Including the worker reply took 0.956 ms. A caller that waits for all the work loses that return-time advantage.
- **Require a separate storage receipt for saved evidence.** All 1,296 worker events, including warmups, were checked in the receiver and acknowledged. The benchmark performs no durable writes.

## How to read these numbers

Each cell reports milliseconds. For each process, p50 is the median and p95 uses nearest rank on 60 timed runs after 12 warmups per row. The table takes the median of each statistic across three fresh processes. The last column shows the lowest and highest process medians for return. This measures one batch at a time with a warm worker, including capture, validation, messaging and the chosen hook. Empty hooks still count the event. Each payload travels in the actual emitted event.

The CPU case is an intentionally expensive JavaScript loop. The gzip case serializes the delivered array, compresses it and hashes the result. The byte count is JSON for the array alone. The async gzip row still encodes the JSON on the main thread. These data do not measure startup, parallel throughput, resource use, event-loop delay, storage, or network latency.

### Node 24.21.0 · JavaScript computation · 785 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.079 | 0.110 | 0.079 | 0.111 | 0.058–0.096 |
| deferred-empty | 0.081 | 0.127 | 0.082 | 0.128 | 0.063–0.086 |
| inline | 0.842 | 0.909 | 0.842 | 0.910 | 0.767–0.842 |
| deferred | 0.860 | 0.916 | 0.863 | 0.917 | 0.781–0.862 |
| worker | 0.098 | 0.154 | 0.956 | 1.040 | 0.073–0.117 |

Captures [node24-cpu-1](node24-cpu-1.json), [node24-cpu-2](node24-cpu-2.json), [node24-cpu-3](node24-cpu-3.json).

### Node 24.21.0 · JSON and gzip · 785 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.068 | 0.105 | 0.068 | 0.106 | 0.059–0.068 |
| deferred-empty | 0.070 | 0.115 | 0.071 | 0.116 | 0.062–0.072 |
| inline | 0.076 | 0.147 | 0.076 | 0.148 | 0.064–0.085 |
| deferred | 0.083 | 0.162 | 0.085 | 0.163 | 0.074–0.089 |
| deferred-async-gzip | 0.078 | 0.167 | 0.134 | 0.289 | 0.072–0.092 |
| worker | 0.097 | 0.139 | 0.150 | 0.258 | 0.079–0.100 |

Captures [node24-gzip-1](node24-gzip-1.json), [node24-gzip-2](node24-gzip-2.json), [node24-gzip-3](node24-gzip-3.json).

### Node 24.21.0 · JSON and gzip · 105,714 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.082 | 0.120 | 0.082 | 0.121 | 0.043–0.083 |
| deferred-empty | 0.446 | 0.559 | 0.447 | 0.560 | 0.408–0.454 |
| inline | 0.609 | 0.735 | 0.609 | 0.736 | 0.479–0.612 |
| deferred | 0.981 | 1.178 | 0.982 | 1.180 | 0.860–0.982 |
| deferred-async-gzip | 0.611 | 0.763 | 1.116 | 1.373 | 0.548–0.617 |
| worker | 0.850 | 1.043 | 1.716 | 2.012 | 0.780–0.889 |

Captures [node24-gzip-1](node24-gzip-1.json), [node24-gzip-2](node24-gzip-2.json), [node24-gzip-3](node24-gzip-3.json).

### Node 22.16.0 · JavaScript computation · 785 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.069 | 0.111 | 0.070 | 0.111 | 0.064–0.100 |
| deferred-empty | 0.072 | 0.133 | 0.073 | 0.134 | 0.070–0.088 |
| inline | 0.821 | 0.911 | 0.821 | 0.911 | 0.779–0.846 |
| deferred | 0.840 | 0.907 | 0.840 | 0.909 | 0.795–0.869 |
| worker | 0.090 | 0.138 | 0.879 | 0.981 | 0.085–0.120 |

Captures [node22-cpu-1](node22-cpu-1.json), [node22-cpu-2](node22-cpu-2.json), [node22-cpu-3](node22-cpu-3.json).

### Node 22.16.0 · JSON and gzip · 785 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.067 | 0.105 | 0.067 | 0.106 | 0.065–0.088 |
| deferred-empty | 0.072 | 0.132 | 0.072 | 0.133 | 0.071–0.089 |
| inline | 0.079 | 0.121 | 0.079 | 0.121 | 0.073–0.113 |
| deferred | 0.085 | 0.132 | 0.086 | 0.133 | 0.083–0.120 |
| deferred-async-gzip | 0.083 | 0.112 | 0.135 | 0.257 | 0.082–0.116 |
| worker | 0.099 | 0.149 | 0.140 | 0.271 | 0.091–0.124 |

Captures [node22-gzip-1](node22-gzip-1.json), [node22-gzip-2](node22-gzip-2.json), [node22-gzip-3](node22-gzip-3.json).

### Node 22.16.0 · JSON and gzip · 105,714 bytes

| Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 | Return p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| inline-empty | 0.110 | 0.176 | 0.110 | 0.177 | 0.073–0.120 |
| deferred-empty | 0.458 | 0.564 | 0.459 | 0.565 | 0.434–0.472 |
| inline | 0.555 | 0.743 | 0.556 | 0.744 | 0.512–0.609 |
| deferred | 0.941 | 1.145 | 0.941 | 1.146 | 0.887–0.987 |
| deferred-async-gzip | 0.614 | 0.709 | 1.062 | 1.379 | 0.560–0.624 |
| worker | 0.876 | 1.000 | 1.684 | 2.020 | 0.809–0.892 |

Captures [node22-gzip-1](node22-gzip-1.json), [node22-gzip-2](node22-gzip-2.json), [node22-gzip-3](node22-gzip-3.json).

## Reproduce or check the archive

Follow the [benchmark procedure](../../README.md) three times for each runtime. Run the commands serially. Compare only matching workloads and inputs. Each capture stores the environment, exact source revision, input SHA-256, receipt counts, output digests, all timing pairs and a checksum. The measured source hash is `f58e1946b0a7e2290f1d398e4e5c1c6b22201ff2c6edc8bf6ff5bd960602fe64`.

From the repository root, verify each set using its own Node version to reproduce gzip bytes. The reporter checks every capture and prints the per-process numbers. Sort the three values for each matching cell and take the middle one before rounding.

```sh
# Node 24.21.0
node bench/worker-recorders/report.mjs bench/worker-recorders/results/2026-12-12/node24-*.json

# Node 22.16.0
node bench/worker-recorders/report.mjs bench/worker-recorders/results/2026-12-12/node22-*.json
```

Keep new measurements in a fresh dated directory. A different machine, payload shape or shutdown policy can change the choice. Treat the archive as a measurement of this source revision, separate from a published release or a performance guarantee.
