import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip, gzipSync } from 'node:zlib';

const gzipAsync = promisify(gzip);
const phases = ['cart', 'address', 'rates', 'check', 'payment', 'lookup', 'receipt', 'confirm'];
export const eventName = 'trace.batch';
export const cpuPasses = 1024;

export function fixture(count) {
  return Array.from({ length: count }, (_, seq) => ({
    run: 'sample-' + Math.floor(seq / phases.length),
    seq,
    stage: phases[seq % phases.length],
    attempt: 1 + (seq % 2),
    elapsedMs: (seq * 37) % 1001,
    status: seq % phases.length === 4 ? 'timeout' : 'done',
    prior: seq - 1,
  }));
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Hash the bytes from the event, never a local copy of the fixture.
export function record(event, workload = 'gzip') {
  assert.equal(event.name, eventName);
  const text = JSON.stringify(event.payload);
  if (workload === 'gzip') return digest(gzipSync(text));
  assert.equal(workload, 'cpu-js');
  // Deliberately expensive plain JavaScript, with bounded inputs and a checkable result.
  let state = 2166136261;
  for (let pass = 0; pass < cpuPasses; pass++) {
    for (let i = 0; i < text.length; i++) state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  }
  return digest(text + '/' + (state >>> 0));
}

export async function recordAsync(event) {
  assert.equal(event.name, eventName);
  return digest(await gzipAsync(JSON.stringify(event.payload)));
}
