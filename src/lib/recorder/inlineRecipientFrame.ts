import type { RunFrame } from '../memory/RunFrame.js';
import type { ScopeRecorder } from '../scope/types.js';
import type { ComponentSetup } from './ComponentRunControl.js';

export interface InlineRecipientFrame {
  readonly owner: object;
  component(factory: object, component: object): ComponentSetup;
}

const legs = new WeakMap<object, InlineRecipientFrame>();
type PredicateReader = Required<Pick<ScopeRecorder, 'onRead'>>;

type BeginPredicateReads = (reader: PredicateReader) => () => void;
const inlineScopes = new WeakMap<
  object,
  {
    install: (recorders: readonly ScopeRecorder[]) => void;
    readers?: readonly PredicateReader[];
  }
>();

export function unavailableInlineRecipients(): never {
  throw new TypeError('Native inline recipients unavailable');
}

export function bindInlineRecipientFrame(frame: RunFrame, inline: InlineRecipientFrame): void {
  legs.set(frame.legKey, inline);
}

export function inlineRecipientLeg(frame?: RunFrame): InlineRecipientFrame | undefined {
  return frame && legs.get(frame.legKey);
}

/** Work without an enrolled recipient cannot start inside a protected leg. */
export function refuseOnInlineRecipientLeg(frame?: RunFrame): void {
  if (inlineRecipientLeg(frame)) unavailableInlineRecipients();
}

export function registerInlineScope(target: object, install: (recorders: readonly ScopeRecorder[]) => void): void {
  inlineScopes.set(target, { install });
}

/** Private, synchronous decision evidence. This never adds a recipient to the inline roster. */
export function inlinePredicateReadsFor(target: object): BeginPredicateReads | undefined {
  const scope = inlineScopes.get(target);
  if (!scope) return undefined;
  return (reader) => {
    const previous = scope.readers;
    scope.readers = previous ? [...previous, reader] : [reader];
    return () => {
      scope.readers = previous;
    };
  };
}

export function inlinePredicateReadersFor(target: object): readonly PredicateReader[] | undefined {
  return inlineScopes.get(target)?.readers;
}

export function installInlineScopeRecorders(target: object, recorders: readonly ScopeRecorder[]): void {
  const install = inlineScopes.get(target)?.install;
  if (!install) unavailableInlineRecipients();
  install(recorders);
}
