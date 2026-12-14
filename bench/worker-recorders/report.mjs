import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { cpuPasses, eventName, fixture, record } from './batch.mjs';

// Recompute every published entry from the raw samples. Reject mismatched receipts.
function pair(samples, column, summary) {
  const ordered = samples.map((sample) => sample[column]).sort((a, b) => a - b);
  const middle = ordered.length / 2;
  const p50 = (ordered[middle - 1] + ordered[middle]) / 2;
  const p95 = ordered[Math.ceil(ordered.length * 0.95) - 1];
  assert.deepEqual(summary, { p50, p95 });
  return [p50, p95].map((value) => value.toFixed(3)).join(' | ');
}

function report(path) {
  const { captureSha256, ...result } = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(captureSha256, createHash('sha256').update(JSON.stringify(result)).digest('hex'));
  assert.equal(result.schema, 'fp-worker-delivery/1');
  assert(['cpu-js', 'gzip'].includes(result.workload));
  const cpu = result.workload === 'cpu-js';
  assert.match(result.commit, /^[0-9a-f]{40}$/);
  assert.match(result.inputsSha256, /^[0-9a-f]{64}$/);
  assert.equal(typeof result.modifiedInputs, 'boolean');
  assert.equal(new Date(result.date).toISOString(), result.date);
  assert.equal(result.rounds, 60);
  assert.equal(result.warmups, 12);
  assert.deepEqual(
    result.batches.map((b) => b.count),
    cpu ? [8] : [8, 1024],
  );
  const rows = [];
  for (const batch of result.batches) {
    const json = JSON.stringify(fixture(batch.count));
    assert.equal(batch.jsonBytes, Buffer.byteLength(json));
    assert.equal(batch.payloadSha256, createHash('sha256').update(json).digest('hex'));
    if (cpu) {
      assert.equal(batch.cpuPasses, cpuPasses);
      assert.equal(batch.cpuSha256, record({ name: eventName, payload: fixture(batch.count) }, 'cpu-js'));
    } else {
      assert.equal(result.zlib, process.versions.zlib, 'Use the recorded Node/zlib version to verify gzip output.');
      assert.equal(batch.compressedSha256, record({ name: eventName, payload: fixture(batch.count) }));
    }
    const stats = batch.workerStats;
    assert.equal(batch.workerVerified, result.rounds + result.warmups);
    assert.equal(stats.sent, batch.workerVerified);
    assert.equal(stats.done, batch.workerVerified);
    assert.deepEqual([stats.failed, stats.refused, stats.pending, stats.closed], [0, 0, 0, false]);
    assert.deepEqual(Object.keys(batch.modes), [
      'inline-empty',
      'deferred-empty',
      'inline',
      'deferred',
      ...(cpu ? [] : ['deferred-async-gzip']),
      'worker',
    ]);
    for (const [name, row] of Object.entries(batch.modes)) {
      const samples = row.samplesMs;
      assert.equal(samples.length, result.rounds);
      for (const sample of samples) {
        assert(Array.isArray(sample) && sample.length === 2);
        const [returned, drained] = sample;
        assert(Number.isFinite(returned) && Number.isFinite(drained) && returned >= 0 && drained >= returned);
      }
      const run = pair(samples, 0, row.runMs);
      const drain = pair(samples, 1, row.throughDrainMs);
      rows.push(`| ${batch.jsonBytes} | ${name} | ${run} | ${drain} |`);
    }
  }

  const source = result.modifiedInputs ? 'modified checkout' : 'clean benchmark inputs';
  const label = cpu ? `synthetic JavaScript CPU, ${cpuPasses} passes per event` : 'JSON and gzip';
  console.log(`### Recorder delivery · ${label} · ${result.date}

${result.node} · ${result.platform.join(' ')} · ${result.processor} · Foottrace ${result.peer}
Commit \`${result.commit}\` (${source}) · Input SHA-256 \`${result.inputsSha256}\`

Capture SHA-256 \`${captureSha256}\`

Times are milliseconds for one synthetic batch, 60 measured samples per row after 12 warmups. Through drain includes the run. The two empty controls only count the event.

| JSON bytes | Mode | Return p50 | Return p95 | Through drain p50 | Through drain p95 |
| ---: | --- | ---: | ---: | ---: | ---: |
${rows.join('\n')}

The worker verified every batch before acknowledging it. These timings cover a warm, sequential local run. They exclude startup, storage and the cost of building the synthetic batch.
`);
}

assert(process.argv.length > 2, 'Pass one or more fp-worker-delivery/1 JSON files.');
for (const path of process.argv.slice(2)) report(path);
