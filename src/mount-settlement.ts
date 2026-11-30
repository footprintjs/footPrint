/**
 * Require an observed parent commit before an eager linear mount continues.
 * @module footprintjs/mount-settlement
 */
import { FlowChartBuilder } from './lib/builder/FlowChartBuilder.js';
import { startFlowChart } from './lib/builder/flowChartSeed.js';
import type { TypedStageFunction } from './lib/builder/typedFlowChart.js';
import type { FlowChartOptions, StageFunction } from './lib/builder/types.js';
import type { SubflowMountOptions } from './lib/engine/types.js';
import { offerTerminalMount } from './lib/memory/checkedTerminalMount.js';
import { mountSettlementClaim, terminalMountClaim, unavailableMountSettlement } from './lib/memory/nativeMountPort.js';
import {
  installMountSettlementPort,
  offerNativeMountSettlement,
  requirePreparedMountInput,
} from './lib/memory/nativeMountSettlement.js';
import { type StagePrelude, compilerFor, enrollStageCompiler } from './lib/memory/stageCompiler.js';
import type { PausableHandler } from './lib/pause/types.js';
import type { TypedScope } from './lib/reactive/types.js';

const buildCompilerChart = FlowChartBuilder.prototype.build;

/**
 * Declare one eager linear mount whose immediate successor requires its observed parent commit.
 * Pass the issued options to addSubFlowChartNext before building the enclosing chart.
 */
export function settledMount<Options extends SubflowMountOptions & Required<Pick<SubflowMountOptions, 'outputMapper'>>>(
  options: Options,
  source?: 'settled-scope',
): Readonly<Options> {
  if (source !== undefined && source !== 'settled-scope') unavailableMountSettlement();
  const fields = Object.getOwnPropertyDescriptors(options);
  for (const key of Reflect.ownKeys(fields)) {
    if (!Object.hasOwn(Reflect.get(fields, key), 'value')) unavailableMountSettlement();
  }
  if (typeof fields.outputMapper?.value !== 'function' || Reflect.has(options, mountSettlementClaim))
    unavailableMountSettlement();
  const original = fields.inputMapper?.value as SubflowMountOptions['inputMapper'];
  // An unsupported engine instance or mount form cannot supply its own matching native binding.
  fields.inputMapper = {
    enumerable: true,
    value: function (this: Options, ...args: Parameters<NonNullable<SubflowMountOptions['inputMapper']>>) {
      requirePreparedMountInput(declared, args[1]);
      return original?.apply(this, args);
    },
  };
  // Every own option was checked before copying its descriptor.
  const declared = Object.defineProperties({} as Options, fields);
  Object.defineProperty(declared, mountSettlementClaim, { value: true, enumerable: true });
  Object.freeze(declared);
  offerNativeMountSettlement(declared, source);
  return declared;
}

/** Register the explicit Final branch immediately after a settled pass in the local trial. */
export function checkedTerminalMount<Options extends SubflowMountOptions>(options: Options): Readonly<Options> {
  const fields = Object.getOwnPropertyDescriptors(options);
  for (const key of Reflect.ownKeys(fields)) {
    if (!Object.hasOwn(Reflect.get(fields, key), 'value')) unavailableMountSettlement();
  }
  if (Reflect.has(options, terminalMountClaim) || Reflect.has(options, mountSettlementClaim))
    unavailableMountSettlement();
  const declared = Object.defineProperties({} as Options, fields);
  Object.defineProperty(declared, terminalMountClaim, { value: true });
  Object.freeze(declared);
  offerTerminalMount(declared);
  return declared;
}

/** Create an enrolled native builder before reading the options or notifying its seed recorders. */
export function stageCompilerChart<State extends object>(
  mode: 'author' | StagePrelude,
  name: string,
  fn: TypedStageFunction<State> | PausableHandler<TypedScope<State>>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<any, TypedScope<State>>;
export function stageCompilerChart<Out = any, Scope = any>(
  mode: 'author' | StagePrelude,
  name: string,
  fn: StageFunction<Out, Scope> | PausableHandler<Scope>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<Out, Scope>;
export function stageCompilerChart<Out, Scope>(
  mode: 'author' | StagePrelude,
  name: string,
  fn: StageFunction<Out, Scope> | PausableHandler<Scope>,
  id: string,
  options?: FlowChartOptions,
): FlowChartBuilder<Out, Scope> {
  if (mode !== 'author' && typeof mode !== 'function') unavailableMountSettlement();
  const builder = new FlowChartBuilder<Out, Scope>();
  enrollStageCompiler(builder, mode === 'author' ? undefined : mode);
  installMountSettlementPort();
  startFlowChart(builder, name, fn, id, options);
  return builder;
}

/** Build an enrolled chart through the native compiler. */
export function buildStageBound<Out, Scope>(
  builder: FlowChartBuilder<Out, Scope>,
): ReturnType<FlowChartBuilder<Out, Scope>['build']> {
  if (!compilerFor(builder)) unavailableMountSettlement();
  return buildCompilerChart.call(builder);
}
