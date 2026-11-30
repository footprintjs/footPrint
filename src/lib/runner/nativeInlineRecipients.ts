import { CombinedNarrativeRecorder } from '../engine/narrative/CombinedNarrativeRecorder.js';
import { nativeChildExecutors, nativeFrames } from '../engine/terminalDispositionPort.js';
import type { CombinedRecorder } from '../recorder/CombinedRecorder.js';
import { HOOK_NAMES } from '../recorder/hooks.js';
import {
  inlineRecipientLeg,
  installInlineScopeRecorders,
  unavailableInlineRecipients,
} from '../recorder/inlineRecipientFrame.js';
import { hasNativeRunTarget, scopeRunFrame } from '../scope/runtime.js';
import type { RunObservers } from './attach.js';
import type { ChildContinuationBinding, ChildGate, ChildLeg } from './childContinuation.js';
import { type InlineRecipientLeg, rootInlineRecipients } from './inlineRecipientBinding.js';
import type { ExecutorArgs } from './options.js';
import type { ComponentRun, ComponentSetup, OwnedRun, RunLifecycleOptions, RunSetup } from './RunLifecycle.js';

declare const childRecipientsBrand: unique symbol;

/** A private, one-use setup for the actual executor returned by the protected child loader. */
export interface NativeInlineChildRecipients {
  readonly [childRecipientsBrand]: true;
}

export type NativeInlineChildSelection = ChildContinuationBinding &
  ({ readonly kind: 'start' } | { readonly kind: 'answer'; readonly gate: ChildGate });

/** Protected native entry requires a chart without an input schema. */
export interface NativeInlineRecipientOptions {
  /** Exact scope factory chosen by the private owner. Omit to use the registered chart factory. */
  readonly scopeFactory?: object;
}

type EnrollComponentRecorder = <T extends NonNullable<ComponentSetup['recorder']>>(recorder: T) => T;
type ComponentFactory = (component: ComponentRun, enroll: EnrollComponentRecorder) => ComponentSetup;

export interface NativeInlineRecipientOwner {
  /** Capture the private runtime's actual setup after it has built its audited inline bridges. */
  rootSetup(run: OwnedRun, setup: RunSetup, options?: NativeInlineRecipientOptions): RunSetup;
  /** Supply the protected child setup to the optional terminal continuation. */
  childSetup(
    executor: object,
    selection: NativeInlineChildSelection,
    setup?: Pick<RunSetup, 'attachments' | 'narrative'>,
    options?: NativeInlineRecipientOptions,
  ): NativeInlineChildRecipients;
  /** The native component port calls the enrolled factory with a local, short-lived enrollment function. */
  componentSetup(factory: ComponentFactory): NonNullable<RunLifecycleOptions['componentSetup']>;
  /** Check the actual executing scope, including mounts, using this owner's identity. */
  covers(scope: unknown): boolean;
}

const methods = Reflect.apply;
const childSetups = new WeakMap<
  NativeInlineChildRecipients,
  { executor: object; selected: NativeInlineChildSelection; leg: InlineRecipientLeg }
>();
const componentFactories = new WeakMap<object, { owner: object; factory: ComponentFactory }>();

function member(receiver: object, name: string): unknown {
  for (
    let source: object | null = receiver;
    source && source !== Object.prototype;
    source = Object.getPrototypeOf(source)
  ) {
    const descriptor = Object.getOwnPropertyDescriptor(source, name);
    if (descriptor) {
      if (!Object.hasOwn(descriptor, 'value')) unavailableInlineRecipients();
      return descriptor.value;
    }
  }
  return undefined;
}

function bindRecorder<T extends object>(receiver: T): T {
  const id = member(receiver, 'id');
  const delivery = member(receiver, 'delivery');
  if (typeof id !== 'string' || (delivery !== undefined && delivery !== 'inline')) unavailableInlineRecipients();
  const result = Object.assign(Object.create(null), { id, delivery });
  for (const name of [...HOOK_NAMES, 'clear', 'toSnapshot']) {
    const hook = member(receiver, name);
    if (hook === undefined) continue;
    if (typeof hook !== 'function') unavailableInlineRecipients();
    result[name] = (...args: unknown[]) => methods(hook, receiver, args);
  }
  return Object.freeze(result) as T;
}

function openComponent(owner: object, callback: object, component: object): ComponentSetup {
  const entry = componentFactories.get(callback);
  if (!entry || owner !== entry.owner) unavailableInlineRecipients();
  const recorderBindings = new Set<object>();
  let open = true;
  try {
    const setup = entry.factory(component as ComponentRun, (recorder) => {
      if (!open) unavailableInlineRecipients();
      const bound = bindRecorder(recorder);
      recorderBindings.add(bound);
      return bound;
    });
    // The native component owner still validates the full setup and binds its exact scope hook.
    const descriptor = Object.getOwnPropertyDescriptor(setup, 'recorder');
    if (
      descriptor &&
      (!Object.hasOwn(descriptor, 'value') ||
        (descriptor.value !== undefined && !recorderBindings.has(descriptor.value)))
    )
      unavailableInlineRecipients();
    return setup;
  } finally {
    open = false;
  }
}

function sealObservers(observers: RunObservers, recorders: readonly CombinedRecorder[], narrative: boolean): void {
  if (
    observers.sealedInline ||
    observers.scopeRecorders.length ||
    observers.flowRecorders.length ||
    observers.deferredTier ||
    observers.narrativeEnabled
  )
    unavailableInlineRecipients();
  for (const recorder of recorders) observers.attachCombined(recorder);
  if (narrative || observers.narrativeEnabled) {
    observers.combinedRecorder = new CombinedNarrativeRecorder();
    observers.boundNarrative = bindRecorder(observers.combinedRecorder);
  }
  // The executor's existing attach/detach methods replace these arrays. They
  // cannot edit a protected roster through those methods or an old list.
  Object.freeze(observers.scopeRecorders);
  Object.freeze(observers.flowRecorders);
  for (const key of [
    'scopeRecorders',
    'flowRecorders',
    'combinedRecorder',
    'boundNarrative',
    'narrativeEnabled',
    'narrativeOptions',
    'deferredTier',
  ]) {
    Object.defineProperty(observers, key, { writable: false, configurable: false });
  }
  const scopeRecorders = observers.boundNarrative
    ? [observers.boundNarrative, ...observers.scopeRecorders]
    : observers.scopeRecorders;
  const sealed: NonNullable<RunObservers['sealedInline']> = {
    verify(target, context) {
      if (!hasNativeRunTarget(target, context)) unavailableInlineRecipients();
    },
    install(target) {
      installInlineScopeRecorders(target, scopeRecorders);
    },
  };
  Object.defineProperty(observers, 'sealedInline', { value: Object.freeze(sealed) });
}

/** Check the effective schema without invoking an own or inherited accessor. */
export function isInlineInputSchemaFree(chart: object): boolean {
  for (let member: object | null = chart; member; member = Object.getPrototypeOf(member)) {
    const schema = Object.getOwnPropertyDescriptor(member, 'inputSchema');
    if (schema) return Object.hasOwn(schema, 'value') && schema.value === undefined;
  }
  return true;
}

function createLeg(
  owner: object,
  setup: Pick<RunSetup, 'attachments' | 'narrative'>,
  options: NativeInlineRecipientOptions,
): InlineRecipientLeg {
  if (!isInlineInputSchemaFree(options)) unavailableInlineRecipients();
  const { scopeFactory } = options;
  const narrative = setup.narrative;
  if (narrative && Reflect.ownKeys(narrative).length !== 0) unavailableInlineRecipients();
  const recorders: CombinedRecorder[] = (setup.attachments ?? []).map(({ recorder, options: attachment }) => {
    if (attachment?.delivery !== undefined && attachment.delivery !== 'inline') unavailableInlineRecipients();
    return bindRecorder(recorder);
  });
  let used = false;
  return {
    owner,
    component: (callback, component) => openComponent(owner, callback, component),
    validateEntry(chart) {
      if (!isInlineInputSchemaFree(chart)) unavailableInlineRecipients();
    },
    prepare(executor) {
      const entry = nativeChildExecutors.get(executor);
      if (used || !entry || nativeFrames.has(executor)) unavailableInlineRecipients();
      const [, , configured, listeners] = entry;
      const args = configured as ExecutorArgs<any, any>;
      const observers = listeners as RunObservers;
      const chart = args.flowChart;
      if (
        !isInlineInputSchemaFree(chart) ||
        args.sink ||
        chart.logger ||
        args.streamHandlers ||
        args.scopeFactory !== (scopeFactory ?? chart.scopeFactory)
      )
        unavailableInlineRecipients();
      sealObservers(observers, recorders, narrative !== undefined || chart.enableNarrative === true);
      used = true;
    },
  };
}

/** Issue a private enrollment capability for one trusted adapter owner. Keep it out of tool contexts. */
export function createNativeInlineRecipientOwner(): NativeInlineRecipientOwner {
  const owner = Object.freeze({});
  return Object.freeze<NativeInlineRecipientOwner>({
    rootSetup(run, setup, options = {}) {
      const leg = createLeg(owner, setup, options);
      const nativeSetup = Object.freeze({ redaction: setup.redaction, onOrigin: setup.onOrigin });
      rootInlineRecipients.set(nativeSetup, { run, leg });
      return nativeSetup;
    },
    childSetup(executor, selection, setup = {}, options = {}) {
      const receipt = Object.freeze({}) as NativeInlineChildRecipients;
      const selected = Object.freeze({
        ...selection,
        ...(selection.kind === 'answer' && { gate: Object.freeze({ ...selection.gate }) }),
      });
      childSetups.set(receipt, { executor, selected, leg: createLeg(owner, setup, options) });
      return receipt;
    },
    componentSetup(factory) {
      const callback = (component: ComponentRun) => factory(component, (recorder) => recorder);
      componentFactories.set(callback, { owner, factory });
      return callback;
    },
    covers(scope) {
      const frame = scopeRunFrame(scope);
      return !!frame && !frame.retired && inlineRecipientLeg(frame)?.owner === owner;
    },
  });
}

export function selectedChildInlineRecipients(
  setup: NativeInlineChildRecipients,
  executor: object,
  binding: ChildContinuationBinding,
  leg: ChildLeg,
): InlineRecipientLeg {
  const receipt = childSetups.get(setup);
  if (receipt?.executor !== executor) unavailableInlineRecipients();
  const selected = receipt.selected;
  if (selected.occurrence !== binding.occurrence || selected.implementation !== binding.implementation)
    unavailableInlineRecipients();
  const gate = leg.consumedGate;
  if (
    selected.kind === 'start'
      ? gate !== undefined
      : gate?.id !== selected.gate.id || gate?.revision !== selected.gate.revision
  )
    unavailableInlineRecipients();
  return receipt.leg;
}
