import { RecordFrame } from 'foottrace/write';
import { expect, it, vi } from 'vitest';

import { type TypedScope, flowChart, FlowChartExecutor } from '../../../src/index.js';
import type { SubflowMountOptions } from '../../../src/lib/engine/types.js';
import type { MountStamp } from '../../../src/lib/memory/nativeMountPort.js';
import type { NativeMappingBinding } from '../../../src/lib/memory/RunFrame.js';
import { settledMount } from '../../../src/mount-settlement.js';

const refusal = new TypeError('Native mount settlement declaration unavailable');
const outputMapper = (output: { doubled: number }) => output;

async function runMount(options: SubflowMountOptions) {
  const child = flowChart<{ doubled: number }, TypedScope<{ amount: number }>>(
    'Double amount',
    (scope) => ({ doubled: scope.$getArgs<{ amount: number }>().amount * 2 }),
    'double',
  ).build();
  const chart = flowChart<{ amount: number; doubled?: number; confirmed?: number }>(
    'Set amount',
    (scope) => {
      scope.amount = 3;
    },
    'amount',
  )
    .addSubFlowChartNext('calculate', child, 'Calculate', options)
    .addFunction(
      'Confirm',
      (scope) => {
        scope.confirmed = scope.doubled;
      },
      'confirm',
    )
    .build();

  const writer = RecordFrame.prototype;
  const hasObservation = Object.hasOwn(writer, 'observeCommit');
  if (!hasObservation) {
    // Use the same synthetic landing observer around the real commit on both supported reader versions.
    Object.defineProperty(writer, 'observeCommit', {
      configurable: true,
      value(this: RecordFrame) {
        let generation: symbol | undefined;
        return {
          commit: (stamp: MountStamp) => {
            this.commit(stamp);
            generation = Symbol('test landing');
          },
          take: () => generation && { kind: 'landed', generation },
          dispose: () => {},
        };
      },
    });
  }
  try {
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    return executor.getSnapshot().sharedState;
  } finally {
    if (!hasObservation) Reflect.deleteProperty(writer, 'observeCommit');
  }
}

function mapAmount(scope: { amount: number }, _binding?: NativeMappingBinding) {
  return { amount: scope.amount };
}

it('maps input once through a native settled mount and continues with the child output', async () => {
  const inputMapper = vi.fn(mapAmount);
  const declaration = settledMount({ inputMapper, outputMapper });

  expect(await runMount(declaration)).toEqual({ amount: 3, doubled: 6, confirmed: 6 });
  expect(inputMapper).toHaveBeenCalledTimes(1);
});

it('refuses a direct call outside the native mount before the author mapper runs', () => {
  const inputMapper = vi.fn(mapAmount);
  const declaration = settledMount({ inputMapper, outputMapper });

  expect(() => declaration.inputMapper({ amount: 3 })).toThrow(refusal);
  expect(inputMapper).not.toHaveBeenCalled();
});

it('refuses a genuine binding from an ordinary mount without a prepared declaration', async () => {
  const inputMapper = vi.fn(mapAmount);
  const declaration = settledMount({ inputMapper, outputMapper });

  const state = await runMount({
    inputMapper(scope, binding) {
      expect(binding).toBeDefined();
      expect(() => declaration.inputMapper(scope, binding)).toThrow(refusal);
      return mapAmount(scope);
    },
    outputMapper,
  });
  expect(state).toEqual({ amount: 3, doubled: 6, confirmed: 6 });
  expect(inputMapper).not.toHaveBeenCalled();
});

it('consumes the prepared binding before the author mapper can reuse it', async () => {
  const inputMapper = vi.fn(mapAmount);
  const declaration = settledMount({ inputMapper, outputMapper });
  inputMapper.mockImplementationOnce((scope, binding) => {
    expect(binding).toBeDefined();
    expect(() => declaration.inputMapper(scope, binding)).toThrow(refusal);
    return mapAmount(scope);
  });

  expect(await runMount(declaration)).toEqual({ amount: 3, doubled: 6, confirmed: 6 });
  expect(inputMapper).toHaveBeenCalledTimes(1);
});
