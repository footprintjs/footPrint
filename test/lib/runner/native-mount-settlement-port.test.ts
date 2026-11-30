import { RecordFrame, SharedMemory } from 'foottrace/write';
import { afterEach, expect, it, vi } from 'vitest';

import { flowChart, FlowChartExecutor } from '../../../src/index.js';
import { type MountStamp, nativeMountPort } from '../../../src/lib/memory/nativeMountPort.js';
import {
  admitNativeMountParent,
  registerNativeMountSettlement,
} from '../../../src/lib/memory/nativeMountSettlement.js';
import { bindStageRunFrame, RunBanks, RunFrame } from '../../../src/lib/memory/RunFrame.js';
import { StageContext } from '../../../src/lib/memory/StageContext.js';

const observeKey = 'observeCommit';
const installedWriter = Object.getOwnPropertyDescriptor(RecordFrame.prototype, observeKey);
const origin = { kind: 'leg', runId: 'test-leg', startedAtMs: 0 } as const;

afterEach(() => {
  vi.restoreAllMocks();
  if (installedWriter) Object.defineProperty(RecordFrame.prototype, observeKey, installedWriter);
  else Reflect.deleteProperty(RecordFrame.prototype, observeKey);
});

/** Only the writer capability's response is synthetic. The stage still uses its real frame and commit. */
function installWriter(options: { rejectBefore?: Error; rejectAfter?: Error } = {}) {
  const counts = { opens: 0, commits: 0, takes: 0, disposals: 0 };
  Object.defineProperty(RecordFrame.prototype, observeKey, {
    configurable: true,
    value(this: RecordFrame) {
      counts.opens++;
      let generation: symbol | undefined;
      return {
        commit: (stamp: MountStamp) => {
          counts.commits++;
          if (options.rejectBefore) throw options.rejectBefore;
          this.commit(stamp);
          generation = Symbol('observed test commit');
          if (options.rejectAfter) throw options.rejectAfter;
        },
        take() {
          counts.takes++;
          return generation ? { kind: 'landed', generation } : { kind: 'unlanded' };
        },
        dispose() {
          counts.disposals++;
        },
      };
    },
  });
  return counts;
}

function mount(signal?: AbortSignal) {
  const leg = RunFrame.open(origin);
  const frame = leg.stage({ runtimeStageId: 'mount#1' });
  const context = new StageContext('parent', 'Mount', 'mount', new SharedMemory());
  context.runtimeStageId = 'mount#1';
  bindStageRunFrame(context, frame);
  const outputMapper = () => ({});
  registerNativeMountSettlement(outputMapper);
  const node = { id: 'mount', name: 'Mount', subflowMountOptions: { outputMapper } };
  const port = nativeMountPort;
  if (!port.admit || !port.writer) throw Error('Expected the registered native mount port');
  return {
    leg,
    frame,
    context,
    node,
    port: { open: port.open, writer: port.writer, admit: port.admit },
    open(at: RunFrame = frame) {
      const proof = port.open(node, context, at, signal, false)?.settlement;
      if (!proof) throw Error('Expected a registered settlement');
      return proof;
    },
  };
}

it('keeps the dormant port private and refuses an unavailable or mismatched mount', () => {
  expect(nativeMountPort.admit).toBeUndefined();
  expect(admitNativeMountParent(new StageContext('', 'Outside', 'outside', new SharedMemory()))).toBe(false);
  const m = mount();
  Reflect.deleteProperty(RecordFrame.prototype, observeKey);
  expect(() => m.open()).toThrow('Native mount writer unavailable');
  const counts = installWriter();
  const ordinary = { id: 'ordinary', name: 'Ordinary', subflowMountOptions: { outputMapper: () => ({}) } };
  expect(m.port.open(ordinary, m.context, m.frame, undefined, false)).toBeUndefined();
  expect(m.port.admit(ordinary, m.context, undefined)).toBeUndefined();
  expect(() => m.port.open(m.node, m.context, undefined, undefined, false)).toThrow('Native mount writer unavailable');
  expect(() => m.open(m.leg)).toThrow('Native mount writer unavailable');
  expect(() => m.open(m.leg.stage({ runtimeStageId: 'other#2' }))).toThrow('Native mount writer unavailable');
  m.leg.retire();
  expect(() => m.open()).toThrow('Native mount writer unavailable');
  expect(counts.opens).toBe(0);
});

it('consumes the exact write override before the boundary observer can re-enter', () => {
  const counts = installWriter();
  const m = mount();
  const sibling = mount();
  const unusedWriter = new RecordFrame(new SharedMemory());
  const proof = m.open();
  const commit = m.context.commit.bind(m.context);
  vi.spyOn(m.context, 'commit').mockImplementationOnce(() => {
    expect(m.port.writer(sibling.context, unusedWriter)).toBeUndefined();
    expect(() => proof.commit()).toThrow('Native mount is already committing');
    commit();
  });
  const onBoundary = vi.fn((event: string) => {
    if (event === 'committing') {
      expect(m.port.writer(m.context, unusedWriter)).toBeUndefined();
      expect(m.port.writer(sibling.context, unusedWriter)).toBeUndefined();
    }
  });
  const close = m.context.observeStagedWrites(() => {}, onBoundary);
  try {
    m.context.setGlobal('pair', { slots: ['valid'], passes: 2 });
    proof.commit();
  } finally {
    close();
  }
  expect(onBoundary.mock.calls).toEqual([['committing'], ['landed']]);
  expect(counts).toEqual({ opens: 1, commits: 1, takes: 1, disposals: 1 });
  proof.settle(false);
  expect(admitNativeMountParent(m.context)).toBe(true);
  expect(admitNativeMountParent(m.context)).toBe(false);
  expect(() => proof.commit()).toThrow('Native mount writer unavailable for this commit');
});

it('clears an override when the stage stops before selection and permits a fresh pre-install retry', () => {
  const failure = Error('before writer selection');
  installWriter();
  const m = mount();
  const rejected = m.open();
  vi.spyOn(m.context, 'commit').mockImplementationOnce(() => {
    throw failure;
  });
  expect(() => rejected.commit()).toThrow(failure);
  expect(m.port.writer(m.context, new RecordFrame(new SharedMemory()))).toBeUndefined();
  const counts = installWriter({ rejectBefore: failure });
  expect(() => rejected.commit()).toThrow(failure);
  rejected.settle(false);
  expect(admitNativeMountParent(m.context)).toBe(false);
  expect(counts).toEqual({ opens: 1, commits: 1, takes: 1, disposals: 1 });
  installWriter();
  const retry = m.open();
  m.context.setGlobal('value', 2);
  retry.commit();
  retry.settle(false);
  expect(admitNativeMountParent(m.context)).toBe(true);
});

it('keeps the claim after runtime, leg, occurrence and address mismatches', () => {
  installWriter();
  const m = mount();
  const proof = m.open();
  m.context.setGlobal('value', 2);
  proof.commit();
  proof.settle(false);
  const otherRuntime = m.leg.mounted().stage({ runtimeStageId: 'mount#1' });
  const otherLeg = RunFrame.open(origin, new RunBanks(), m.leg.runtime).stage({ runtimeStageId: 'mount#1' });
  for (const frame of [otherRuntime, otherLeg]) {
    bindStageRunFrame(m.context, frame);
    expect(admitNativeMountParent(m.context)).toBe(false);
  }
  bindStageRunFrame(m.context, m.frame);
  m.context.runtimeStageId = 'other#2';
  expect(admitNativeMountParent(m.context)).toBe(false);
  m.context.runtimeStageId = 'mount#1';
  const otherAddress = new StageContext('wrong-address', 'Wrong address', 'wrong', m.context.getSharedMemory());
  const restoreAddress = new StageContext('parent', 'Parent address', 'parent', m.context.getSharedMemory());
  m.context.useAddressOf(otherAddress);
  expect(admitNativeMountParent(m.context)).toBe(false);
  m.context.useAddressOf(restoreAddress);
  expect(admitNativeMountParent(m.context)).toBe(true);
  expect(admitNativeMountParent(m.context)).toBe(false);
});

it('prevents another write and admission once a landed mount stops', () => {
  const fault = Error('after actual commit');
  const counts = installWriter({ rejectAfter: fault });
  const m = mount();
  const proof = m.open();
  m.context.setGlobal('value', 2);
  expect(() => proof.commit()).toThrow(fault);
  proof.settle(true);
  expect(admitNativeMountParent(m.context)).toBe(false);
  expect(() => proof.commit()).toThrow('Native mount writer unavailable for this commit');
  expect(() => m.open()).toThrow('Native mount already landed');
  expect(counts).toEqual({ opens: 1, commits: 1, takes: 1, disposals: 1 });
});

it('honors cancellation of the issuing leg and preserves the cancellation error', () => {
  installWriter();
  const controller = new AbortController();
  const m = mount(controller.signal);
  const proof = m.open();
  proof.commit();
  proof.settle(false);
  const reason = Error('cancelled before admission');
  controller.abort(reason);
  expect(admitNativeMountParent(m.context)).toBe(false);
  try {
    m.port.admit(m.node, m.context, controller.signal);
    throw Error('Expected cancellation');
  } catch (error) {
    expect(error).toBe(reason);
  }
  const stringReason = new AbortController();
  stringReason.abort('cancelled as text');
  expect(() => m.port.admit(m.node, m.context, stringReason.signal)).toThrow('cancelled as text');
  expect(() => m.port.admit(m.node, m.context, undefined)).toThrow('Native mount has no admitted parent settlement');
});

it.each([false, true])('runs a native mount with an inert writer and child-local break %s', async (childBreak) => {
  const counts = installWriter();
  const entries: string[] = [];
  const child = flowChart(
    'Child',
    (scope) => {
      entries.push('child');
      if (childBreak) scope.$break('local stop');
      return { answer: 2 };
    },
    'child',
  ).build();
  const outputMapper = (result: { answer: number }) => {
    entries.push('mapper');
    return result;
  };
  registerNativeMountSettlement(outputMapper);
  const chart = flowChart('Root', () => {}, 'root')
    .addSubFlowChartNext('mount', child, 'Mount', { outputMapper })
    .addFunction(
      'Parent',
      () => {
        entries.push('parent');
      },
      'parent',
    )
    .build();
  const executor = new FlowChartExecutor(chart);
  if (childBreak) {
    await expect(executor.run()).rejects.toThrow('Native mount has no admitted parent settlement');
    expect(entries).toEqual(['child']);
    expect(counts.opens).toBe(0);
  } else {
    await executor.run();
    expect(entries).toEqual(['child', 'mapper', 'parent']);
    expect(executor.getSnapshot().sharedState).toEqual({ answer: 2 });
    expect(counts).toEqual({ opens: 1, commits: 1, takes: 1, disposals: 1 });
  }
});
