/**
 * A recorder that translates: one event comes in, and each tool gets it in its own shape. What is between the marks is what the page shows.
 * It is as small as it can be. The samples in `examples/integrations` also have forks, loops, inner flows and failed steps.
 */
import type { CombinedRecorder } from 'footprintjs';

/** The part of OpenTelemetry that is used here. In an app the tracer comes from `@opentelemetry/api`. */
export interface Span { end(): void }
export interface Tracer { startSpan(name: string): Span }
/** Whom the recorder tells: a tracer, a logger, and the screen of a customer. */
export interface Tools { readonly tracer: Tracer; readonly logs: { info(line: object): void }; readonly screen: { show(text: string | undefined): void } }

export function translate({ tracer, logs, screen }: Tools, WORDS: Readonly<Record<string, string>>): CombinedRecorder {
  const open = new Map<string, Span>();
  // #region translator
  const translator: CombinedRecorder = {
    id: 'translator',
    onStageStart(step) {
      open.set(step.runtimeStageId,
        tracer.startSpan(step.stageName));
    },
    onStageEnd(step) {
      open.get(step.runtimeStageId)?.end();
      logs.info({
        step: step.stageName,
        id: step.runtimeStageId,
      });
      screen.show(WORDS[step.stageName]);
    },
  };
  // #endregion
  return translator;
}
