import { describe, expect, it, vi } from 'vitest';

import {
  type ChildContinuationInitial,
  type NativeInlineChildSelection,
  createChildContinuation,
  createChildContinuationWithTerminalDisposition,
  createNativeInlineRecipientOwner,
  declareTerminalDisposition,
} from '../../../src/child-continuation.js';
import { createRunLifecycle, flowChart, FlowChartExecutor } from '../../../src/index.js';

const selection = { occurrence: 'test/middle/leaf', implementation: 'schema-free' };
const unavailable = 'Native inline recipients unavailable';

function fixture() {
  const owner = createNativeInlineRecipientOwner();
  const producer = declareTerminalDisposition(['approved']);
  const begin = vi.fn(() => ({ question: 'Continue?' }));
  const resume = vi.fn((scope: unknown) => {
    producer.offer(scope, 'approved');
    return 'approved';
  });
  const chart = flowChart('open', () => undefined, 'open')
    .addPausableFunction('finish', { execute: begin, resume }, 'finish')
    .build();
  const registration = producer.register(chart, chart.root.next!);
  const scopeOptions = { scopeFactory: chart.scopeFactory };

  async function prepare(kind: 'initial' | 'resumed') {
    const executor = new FlowChartExecutor(chart);
    if (kind === 'initial') {
      const initial: ChildContinuationInitial = { kind: 'new' };
      const identity: NativeInlineChildSelection = { ...selection, kind: 'start' };
      return {
        executor,
        initial,
        identity,
        entry: { kind: 'start', options: { input: { intended: true } } } as const,
      };
    }

    const ordinary = createChildContinuation(selection, () => new FlowChartExecutor(chart), { kind: 'new' });
    const result = await ordinary.advance({ kind: 'start' });
    if (result.kind !== 'waiting') throw new Error('Expected saved wait');
    const { saved, gate } = JSON.parse(JSON.stringify(result)) as typeof result;
    const initial: ChildContinuationInitial = { kind: 'restore', saved };
    const identity: NativeInlineChildSelection = { ...selection, kind: 'answer', gate };
    begin.mockClear();
    return {
      executor,
      initial,
      identity,
      entry: { kind: 'answer', gate, answer: true, options: {} } as const,
    };
  }
  return { owner, chart, registration, scopeOptions, begin, resume, prepare };
}

describe.each(['initial', 'resumed'] as const)('schema-free %s entry', (kind) => {
  it.each(['own', 'inherited'] as const)(
    'refuses an %s input-schema accessor without reading it',
    async (placement) => {
      const f = fixture();
      const prepared = await f.prepare(kind);
      const proof = f.owner.childSetup(prepared.executor, prepared.identity, {}, f.scopeOptions);
      const holder = placement === 'own' ? f.chart : Object.create(Object.getPrototypeOf(f.chart));
      const readSchema = vi.fn(() => undefined);
      Object.defineProperty(holder, 'inputSchema', { get: readSchema, configurable: true });
      if (placement === 'inherited') Object.setPrototypeOf(f.chart, holder);

      const decide = vi.fn(() => true);
      const continuation = createChildContinuationWithTerminalDisposition(
        selection,
        () => prepared.executor,
        prepared.initial,
        f.registration,
        proof,
      );
      await expect(continuation.advanceWithAdmission(prepared.entry, decide)).rejects.toThrow(unavailable);
      expect(readSchema).not.toHaveBeenCalled();
      expect(decide).not.toHaveBeenCalled();
      expect(f.begin).not.toHaveBeenCalled();
      expect(f.resume).not.toHaveBeenCalled();
    },
  );

  it('rejects a schema installed by the final host decision without touching its getter or validator', async () => {
    const f = fixture();
    const prepared = await f.prepare(kind);
    const proof = f.owner.childSetup(prepared.executor, prepared.identity, {}, f.scopeOptions);
    const parse = vi.fn((data: unknown) => data);
    const readSchema = vi.fn(() => ({ parse }));
    const decide = vi.fn(() => {
      Object.defineProperty(f.chart, 'inputSchema', { get: readSchema });
      return true;
    });
    const continuation = createChildContinuationWithTerminalDisposition(
      selection,
      () => prepared.executor,
      prepared.initial,
      f.registration,
      proof,
    );
    await expect(continuation.advanceWithAdmission(prepared.entry, decide)).resolves.toEqual({
      kind: 'unavailable',
      reason: 'missing-child',
    });
    expect(decide).toHaveBeenCalledOnce();
    expect(readSchema).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    expect(f.begin).not.toHaveBeenCalled();
    expect(f.resume).not.toHaveBeenCalled();
  });

  it('catches a schema introduced during native option preparation before the origin or body', async () => {
    const f = fixture();
    const prepared = await f.prepare(kind);
    const proof = f.owner.childSetup(prepared.executor, prepared.identity, {}, f.scopeOptions);
    const parse = vi.fn((data: unknown) => data);
    const readSchema = vi.fn(() => ({ parse }));
    const readOption = vi.fn(() => {
      Object.defineProperty(f.chart, 'inputSchema', { get: readSchema, configurable: true });
      return kind === 'initial' ? { intended: true } : undefined;
    });
    Object.defineProperty(prepared.entry.options, kind === 'initial' ? 'input' : 'env', { get: readOption });
    const continuation = createChildContinuationWithTerminalDisposition(
      selection,
      () => prepared.executor,
      prepared.initial,
      f.registration,
      proof,
    );

    await expect(continuation.advanceWithAdmission(prepared.entry, () => true)).rejects.toThrow(unavailable);
    expect(readOption).toHaveBeenCalledOnce();
    expect(readSchema).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    expect(f.begin).not.toHaveBeenCalled();
    expect(f.resume).not.toHaveBeenCalled();
    expect(continuation.takeTerminalDisposition()).toBeUndefined();
  });

  it('refuses a configured owned root before publishing its origin or using its validator', async () => {
    const f = fixture();
    const executor = new FlowChartExecutor(f.chart);
    let entry;
    if (kind === 'resumed') {
      await executor.run();
      entry = { kind: 'resume', mode: 'fresh', checkpoint: executor.getCheckpoint()!, input: true } as const;
    } else {
      entry = { kind: 'run', options: { input: true } } as const;
    }
    f.begin.mockClear();
    const parse = vi.fn((data: unknown) => data);
    Object.defineProperty(f.chart, 'inputSchema', { value: { parse }, configurable: true });
    const origin = vi.fn();
    const lifecycle = createRunLifecycle(f.chart, { runnerId: 'schema-root' });
    await expect(
      lifecycle.withRun((run) => run.execute(entry, f.owner.rootSetup(run, { onOrigin: origin }, f.scopeOptions))),
    ).rejects.toThrow(unavailable);
    expect(parse).not.toHaveBeenCalled();
    expect(origin).not.toHaveBeenCalled();
    expect(f.begin).not.toHaveBeenCalled();
    expect(f.resume).not.toHaveBeenCalled();
  });
});

it('rejects the old configurable-schema option without reading a validator, and keeps ordinary validation', async () => {
  const f = fixture();
  const prepared = await f.prepare('initial');
  const parse = vi.fn(() => ({ transformed: 'yes' }));
  const readValidator = vi.fn(() => parse);
  const schema = Object.defineProperty({}, 'safeParse', { get: readValidator });
  f.chart.inputSchema = schema;
  // Earlier local candidates let consumers qualify a schema by its identity.
  const oldOptions = { scopeFactory: f.chart.scopeFactory, inputSchema: schema };
  expect(() => f.owner.childSetup(prepared.executor, prepared.identity, {}, oldOptions)).toThrow(unavailable);
  expect(readValidator).not.toHaveBeenCalled();

  const chart = flowChart('validate', (scope) => scope.$getArgs(), 'validate')
    .contract({ input: { parse } })
    .build();
  expect(await new FlowChartExecutor(chart).run({ input: { raw: true } })).toEqual({ transformed: 'yes' });
  expect(parse).toHaveBeenCalledOnce();
});
