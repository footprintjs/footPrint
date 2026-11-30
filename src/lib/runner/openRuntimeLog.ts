import type { Meta } from 'foottrace';
import { type RecordSink, type SharedMemory, EventLog } from 'foottrace/write';

import { settleOnce } from '../capture/sinkSettlement.js';
import type { RuntimeRecord } from './ExecutionRuntime.js';

/**
 * The runtime's log: with a record, the log that writes to the sink as it lands. A base the sink cannot carry (it
 * must be a plain object) is the sink's loss, never the run's — the log is then the plain one, and the loss is
 * reported to the sink like any other (`RecordSink.onFailure`), so the run's accounting names it.
 */
export function openLog(base: Record<string, unknown>, record: RuntimeRecord | undefined): EventLog {
  if (record)
    try {
      return new EventLog(base, record);
    } catch (error) {
      try {
        record.sink.onFailure?.({
          entry: { kind: 'opened', address: record.address, at: Date.now(), initialState: {} },
          error,
        });
      } catch {
        // The run's own sink isolates its listener; an app's raw adapter here is told once, best effort.
      }
    }
  return new EventLog(base);
}

/** Preserve the engine's opened metadata through the record's public source-writer sink port. */
export function sourceSink(record: RuntimeRecord): RecordSink {
  return {
    opened: (entry) => {
      let meta: Meta | undefined;
      try {
        // The native writer accepts a sink but not opened meta. Engine-owned meta still leaves as a copy.
        meta = record.meta === undefined ? undefined : structuredClone(record.meta);
      } catch (error) {
        try {
          settleOnce(
            record.sink.onFailure?.({ entry: { ...entry, kind: 'opened' }, error }),
            () => undefined,
            () => undefined,
          );
        } catch {
          // Reporting a metadata loss never suppresses the structural opened entry.
        }
      }
      // Keep adapter throws/rejections on the normal EventLog/RunRecord accounting path, exactly once.
      return record.sink.opened({ ...entry, ...(meta !== undefined && { meta }) });
    },
    commit: (entry) => record.sink.commit(entry),
    note: (entry) => record.sink.note(entry),
    closed: (entry) => record.sink.closed(entry),
    onFailure: (failure) => record.sink.onFailure?.(failure),
  };
}

/** Eligibility only: unsupported roots keep openLog's existing native refusal/report/fallback path. */
export function hasSourceSinkBase(state: SharedMemory): boolean {
  const base = state.getState();
  return typeof base === 'object' && base !== null && !Array.isArray(base);
}
