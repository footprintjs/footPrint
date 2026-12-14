import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { availableParallelism, cpus, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setImmediate as tick } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MessageChannel, Worker } from 'node:worker_threads';

import { flowChart, FlowChartExecutor } from '../../src/index.ts';
import { workerRecorder } from '../../src/worker-recorders.ts';
import { cpuPasses, eventName, fixture, record, recordAsync } from './batch.mjs';

assert(
  process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--cpu'),
  'Expected no arguments or --cpu',
);
const workload = process.argv[2] === '--cpu' ? 'cpu-js' : 'gzip';
const modes = ['inline-empty', 'deferred-empty', 'inline', 'deferred'];
if (workload === 'gzip') modes.push('deferred-async-gzip');
modes.push('worker');
const warmups = 12;
const rounds = 60;
const timeoutMs = 5_000;

function provenance() {
  const cwd = fileURLToPath(new URL('../../', import.meta.url));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  const paths = ['src', 'package.json', 'package-lock.json', 'bench/worker-recorders/*.mjs'];
  const hash = createHash('sha256');
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths);
  for (const path of files.split('\0').filter(Boolean).sort()) {
    hash
      .update(path)
      .update('\0')
      .update(
        createHash('sha256')
          .update(readFileSync(cwd + path))
          .digest(),
      );
  }
  return {
    commit: git('rev-parse', 'HEAD').trim(),
    modifiedInputs: git('status', '--porcelain', '--', ...paths).length > 0,
    inputsSha256: hash.digest('hex'),
    engine: JSON.parse(readFileSync(cwd + 'package.json')).version,
    peer: JSON.parse(readFileSync(cwd + 'node_modules/foottrace/package.json')).version,
    node: process.version,
    platform: [process.platform, release(), process.arch],
    processor: cpus()[0]?.model,
    availableParallelism: availableParallelism(),
    zlib: process.versions.zlib,
    date: new Date().toISOString(),
  };
}

function summarize(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const p50 = values.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { p50, p95: sorted[Math.ceil(values.length * 0.95) - 1] };
}

function attach(chart, mode, recorder, expected) {
  const executor = new FlowChartExecutor(chart);
  const samplesMs = [];
  let verified = 0;
  function verify(digest) {
    assert.equal(digest, expected);
    verified += 1;
  }
  if (mode === 'worker') {
    executor.attachCombinedRecorder(recorder);
  } else {
    executor.attachCombinedRecorder({
      id: 'bench',
      delivery: mode.startsWith('inline') ? 'inline' : 'deferred',
      onEmit(event) {
        if (mode.endsWith('-empty')) {
          verified += 1;
          return;
        }
        if (mode === 'deferred-async-gzip') return recordAsync(event).then(verify);
        verify(record(event, workload));
      },
    });
  }
  return {
    mode,
    async sample(round) {
      await tick();
      const start = performance.now();
      await executor.run();
      const returned = performance.now() - start;
      const drain = await executor.drainObservers({ timeoutMs });
      const drained = performance.now() - start;
      assert.equal(drain.pending, 0);
      assert.equal(drain.failed, 0);
      if (!mode.startsWith('inline')) {
        const stats = executor.getSnapshot().observerStats;
        assert.equal(stats.drops, 0);
        assert.equal(stats.inflight, 0);
        assert.equal(stats.terminalStranded, 0);
      }
      if (mode === 'worker') {
        const stats = recorder.stats();
        assert.equal(stats.sent, round + 1);
        assert.equal(stats.done, round + 1);
        assert.deepEqual([stats.failed, stats.refused, stats.pending, stats.closed], [0, 0, 0, false]);
      } else {
        assert.equal(verified, round + 1);
      }
      if (round >= warmups) samplesMs.push([returned, drained]);
    },
    results() {
      assert.equal(samplesMs.length, rounds);
      return {
        runMs: summarize(samplesMs.map(([value]) => value)),
        throughDrainMs: summarize(samplesMs.map(([, value]) => value)),
        samplesMs,
      };
    },
  };
}

async function measure(count) {
  const rows = fixture(count);
  const expected = record({ name: eventName, payload: rows }, workload);
  const chart = flowChart('Emit', (scope) => scope.$emit(eventName, rows), 'emit').build();
  const { port1, port2 } = new MessageChannel();
  const worker = new Worker(new URL('./consumer.mjs', import.meta.url), {
    execArgv: [],
    workerData: { expected, control: port2, workload },
    transferList: [port2],
  });
  const stopped = new AbortController();
  worker.once('error', (error) => stopped.abort(error));
  worker.once('exit', (code) => stopped.abort(new Error('Recorder worker exited with code ' + code)));
  function receive(limit) {
    const signal = AbortSignal.any([stopped.signal, AbortSignal.timeout(limit)]);
    return once(port1, 'message', { signal });
  }
  let recorder;
  try {
    const [ready] = await receive(15_000);
    assert.equal(ready, 'ready');
    recorder = workerRecorder({ id: 'bench', worker, hooks: ['onEmit'], maxPending: 64, timeoutMs });
    const runs = modes.map((mode) => attach(chart, mode, recorder, expected));
    for (let round = 0; round < warmups + rounds; round++) {
      for (let offset = 0; offset < modes.length; offset++) {
        await runs[(round + offset) % modes.length].sample(round);
      }
    }
    port1.postMessage('verified');
    const [workerVerified] = await receive(timeoutMs);
    assert.equal(workerVerified, rounds + warmups);
    return {
      count,
      jsonBytes: Buffer.byteLength(JSON.stringify(rows)),
      payloadSha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
      ...(workload === 'gzip' ? { compressedSha256: expected } : { cpuPasses, cpuSha256: expected }),
      workerVerified,
      workerStats: recorder.stats(),
      modes: Object.fromEntries(runs.map((run) => [run.mode, run.results()])),
    };
  } finally {
    recorder?.close();
    port1.close();
    await worker.terminate();
  }
}

const output = { schema: 'fp-worker-delivery/1', workload, ...provenance(), warmups, rounds, batches: [] };
for (const count of workload === 'gzip' ? [8, 1024] : [8]) output.batches.push(await measure(count));
output.captureSha256 = createHash('sha256').update(JSON.stringify(output)).digest('hex');
console.log(JSON.stringify(output, null, 2));
