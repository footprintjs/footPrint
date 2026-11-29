import { existsSync, fsync, mkdtempSync, read, rmSync, write } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { fileSink, indexedFileSink, openPublishedRecordFile } from '../../../src/sinks.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, fsync: vi.fn(actual.fsync), read: vi.fn(actual.read), write: vi.fn(actual.write) };
});

const audience = 'local-review';
const root = { logRunId: 'run', drillPath: [] };
const sibling = { logRunId: 'run', drillPath: ['mount#1'] };
const diskFailure = Object.assign(new Error('synthetic disk failure'), { code: 'EIO' });
const actualWrite = vi.mocked(write).getMockImplementation();
const actualRead = vi.mocked(read).getMockImplementation();
if (!actualWrite || !actualRead) throw new Error('Expected positioned I/O test doubles');
type PositionalWrite = (
  fd: number,
  buffer: Uint8Array,
  offset: number,
  length: number,
  position: number,
  callback: (error: NodeJS.ErrnoException | null, bytesWritten: number, buffer: Uint8Array) => void,
) => void;
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'fp-publication-failure-'));
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(directory, { recursive: true, force: true });
});

it('withholds a scope with a torn positioned write and serves the intact sibling', async () => {
  const payload = join(directory, 'payload.jsonl');
  const index = join(directory, 'index.json');
  const sink = indexedFileSink(payload, { audience });
  try {
    await sink.opened({ address: root, at: 0, initialState: { valid: true } });
    vi.mocked(write)
      .mockImplementationOnce(((fd, buffer, offset, _length, position, callback) => {
        actualWrite(fd, buffer, offset, 1, position, callback);
      }) satisfies PositionalWrite as typeof write)
      .mockImplementationOnce(((_fd, buffer, _offset, _length, _position, callback) => {
        queueMicrotask(() => callback(diskFailure, 0, buffer));
      }) satisfies PositionalWrite as typeof write);
    await expect(sink.note({ address: root, at: 1, kind: 'detail', data: { valid: true } })).rejects.toBe(diskFailure);
    await sink.opened({ address: sibling, at: 2, initialState: { intact: 2 } });
    await sink.closed({ address: sibling, at: 3, commits: 0, outcome: 'ok' });

    const binding = await sink.seal(index);
    const result = await openPublishedRecordFile(payload, index, binding, { audience, allowedScopes: [root, sibling] });
    if (result.status !== 'ready') throw new Error('Expected a readable publication');
    try {
      await expect(result.reader.readScope(root)).resolves.toEqual({
        status: 'unknown',
        reason: 'unavailable',
        omissions: [{ reason: 'unavailable' }],
      });
      await expect(result.reader.readScope(sibling)).resolves.toMatchObject({
        status: 'loaded',
        coverage: 'whole',
        entries: [
          { address: sibling, initialState: { intact: 2 } },
          { address: sibling, outcome: 'ok' },
        ],
      });
    } finally {
      await result.reader.close();
    }
  } finally {
    await sink.close();
  }
});

it('leaves the file sink usable after a failed durability flush', async () => {
  const sink = fileSink(join(directory, 'record.jsonl'));
  try {
    await sink.opened({ address: root, at: 0, initialState: {} });
    vi.mocked(fsync).mockImplementationOnce((_fd, callback) => queueMicrotask(() => callback(diskFailure)));
    if (!sink.flush) throw new Error('Expected a durability flush');
    await expect(sink.flush()).rejects.toBe(diskFailure);
    await sink.closed({ address: root, at: 1, commits: 0, outcome: 'ok' });
    await expect(sink.flush()).resolves.toBeUndefined();
  } finally {
    await sink.close();
  }
});

it('rejects an unrepresentable close and refuses to publish a complete-looking directory', async () => {
  const sidecar = join(directory, 'index.json');
  const sink = indexedFileSink(join(directory, 'record.jsonl'), { audience });
  try {
    await sink.opened({ address: root, at: 0, initialState: {} });
    expect(() => sink.closed({ address: root, at: 1, commits: -1, outcome: 'ok' })).toThrow(
      'invalid native record position',
    );
    await expect(sink.seal(sidecar)).rejects.toThrow('incomplete directory');
    expect(existsSync(sidecar)).toBe(false);
  } finally {
    await sink.close();
  }
});

it('rejects invalid publication options before creating the file', () => {
  const payload = join(directory, 'record.jsonl');
  const undesiredRead = vi.fn(() => audience);
  const accessor = Object.defineProperty({}, 'audience', { get: undesiredRead });
  const invalidOptions: unknown[] = [
    Object.create({ audience }),
    accessor,
    { audience: '' },
    { audience, maxEntryBytes: 0 },
  ];
  for (const options of invalidOptions) {
    expect(() => indexedFileSink(payload, options as Parameters<typeof indexedFileSink>[1])).toThrow();
    expect(existsSync(payload)).toBe(false);
  }
  expect(undesiredRead).not.toHaveBeenCalled();
});

it('keeps one sidecar destination throughout publication and rejects invalid reader limits', async () => {
  const payload = join(directory, 'record.jsonl');
  const index = join(directory, 'index.json');
  const other = join(directory, 'other.json');
  const sink = indexedFileSink(payload, { audience });
  try {
    await sink.opened({ address: root, at: 0, initialState: {} });
    await sink.closed({ address: root, at: 1, commits: 0, outcome: 'ok' });
    await expect(sink.seal('')).rejects.toThrow('invalid sidecar path');
    const selected = sink.seal(index);
    expect(sink.seal(index)).toBe(selected);
    await expect(sink.seal(other)).rejects.toThrow('a sidecar was already selected');
    const binding = await selected;
    expect(existsSync(other)).toBe(false);
    await expect(
      openPublishedRecordFile(payload, index, binding, {
        audience,
        allowedScopes: [{ ...root, drillPath: Object.setPrototypeOf(['unexpected'], null) }],
      }),
    ).rejects.toThrow('invalid authorized scope');
    await expect(
      openPublishedRecordFile(payload, index, binding, {
        audience,
        allowedScopes: [root],
        maxScopeBytes: 16 * 1024 * 1024 + 1,
      }),
    ).rejects.toThrow('selected scope exceeds the view limit');
  } finally {
    await sink.close();
  }
});

it('counts a multibyte entry against the UTF-8 limit and keeps the later close', async () => {
  const payload = join(directory, 'record.jsonl');
  const sidecar = join(directory, 'index.json');
  const sink = indexedFileSink(payload, { audience, maxEntryBytes: 256 });
  const row = { address: root, at: 1, kind: 'note', data: { wide: '漢'.repeat(85) } };
  const wire = JSON.stringify({ ...row, note: row.kind }) + '\n';
  expect(wire.length).toBeLessThan(256);
  expect(Buffer.byteLength(wire)).toBeGreaterThan(256);
  try {
    await sink.opened({ address: root, at: 0, initialState: {} });
    expect(() => sink.note(row)).toThrow(/maxEntryBytes/);
    await sink.closed({ address: root, at: 2, commits: 0, outcome: 'ok' });
    const binding = await sink.seal(sidecar);
    const result = await openPublishedRecordFile(payload, sidecar, binding, { audience, allowedScopes: [root] });
    if (result.status !== 'ready') throw new Error('Expected a readable directory');
    try {
      await expect(result.reader.readScope(root)).resolves.toEqual({
        status: 'unknown',
        reason: 'too-large',
        omissions: [{ reason: 'too-large' }],
      });
    } finally {
      await result.reader.close();
    }
  } finally {
    await sink.close();
  }
});

it('withholds a sidecar after its deadline even when the pending verification read returns', async () => {
  const payload = join(directory, 'record.jsonl');
  const sidecar = join(directory, 'index.json');
  const sink = indexedFileSink(payload, { audience, flushTimeoutMs: 25 });
  try {
    await sink.opened({ address: root, at: 0, initialState: {} });
    await sink.closed({ address: root, at: 1, commits: 0, outcome: 'ok' });

    const submission = Promise.withResolvers();
    let release: (() => void) | undefined;
    vi.mocked(read).mockImplementationOnce((...args) => {
      release = () => actualRead(...args);
      submission.resolve();
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rejected = expect(sink.seal(sidecar)).rejects.toThrow('indexedFileSink: seal timed out');
    await submission.promise;
    try {
      await vi.advanceTimersByTimeAsync(25);
      await rejected;
      expect(existsSync(sidecar)).toBe(false);
    } finally {
      release?.();
    }
    await sink.close();
    expect(existsSync(sidecar)).toBe(false);
  } finally {
    await sink.close();
  }
});
