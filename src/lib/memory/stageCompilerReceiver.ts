import { type NativeStageCompiler, nativeMountPort, unavailableMountSettlement } from './nativeMountPort.js';

const stageCompilerClaim = Symbol.for('footprintjs.s5-stage-compiler-builder');

export function markCompilerReceiver(receiver: object): void {
  Object.defineProperty(receiver, stageCompilerClaim, { value: true });
}

export function stageCompilerFor(builder: object): NativeStageCompiler | undefined {
  const compiler = nativeMountPort.compiler?.(builder);
  refuseForeignCompilerReceiver(builder, compiler);
  return compiler;
}

export function assertCompilerBranch(branch: object): void {
  refuseForeignCompilerReceiver(branch, nativeMountPort.compilerBranch?.(branch));
}

function refuseForeignCompilerReceiver(receiver: object, admitted: boolean | NativeStageCompiler | undefined): void {
  const marked = receiver as { [stageCompilerClaim]?: true };
  if (!admitted && marked[stageCompilerClaim] === true) unavailableMountSettlement();
}
