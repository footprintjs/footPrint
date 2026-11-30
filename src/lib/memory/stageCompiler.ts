import { pinCompilerAliases } from './mountNodeDeclaration.js';
import {
  type CompilerCallable,
  type MountGraph,
  type NativeStageCompiler,
  hasMountSettlementClaim,
  unavailableMountSettlement,
} from './nativeMountPort.js';
import { type CompilerGraph, captureCompilerGraph, verifyCompilerCopy } from './stageCompilerGraph.js';
import { markCompilerReceiver } from './stageCompilerReceiver.js';

export type StagePrelude = (scope: unknown) => void;

const compilers = new WeakMap<object, StageCompiler>();
const compilerBranches = new WeakSet<object>();
const sources = new WeakMap<MountGraph, CompilerGraph>();
const boundGraphs = new WeakMap<MountGraph, CompilerGraph>();
const issued = new WeakSet<CompilerCallable>();

export function enrollStageCompiler(builder: object, prelude?: StagePrelude): void {
  if (compilers.has(builder)) unavailableMountSettlement();
  markCompilerReceiver(builder);
  compilers.set(builder, new StageCompiler(prelude));
}

export function compilerFor(builder: object): NativeStageCompiler | undefined {
  return compilers.get(builder);
}

export function compilerBranch(branch: object, builder?: object): boolean {
  if (builder && compilers.has(builder)) {
    markCompilerReceiver(branch);
    compilerBranches.add(branch);
  }
  return compilerBranches.has(branch);
}

export function verifyCompiledStages(graph: MountGraph, restored?: boolean): void {
  const bound = boundGraphs.get(graph);
  if (!bound) return;
  if (restored) unavailableMountSettlement();
  bound.verify();
}

class StageCompiler implements NativeStageCompiler {
  private phase: 'assembly' | 'mount' | 'compile' | 'built' | 'failed' = 'assembly';
  private chart?: MountGraph;
  private readonly terminal: (() => void)[] = [];

  constructor(private readonly prelude?: StagePrelude) {}

  assertOpen(): void {
    if (this.phase !== 'assembly') unavailableMountSettlement();
  }

  deferTerminal(register: () => void): boolean {
    if (!this.prelude) return false;
    this.terminal.push(register);
    return true;
  }

  mount(source: MountGraph, place: Parameters<NativeStageCompiler['mount']>[1]): void {
    this.assertOpen();
    this.phase = 'mount';
    try {
      const origin = sources.get(source);
      if (!origin) unavailableMountSettlement();
      origin.verify();
      place({
        root: origin.root,
        read: () => origin.verify(),
        copied: (original, copy) => verifyCompilerCopy(origin, original, copy),
      });
      this.phase = 'assembly';
    } catch (error) {
      this.phase = 'failed';
      throw error;
    }
  }

  build<Graph extends MountGraph>(assemble: (prepare: (graph: MountGraph) => void) => Graph): Graph {
    if (this.phase === 'built') {
      const chart = this.chart as Graph;
      (boundGraphs.get(chart) ?? sources.get(chart))?.verify();
      return chart;
    }
    this.assertOpen();
    this.phase = 'compile';
    try {
      const chart = assemble((draft) => this.prepare(draft));
      const snapshot = captureCompilerGraph(chart);
      (this.prelude ? boundGraphs : sources).set(chart, snapshot);
      this.chart = chart;
      this.phase = 'built';
      return chart;
    } catch (error) {
      this.phase = 'failed';
      throw error;
    } finally {
      this.terminal.length = 0;
    }
  }

  private prepare(graph: MountGraph): void {
    const snapshot = captureCompilerGraph(graph);
    const { stages } = snapshot.verify();
    const { prelude } = this;
    const seen = new Map<CompilerCallable, CompilerCallable>();
    const wrap = (original: CompilerCallable): CompilerCallable => {
      if (issued.has(original)) unavailableMountSettlement();
      if (!prelude) return original;
      const existing = seen.get(original);
      if (existing) return existing;
      const name = Object.getOwnPropertyDescriptor(original, 'name')?.value;
      const wrapped = function (this: unknown, scope: unknown, ...args: unknown[]) {
        prelude(scope);
        return Reflect.apply(original, this, [scope, ...args]);
      };
      if (typeof name === 'string') Object.defineProperty(wrapped, 'name', { value: name, configurable: true });
      seen.set(original, wrapped);
      issued.add(wrapped);
      return wrapped;
    };
    const registered = new Map(stages);
    for (const { authored } of snapshot.nodes.values()) {
      const { source, fields } = authored;
      if (!prelude && hasMountSettlementClaim(fields.subflowMountOptions)) unavailableMountSettlement();
      const mapped = registered.get(fields.id) ?? registered.get(fields.name);
      if (fields.fn && mapped && fields.fn !== mapped) unavailableMountSettlement();
      for (const field of ['fn', 'resumeFn'] as const) {
        const original = fields[field];
        if (original === undefined) continue;
        if (typeof original !== 'function') unavailableMountSettlement();
        const replaced = wrap(original as CompilerCallable);
        if (replaced !== original) Object.defineProperty(source, field, { value: replaced });
      }
    }
    for (const [key, original] of stages) {
      const replaced = wrap(original);
      if (replaced !== original) Map.prototype.set.call(graph.stageMap, key, replaced);
    }
    if (prelude) {
      for (const {
        authored: { source, fields },
      } of snapshot.nodes.values()) {
        pinCompilerAliases(
          source,
          [fields.id, fields.name].flatMap((key) => {
            const original = registered.get(key);
            return original ? [[key, wrap(original)] as const] : [];
          }),
        );
      }
    }
    for (const register of this.terminal) register();
  }
}
