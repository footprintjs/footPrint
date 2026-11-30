/**
 * decide/evidence -- Lightweight collector for auto-capturing reads
 * during a when() function call.
 *
 * Active only during when(scope), through either the ordinary recorder or the sealed read path.
 * Captures ReadEvent key + summarized value + redaction flag.
 * Uses summarizeValue() at capture time (no raw object references held).
 */

import { summarizeValue } from '../capture/summarize.js';
import { SCOPE_PLACEHOLDER } from '../memory/redactionValues.js';
import type { ReadEvent, ScopeRecorder } from '../scope/types.js';
import type { ReadInput } from './types.js';

const MAX_VALUE_LEN = 80;

let evidenceCounter = 0;

/**
 * Captures the scope’s served reads for decision evidence.
 */
export class EvidenceCollector implements ScopeRecorder {
  readonly id: string;
  private inputs: ReadInput[] = [];

  constructor() {
    this.id = `evidence-${++evidenceCounter}`;
  }

  onRead(event: ReadEvent): void {
    if (!event.key) return;
    this.inputs.push({
      key: event.key,
      valueSummary: event.redacted ? SCOPE_PLACEHOLDER : summarizeValue(event.value, MAX_VALUE_LEN),
      redacted: event.redacted === true,
    });
  }

  /** Returns collected read inputs. */
  getInputs(): ReadInput[] {
    return this.inputs;
  }
}
