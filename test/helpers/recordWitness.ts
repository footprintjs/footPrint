import { RecordFrame, SharedMemory } from 'foottrace/write';

/**
 * Test instrumentation only. The engine's mutation controls must patch the same buffer that its
 * public writer composes. Discover that identity from an ordinary frame instead of importing a
 * package-private module or publishing the buffer as an API. A private-layout change fails loudly
 * here, requiring the witness to move with the implementation it observes.
 */
export function recordBufferConstructor(): { prototype: any; new (...args: any[]): any } {
  const frame = new RecordFrame(new SharedMemory());
  frame.write(['probe'], 1, 'set');
  const buffer = (frame as unknown as { buffer?: { constructor: unknown } }).buffer;
  if (!buffer || typeof buffer.constructor !== 'function') {
    throw new Error('RecordFrame buffer identity changed; update the engine witness instrumentation');
  }
  for (const method of ['commit', 'detachBase']) {
    if (typeof (buffer.constructor as { prototype: Record<string, unknown> }).prototype[method] !== 'function') {
      throw new Error(`RecordFrame buffer lost ${method}; update the engine witness instrumentation`);
    }
  }
  admissionHook(buffer.constructor.prototype);
  return buffer.constructor as { prototype: any; new (...args: any[]): any };
}

interface StageRecord {
  needsFold: boolean;
}
interface WitnessBuffer {
  admit?: (build: (lossy: undefined) => unknown) => unknown;
  atCommit?: () => StageRecord;
}

// Foottrace 3 admits a compact encoding in the buffer. Foottrace 4 passes the
// staged change to the encoder, which checks the fold when needsFold is set.
function admissionHook(proto: WitnessBuffer) {
  if (typeof proto.admit === 'function') return 'admit';
  if (typeof proto.atCommit === 'function') return 'atCommit';
  throw new Error('RecordFrame admission moved; update the engine witness instrumentation');
}

/** Mutation control only. Leave the production encoder and its output intact. */
export function disableFoldCheck(proto: WitnessBuffer): () => void {
  if (admissionHook(proto) === 'admit') {
    const original = proto.admit;
    proto.admit = (build) => build(undefined);
    return () => {
      proto.admit = original;
    };
  }
  const stage = proto.atCommit!;
  proto.atCommit = function () {
    const next = stage.call(this);
    if (typeof next.needsFold !== 'boolean') throw new Error('RecordFrame staged fold flag moved');
    return { ...next, needsFold: false };
  };
  return () => {
    proto.atCommit = stage;
  };
}
