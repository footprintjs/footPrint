/**
 * Require an observed parent commit before an eager linear mount continues.
 * @module footprintjs/mount-settlement
 */
import type { SubflowMountOptions } from './lib/engine/types.js';
import { offerTerminalMount } from './lib/memory/checkedTerminalMount.js';
import { mountSettlementClaim, terminalMountClaim, unavailableMountSettlement } from './lib/memory/nativeMountPort.js';
import { offerNativeMountSettlement, requirePreparedMountInput } from './lib/memory/nativeMountSettlement.js';

/**
 * Declare one eager linear mount whose immediate successor requires its observed parent commit.
 * Pass the issued options to addSubFlowChartNext before building the enclosing chart.
 */
export function settledMount<Options extends SubflowMountOptions & Required<Pick<SubflowMountOptions, 'outputMapper'>>>(
  options: Options,
): Readonly<Options> {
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
  offerNativeMountSettlement(declared);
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
