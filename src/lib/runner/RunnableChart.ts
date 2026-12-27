/**
 * RunnableChart -- Adds .recorder(), .redact(), .run(), .toOpenAPI(), .toMCPTool(),
 * .toMermaid(), .timeBudget() to a FlowChart object.
 *
 * Called by FlowChartBuilder.build() to enrich the compiled chart with
 * d3-style chainable run methods and self-describing outputs.
 */

import { type TimeBudgetOptions, type TimeBudgetReport, timeBudget } from '../budget/index.js';
import type { FlowChart } from '../builder/types.js';
import { normalizeSchema } from '../contract/schema.js';
import type { JsonSchema } from '../contract/types.js';
import type { FlowRecorder } from '../engine/narrative/types.js';
import type { RunOptions, StageNode } from '../engine/types.js';
import type { RedactionPolicy, ScopeRecorder } from '../scope/types.js';
import { mermaidIdOf } from './mermaidIdOf.js';
import { type RunResult, RunContext } from './RunContext.js';

/** OpenAPI generation options. */
export interface ChartOpenAPIOptions {
  /** The name of the API. */
  title?: string;
  /** The version of the API. */
  version?: string;
  /** What the API is for. */
  description?: string;
  /** The address of the flow in the API. */
  path?: string;
}

/** Mermaid generation options. */
export interface ChartMermaidOptions {
  /**
   * With `true`, the inner flows are drawn too.
   *
   * Draw eagerly mounted subflows as nested subgraphs. Defaults to false.
   */
  expandSubflows?: boolean;
}

/** MCP tool description — shape required by the Model Context Protocol spec. */
export interface MCPToolDescription {
  name: string;
  description: string;
  /**
   * JSON Schema object describing the tool's input.
   * Always present — the MCP spec requires inputSchema even for tools with no parameters.
   * Defaults to `{ type: 'object', properties: {}, additionalProperties: false }`.
   */
  inputSchema: JsonSchema;
}

/**
 * FlowChart enriched with d3-style run methods and self-describing outputs.
 *
 * Extends builder.FlowChart (which already carries buildTimeStructure, description,
 * stageDescriptions, inputSchema, outputSchema, outputMapper) and adds the runtime
 * methods attached by makeRunnable().
 */
export interface RunnableFlowChart<TOut = any, TScope = any> extends FlowChart<TOut, TScope> {
  /**
   * Gives you a run with a recorder plugged in: `chart.recorder(narrative()).run()`. You can add more before `run()`.
   *
   * Returns a chainable RunContext. The chart itself keeps nothing: a later `chart.run()` knows nothing of the recorder.
   *
   * @param r - The recorder, such as `narrative()`.
   */
  recorder(r: ScopeRecorder | FlowRecorder): RunContext<TOut, TScope>;
  /**
   * Gives you a run that keeps these out of its notes: `chart.redact(policy).run()`. The chart itself does not remember it.
   *
   * Returns a chainable RunContext. A later `chart.run()` knows nothing of the policy.
   *
   * @param policy - What to hide, as for `setRedactionPolicy()`.
   */
  redact(policy: RedactionPolicy): RunContext<TOut, TScope>;
  /**
   * Runs the chart at once, without a recorder.
   *
   * @param options - The same options as for `executor.run()`.
   */
  run(options?: RunOptions): Promise<RunResult>;
  /**
   * Describes the flow as a web API, in the OpenAPI format.
   *
   * Generate OpenAPI 3.1 spec from chart metadata + contract. Cached for no-options calls.
   */
  toOpenAPI(options?: ChartOpenAPIOptions): object;
  /**
   * Describes the flow as a tool that an AI can call.
   *
   * Generate MCP tool description from chart metadata. Cached.
   */
  toMCPTool(): MCPToolDescription;
  /** Gives you the drawing of the chart, as Mermaid text. */
  toMermaid(options?: ChartMermaidOptions): string;
  /**
   * Adds up the slowest way through the chart, before it runs.
   *
   * The slowest this chart can take, from its declared retry policies — `timeBudget(chart, options)`. Checks
   * against the chart's declared `.budget(ms)` unless `options.budgetMs` is given.
   */
  timeBudget(options?: TimeBudgetOptions): TimeBudgetReport;
}

/**
 * Draw the default `flowchart TD` from a chart root. Declare each node once and draw every edge.
 * A loop-reference stub points to the first placement of its target ID, as the engine's loop lookup does.
 * Labels escape quotes as `#quot;`.
 * IDs use `[A-Za-z0-9_]`, with `fp_` in front of a Mermaid command word (`mermaidIdOf.ts`); collisions get `_2`, `_3`,
 * and so on in encounter order.
 */
export function chartToMermaid(root: StageNode): string {
  const lines: string[] = ['flowchart TD'];
  const mermaidIds = new Map<StageNode, string>();
  const firstByStageId = new Map<string, { id: string; claimed: boolean }>();
  const taken = new Set<string>();
  const allocateId = (id: string): string => {
    const base = mermaidIdOf(id);
    let mermaidId = base;
    for (let n = 2; taken.has(mermaidId); n++) mermaidId = `${base}_${n}`;
    taken.add(mermaidId);
    return mermaidId;
  };
  const allocatePlacement = (node: StageNode): string => {
    let first = firstByStageId.get(node.id);
    if (first === undefined) {
      // A stub can appear before its target. Reserve the same name at the same edge as the flat drawing did.
      first = { id: allocateId(node.id), claimed: false };
      firstByStageId.set(node.id, first);
    }
    if (node.isLoopRef) return first.id;
    const id = first.claimed ? allocateId(node.id) : first.id;
    first.claimed = true;
    return id;
  };
  const walk = (n: StageNode, from?: string): void => {
    const known = mermaidIds.get(n);
    const nid = known ?? allocatePlacement(n);
    if (from !== undefined) lines.push(`${from} --> ${nid}`);
    if (n.isLoopRef || known !== undefined) return;
    mermaidIds.set(n, nid);
    lines.push(`${nid}["${String(n.name).replace(/"/g, '#quot;')}"]`);
    for (const c of n.children || []) walk(c, nid);
    if (n.next) walk(n.next, nid);
  };
  walk(root);
  return lines.join('\n');
}

/** The pinned default bytes require a separate ID scheme for scoped subgraph placements. */
function drawExpandedMermaid(root: StageNode, subflows: FlowChart['subflows']): string {
  const lines = ['flowchart TD'];
  const taken = new Set<string>();
  const allocateId = (stageId: string): string => {
    const base = `fp_${stageId.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    taken.add(id);
    return id;
  };
  const labelOf = (name: string): string => name.replace(/"/g, '#quot;').replace(/[\r\n]+/g, ' ');

  const draw = (entry: StageNode, indent: string, mountPath = ''): void => {
    // A definition may be mounted twice. Give each expansion its own node identities
    // and resolve its loop targets in that graph, using the first concrete node for an id.
    const ids = new Map<StageNode, string>();
    const firstByStageId = new Map<string, string>();
    const loops: { from: string; target: string }[] = [];

    const walk = (node: StageNode): string => {
      const existing = ids.get(node);
      if (existing !== undefined) return existing;
      const id = allocateId(node.id);
      ids.set(node, id);
      if (!firstByStageId.has(node.id)) firstByStageId.set(node.id, id);

      const name = node.name.startsWith(mountPath) ? node.name.slice(mountPath.length) : node.name;
      const label = labelOf(name);
      const child =
        node.isSubflowRoot && node.subflowId && !node.subflowResolver ? subflows?.[node.subflowId] : undefined;
      if (child) {
        lines.push(`${indent}subgraph ${id}["${label}"]`);
        draw(child.root, `${indent}  `, `${node.subflowId}/`);
        lines.push(`${indent}end`);
      } else {
        const detail = node.isDynamicParallel
          ? ' (parallelForEach branches at run time)'
          : node.subflowResolver
          ? ' (lazy subflow at run time)'
          : node.isSubflowRoot
          ? ' (subflow details unavailable)'
          : '';
        lines.push(`${indent}${id}["${label}${detail}"]`);
      }

      const drawEdge = (target: StageNode): void => {
        if (target.isLoopRef) loops.push({ from: id, target: target.id });
        else lines.push(`${indent}${id} --> ${walk(target)}`);
      };
      for (const child of node.children ?? []) drawEdge(child);
      if (node.next) drawEdge(node.next);
      return id;
    };

    if (!entry.isLoopRef) walk(entry);
    for (const { from, target } of loops) {
      let to = firstByStageId.get(target);
      if (to === undefined) {
        to = allocateId(target);
        firstByStageId.set(target, to);
        lines.push(`${indent}${to}["${labelOf(`Undrawn target ${target}`)}"]`);
      }
      lines.push(`${indent}${from} --> ${to}`);
    }
  };

  draw(root, '');
  return lines.join('\n');
}

// Cache for no-options toOpenAPI() calls only — parameterized calls are not cached
// because different options produce different output.
const openAPICache = new WeakMap<FlowChart, object>();
const mcpCache = new WeakMap<FlowChart, MCPToolDescription>();

/**
 * Enrich a FlowChart with run + describe methods.
 * Called by FlowChartBuilder.build().
 */
export function makeRunnable<TOut, TScope>(chart: FlowChart<TOut, TScope>): RunnableFlowChart<TOut, TScope> {
  const runnable = chart as RunnableFlowChart<TOut, TScope>;

  runnable.recorder = function (r: ScopeRecorder | FlowRecorder): RunContext<TOut, TScope> {
    return new RunContext(chart).recorder(r);
  };

  runnable.redact = function (policy: RedactionPolicy): RunContext<TOut, TScope> {
    return new RunContext(chart).redact(policy);
  };

  runnable.run = function (options?: RunOptions): Promise<RunResult> {
    return new RunContext(chart).run(options);
  };

  runnable.toOpenAPI = function (options?: ChartOpenAPIOptions): object {
    // Only cache no-options calls — parameterized calls vary by options
    if (!options) {
      const cached = openAPICache.get(chart);
      if (cached) return cached;
    }

    const builderChart = chart as any;
    const title = options?.title ?? builderChart.description?.split('\n')[0] ?? 'API';
    const version = options?.version ?? '1.0.0';
    // Use root.id (the explicit machine-readable id) as the path segment, sanitized
    const rawId = builderChart.root?.id ?? 'execute';
    const path = options?.path ?? `/${slugify(rawId)}`;

    const spec: Record<string, unknown> = {
      openapi: '3.1.0',
      info: { title, version, description: options?.description ?? builderChart.description },
      paths: {
        [path]: {
          post: {
            summary: title,
            description: builderChart.description,
            ...(builderChart.inputSchema
              ? {
                  requestBody: {
                    content: { 'application/json': { schema: normalizeSchema(builderChart.inputSchema) } },
                  },
                }
              : {}),
            responses: {
              '200': {
                description: 'Success',
                ...(builderChart.outputSchema
                  ? { content: { 'application/json': { schema: normalizeSchema(builderChart.outputSchema) } } }
                  : {}),
              },
            },
          },
        },
      },
    };

    if (!options) openAPICache.set(chart, spec);
    return spec;
  };

  runnable.toMermaid = function (options?: ChartMermaidOptions): string {
    return options?.expandSubflows ? drawExpandedMermaid(chart.root, chart.subflows) : chartToMermaid(chart.root);
  };

  runnable.timeBudget = function (options?: TimeBudgetOptions): TimeBudgetReport {
    return timeBudget(chart, options);
  };

  runnable.toMCPTool = function (): MCPToolDescription {
    const cached = mcpCache.get(chart);
    if (cached) return cached;

    const builderChart = chart as any;
    // Use root.id (explicit machine-readable id), sanitized to MCP name character allowlist
    const name = sanitizeMCPName(builderChart.root?.id ?? 'execute');
    const description = builderChart.description || `Execute the ${name} flowchart`;

    // MCP spec requires inputSchema to always be present.
    // When no contract is defined, use the recommended no-parameter form.
    const inputSchema: JsonSchema = builderChart.inputSchema
      ? normalizeSchema(builderChart.inputSchema)
      : { type: 'object', properties: {}, additionalProperties: false };

    const tool: MCPToolDescription = { name, description, inputSchema };

    mcpCache.set(chart, tool);
    return tool;
  };

  return runnable;
}

/**
 * Sanitize a string to conform to the MCP tool name character allowlist:
 * [A-Za-z0-9_\-.] — any other character is replaced with underscore.
 * Trims all leading and trailing underscores, including original underscores.
 */
function sanitizeMCPName(id: string): string {
  const name = id.replace(/[^A-Za-z0-9_\-.]/g, '_');
  let start = 0;
  let end = name.length;
  while (start < end && name[start] === '_') start++;
  while (end > start && name[end - 1] === '_') end--;
  return name.slice(start, end) || 'execute';
}

/**
 * Slugify a string for use as an OpenAPI path segment.
 * Lowercases and replaces non-alphanumeric runs with hyphens.
 */
function slugify(id: string): string {
  return (
    id
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'execute'
  );
}
