# builder/

The flowchart construction library. It is not standalone: `build()` attaches the runner's `makeRunnable` methods, and the builder imports `attempt/`, `budget/` and `foottrace` at runtime.

---

## Why This Exists

FootPrint flowcharts are tools. They get exposed to LLMs via tool-use APIs. The LLM reads the tool description, decides which tool to call, and the engine executes the flowchart.

The problem is tool selection. Two tools named `getUserInfo` and `getUserDetails` are indistinguishable from their names. An LLM will guess, try both, or pick wrong. Short one-line descriptions don't carry enough signal. What the LLM actually needs is **what the tool does internally** — the full execution plan, stage by stage.

That's what this builder produces. When a developer builds a flowchart and describes each stage, the builder **accumulates those descriptions into a complete tool description** — a numbered execution plan that tells the LLM exactly what's inside. Not just the name. The full internal reasoning chain: what each stage does, where the graph branches, what each branch means.

```
getUserInfo:                              getUserDetails:
1. lookupByEmail — search by email        1. registerUser — create in DB if needed
2. fetchProfile — load from cache         2. getUser — fetch with relations
```

Now the LLM picks correctly on the first try. One is a safe read-only lookup. The other has side effects. The accumulated description *is* the differentiator.

**This is the builder's main job: produce self-describing flowcharts.** Everything else — the StageNode tree for the engine, the JSON spec for visualization, the stageMap for function lookup — serves that goal. The builder constructs all of these in tandem from a single fluent API, so they can never drift apart.

---

## The Three Primitives

Each one exists to serve the main goal: **define the shape of execution so that every decision path is known, traceable, and visualisable before a single stage runs.**

---

### 1. FlowChartBuilder — "The Blueprint"

The main class. Provides a fluent API for constructing the execution graph node by node.

**Why it connects to the main goal:** For traces to be connected, the engine must know the full graph shape before execution — which stages exist, what follows what, where branches are. The builder encodes this structure so the engine can traverse it deterministically. No runtime graph discovery, no dynamic assembly. The shape is fixed at build time. That's what makes the traces reproducible.

**Why a fluent builder, not a JSON config?** Three reasons:

1. **Type safety** — Each method returns a typed context. `addDeciderFunction()` returns a `DeciderList` that only allows branch-related methods. You can't accidentally call `addFunction()` inside a decider's branch list — the types won't let you.
2. **Dual structure** — The builder constructs the StageNode tree *and* the SerializedPipelineStructure simultaneously. A JSON config would need a separate compilation step, creating a gap where they could drift apart.
3. **stageMap registration** — Every function is registered in a Map<id, fn> as it's added. The engine looks up functions by stage id at runtime. If you forgot to register one, execution would fail silently. The builder makes this automatic.

```typescript
import { flowChart, type TypedStageFunction } from 'footprintjs';

interface RequestState { amount: number; total?: number; response?: string }
const validateFn: TypedStageFunction<RequestState> = (scope) => {
  scope.amount = 25;
  if (scope.amount < 0) throw new Error('Amount must be non-negative');
};
const processFn: TypedStageFunction<RequestState> = (scope) => { scope.total = scope.amount * 2; };
const respondFn: TypedStageFunction<RequestState> = (scope) => { scope.response = `Total: ${scope.total}`; };

const chart = flowChart<RequestState>('validate', validateFn, 'validate')
  .addFunction('process', processFn, 'process')
  .addFunction('respond', respondFn, 'respond')
  .build();

// chart.root          → StageNode tree (runtime)
// chart.stageMap      → Map<name, fn> (lookup)
// chart.buildTimeStructure → SerializedPipelineStructure (JSON)
// chart.description   → "FlowChart: validate\nSteps:\n1. validate\n2. process\n3. respond"
```

**Key design decision:** The builder maintains a *cursor* — a pointer to the current node. Each `addFunction()` appends after the cursor and advances it. This makes linear chaining trivial (`A → B → C`) but also means branching requires helper classes that temporarily take over the cursor. When you call `addDeciderFunction()`, you enter a `DeciderList` context. When you call `.end()`, the cursor returns to the main builder. Same pattern as XML builders or SQL query builders.

**Stage identity does not depend on an attached function.** Fork children and decider/selector function branches share `FlowChartBuilder.ts · _registerStage`. With a function, it delegates to `_addToMap`; without one, it checks the same reserved IDs and records the structural ID separately. `_idTaken` includes that inventory, so a function-less child or branch cannot collide with a generated `<ownerId>-fork` node, lazy mount or `parallelForEach`, in either declaration order. No placeholder function is inserted. Existing function references by ID/name and same-function reuse remain legal; branch `.end()` still validates resolution. The loop-target set (`_knownStageIds`) has a different responsibility and is unchanged: adding a child does not make it a valid `loopTo` target. Linear subflow mounts, eager or lazy, are `loopTo` targets: a loop back re-enters the mount each pass, and a lazy one is still resolved once per run. A fork child (`addListOfFunction`, `addSubFlowChart`, `addLazySubFlowChart`) is not. It has no continuation of its own, so a loop back to it would run that child once more and end the run. `FlowChartBuilder.ts · _assertLoopTarget`, the one loop-target check for `loopTo()` and a decider branch's loop, refuses it by name; loop to the fork's own stage instead. Keep optional-function admission at this shared boundary, not inside an `if (fn)` block at each entry point. Every subflow mount door, eager (`addSubFlowChart`, `addSubFlowChartNext`, `addSubFlowChartBranch`, through `FlowChartBuilder.ts · _mountSubflow`) or lazy, and `addParallelForEach` claim their id once, in `_claimFreshId`: refused when a stage, a functionless stage, another mount or a generated fork node already holds it, and recorded in `_claimedIds`, which every stage door consults (`_refuseForkNodeId`). So a mount and a stage cannot share an id in either declaration order. The one exception is a second mount under an id an earlier mount already uses: it is allowed and warned about in dev mode (`_registerSubflowDef`). A `loopTo` stub reuses a mount's id on purpose (`isLoopRef`) and claims nothing.

**Per-stage declarations ride the cursor.** The retry, tag and touch modifiers attach to the stage you JUST added, and each has ONE landing site in the code so the node and its spec can never disagree: `.retry(policy)` (`applyRetryPolicy`, 9.15.0), `.tag(...names)` (`applyTags`, 9.21.0) and `.touches(system, { idempotencyKey })` (`applyTouches`, 10.1 — a touching stage that may retry must declare a key rule, refused in either order; the spec carries the system name only). `.catchError({ into })` (`applyCatchError`) follows the same rule: one landing site, the modifier or the option bag, never twice. It is refused on a decider, a selector and a function of a fan-out (`errors/caughtError.ts · catchErrorProblem` has the reasons). Where the cursor would be ambiguous — a decider, a selector, a branch, a fork child — the same declarations go in that method's own `{ retry, touches, tags }` option. A tag is a NAME declared here, never a value: the engine stamps it on the FIRST commit bundle of each execution of the stage (`CommitBundle.tags` — the bundle `commitStops` keys on; a fork's fan-out repeat and a mount's exit bundle carry none), the built spec advertises it (`SerializedPipelineStructure.tags`), and `tagStops` in `foottrace` scrubs a stored recording by it with no id conventions. Refused at build time: an empty name, a non-string, the reserved `~` marker, a duplicate, a second declaration on the same stage.

**Declare outside inputs with `.outside('clock')`.** The built spec carries the stage's declared names as `outsideInputs`. Use the `outsideInputs` option for deciders, selectors, branches, fork children and mounts that have their own declaration site. Give each stage one list of up to 128 distinct public names. An undeclared clock or closure read can go undetected.

**One declaration is the chart's, not a stage's: `.budget(ms)` (10.1).** It may be declared anywhere before `build()`, once. It puts `budgetMs` on the spec ROOT, and `applyRetryPolicy` puts each stage's `timeoutMs` beside its `retryAttempts`. `build()` then checks the chart against the budget (`FlowChartBuilder · _checkBudget` → `budget/timeBudget.ts`). It refuses when the stages it can count already allow longer, and in dev mode it names every stage it cannot bound. Refused at the call: a budget that is not a number > 0 and at most `Number.MAX_SAFE_INTEGER`, a second budget, and a budget after `build()`. The rules are in `src/lib/budget/README.md`.

```typescript
import { flowChart } from 'footprintjs';

const chart = flowChart('Fetch', () => undefined, 'fetch', { retry: { attempts: 2, timeoutMs: 400, backoffMs: 100 } })
  .budget(1_000) // 2 × 400 + 100 = 900 ms: kept
  .build();
// chart.buildTimeStructure.budgetMs  → 1000
// chart.buildTimeStructure.timeoutMs → 400
```

**Mounts are taggable too (9.21.1).** A subflow mount is a stage that commits — its first bundle in the PARENT log is a stop — so it takes the same declaration through `SubflowMountOptions.tags`, landed by the same `applyTags` from all eight mount methods (`addSubFlowChart`, `addSubFlowChartNext`, both `addSubFlowChartBranch`es, and their lazy twins). The tag rides the mount's first bundle only (the exit bundle carries none); the subflow's OWN log is untouched — its inner stages declare their own, and `drill(mount)` reads those. For a fork-child mount or a branch mount the option is the ONLY site: the cursor stays on the parent, so `.tag()` after them refuses and names the option. A linear mount (`addSubFlowChartNext`) moves the cursor, so `.tag()` works there as well — declare in one place, not both.

```typescript
import { flowChart } from 'footprintjs';

// Local stand-ins keep this tagging example independent of a model or tool service.
interface State { answer?: string; route: 'tools' | 'review' | 'answer' }
const reviewChart = flowChart<{ reviewed: boolean }>('Review', (s) => { s.reviewed = true; }, 'reviewed').build();
const memoryChart = flowChart<{ saved: boolean }>('Remember', (s) => { s.saved = true; }, 'saved').build();
const chart = flowChart<State>('seed', (s) => { s.route = 'answer'; }, 'seed')
  .addFunction('call-llm', (s) => { s.answer = 'A local draft'; }, 'call-llm')
  .tag('milestone:llm-turn')
  .addDeciderFunction('route', (s) => s.route, 'route', undefined, { tags: ['milestone:decision'] })
  .addFunctionBranch('tools', 'tools', (s) => { s.answer = 'A local tool result'; }, undefined, { tags: ['milestone:tool-call'] })
  .addSubFlowChartBranch('review', reviewChart, 'review', { tags: ['slot:review'] })
  .addFunctionBranch('answer', 'answer', (s) => { s.answer = s.answer?.trim(); })
  .end()
  .addSubFlowChartNext('memory', memoryChart, 'memory', { tags: ['slot:memory'] })
  .build();

// chart.buildTimeStructure.next.tags → ['milestone:llm-turn']  (the Map advertises the vocabulary)
// the 'review' mount's first bundle in the parent log → tags: ['slot:review']; reviewChart's own log: untouched
```

---

### 2. DeciderList — "The If/Else"

Returned by `addDeciderFunction()`. Collects branches where the decider function's return value picks which branch to follow.

**Why it connects to the main goal:** Decisions are the most important thing to trace. When a user asks *"Why was my loan rejected?"*, the answer is a decider that chose the `'reject'` branch. For that trace to work, the engine needs to know *at build time* which branches exist, what their IDs are, and what function runs for each. DeciderList captures all of this so the engine can record *"decider 'riskAssessment' chose branch 'reject'"* with full context.

**Why a separate class?** The decider context is different from the linear chaining context. Inside a decider, you can only add branches (not chain stages). The type system enforces this — `DeciderList` exposes `addFunctionBranch()` and `end()`, not `addFunction()`. When you call `.end()`, validation runs (at least one branch required, no duplicate IDs), the spec is finalized, and control returns to the main builder.

```typescript
const chart = flowChart('input', inputFn, 'input')
  .addDeciderFunction('riskAssessment', riskFn, 'risk-assessment')
    .addFunctionBranch('approve', 'Approve', approveFn)
    .addFunctionBranch('reject', 'Reject', rejectFn)
    .setDefault('approve')
  .end()
  .addFunction('output', outputFn, 'output')
  .build();
```

**Key design decision:** `setDefault()` doesn't add a `defaultBranchId` field. Instead it clones an existing branch with `id: 'default'`. This means the engine doesn't need special "default" logic — it just matches the ID `'default'` like any other branch. The branch's function and metadata are inherited from the cloned source. `end()` refuses a `setDefault` id that names no branch of that decider (`BranchCursor · finish`).

---

**Since 9.37.0 (F7):** `DeciderList` and `SelectorFnList` compose ONE `BranchCursor` (in `FlowChartBuilder.ts`) — the branch-id ledger, the four branch kinds and `end()` live there once; the lists keep only what differs (a decider's `loopTo` and `setDefault`). Every id door — `start`, every `add*`, every branch — refuses the runtimeStageId delimiters `#` and `/` through one helper (`admitId` → `ids/reservedIds.ts · refuseReservedId`):

```typescript
import { flowChart } from 'footprintjs';

flowChart('Start', () => {}, 'start').addFunction('A', () => {}, 'ns/a');
// throws: [FlowChartBuilder] stage id 'ns/a' contains the reserved character '/'. …
```

### 3. SelectorFnList — "The Fan-Out"

Returned by `addSelectorFunction()`. Mirrors `addDeciderFunction()` exactly, except the function returns an **array** of branch IDs instead of a single one — enabling fan-out to multiple branches.

**Why it connects to the main goal:** When a stage needs to fan out — *"notify the user via email AND sms"* — the trace needs to record which branches were selected and why. SelectorFnList creates a proper node in the graph, with its own function registered in the stageMap, so the engine treats it as a stage: it runs the function, records the result in the trace, and then follows all selected branches.

**Why not a separate `addSelector` (no-node) variant?** For consistency. The old code had `addDecider` (no-node, deprecated) alongside `addDeciderFunction`. We removed `addDecider` to keep the API symmetric. The same logic applies here — every routing decision should be a real stage with a name, a function in the stageMap, and a line in the trace. No invisible routing.

**Decider vs Selector — think radio button vs checkbox:**
- `addDeciderFunction` = **radio button** → fn returns **one** branch ID → engine follows one path
- `addSelectorFunction` = **checkbox** → fn returns **array** of branch IDs → engine follows multiple paths

Same API shape, same structure, same trace output. Just single-select vs multi-select.

```typescript
const chart = flowChart('entry', entryFn, 'entry')
  .addSelectorFunction('PickChannels', pickChannelsFn, 'pick-channels')
    .addFunctionBranch('email', 'SendEmail', emailFn)
    .addFunctionBranch('sms', 'SendSMS', smsFn)
  .end()
  .build();

// Creates new node: { name: 'PickChannels', id: 'pick-channels', selectorFn: true, children: [...] }
// Registered in stageMap by id: chart.stageMap.get('pick-channels') === pickChannelsFn
```

**A loop ends its path.** `.loopTo(id)` makes the loop the current stage's continuation (its `next`). Every door that would attach a continuation there — `addFunction`, `addStreamingFunction`, `addPausableFunction`, `addDeciderFunction`, `addSelectorFunction`, `addParallelForEach`, `addSubFlowChartNext`, `addLazySubFlowChartNext`, and a fan-out that needs a fork node at that `next` — refuses (`FlowChartBuilder.ts · _needContinuationCursor`); until now they silently replaced the loop edge. Put every stage before `loopTo()`. Fork children on the same stage, `.retry()` / `.tag()` / `.touches()`, a sibling branch, `end()` and `build()` are unchanged.

**Dispatchers chain; a closed one stays closed (10.0.1).** `end()` leaves the cursor ON the decider or selector, so the next `addDeciderFunction` / `addSelectorFunction` builds a NEW node at its `next` — every chosen branch converges on it, in any of the four orders. No dispatcher method inspects the previous node's flags: until 10.0.1 both did (a v0.1.0 guard), which refused decider → decider, decider → selector and selector → selector while the engine ran all four. The one refusal is on the SAME node, `BranchCursor · assertOpen`: a list held past `end()` cannot add a branch, `setDefault`, `loopTo` or `end()` again — that used to append a second `'default'` clone, fire `onDeciderComplete` twice, or attach a branch missing from the published `branchIds`.

```typescript
import { flowChart } from 'footprintjs';

const stage = () => {};
const chart = flowChart('Load', stage, 'load')
  .addDeciderFunction('PickQueue', () => 'urgent', 'pick-queue')
    .addFunctionBranch('urgent', 'Urgent', stage)
    .addFunctionBranch('standard', 'Standard', stage)
    .end()
  .addSelectorFunction('PickNotifications', () => ['billing'], 'pick-notifications') // a new node at pick-queue's next
    .addFunctionBranch('billing', 'NotifyBilling', stage)
    .addFunctionBranch('on-call', 'PageOnCall', stage)
    .end()
  .build();
// chart.root.next      → PickQueue          (deciderFn: true)
// chart.root.next.next → PickNotifications  (selectorFn: true)
```

---

## How They Work Together

The full flow for building a flowchart:

```
1. flowChart('validate', fn, 'validate') → creates FlowChartBuilder, calls start()
   → StageNode: { name: 'validate', fn }
   → Spec:      { name: 'validate', type: 'stage' }
   → stageMap:  { 'validate' → fn }
   → cursor:    points to 'validate'

2. .addFunction('process', fn, 'process')
   → creates node, links cursor.next → node, advances cursor
   → StageNode: validate.next = { name: 'process', fn }
   → Spec:      validate.next = { name: 'process', type: 'stage' }
   → stageMap:  { 'validate' → fn, 'process' → fn }

3. .addDeciderFunction('decide', deciderFn, 'decide')
   → creates decider node, links cursor.next → node
   → returns DeciderList (cursor moves to builder, branching context begins)

4. .addFunctionBranch('approve', 'Approve', approveFn)
   → creates branch node, adds as child of decider node
   → StageNode: decide.children = [{ name: 'Approve', id: 'approve' }]
   → validates no duplicate branch IDs

5. .end()
   → validates at least 1 branch, sets deciderFn = true
   → Spec: decide.type = 'decider', decide.branchIds = ['approve', ...]
   → returns control to FlowChartBuilder, cursor = decider node

6. .build()
   → assembles FlowChart: { root, stageMap, buildTimeStructure, description }
   → description auto-generated from all _appendDescriptionLine calls
```

For subflow mounting:

```
Parent builder creates sub = flowChart('sub', fn, 'sub').build()
     |
     main.addSubFlowChart('sf', sub, 'SubFlow')
     |
     +-→ Prefix all subflow node names: 'sub' → 'sf/sub'
     +-→ Merge subflow stageMap into parent: 'fn' → 'sf/fn'
     +-→ Record subflow definition in parent.subflows
     +-→ Mount as parallel child: main.children = [{ name: 'SubFlow', subflowId: 'sf' }]
     |
     Nesting works recursively: inner subflow → 'outer/inner/node'
```

---

## Why Description Is the Most Important Feature

Every `addFunction()`, `addDeciderFunction()`, and `addSelectorFunction()` call accepts an optional `description` parameter. The builder accumulates these into a single `chart.description` string — a numbered, human-readable execution plan.

This sounds like a nice-to-have. It's not. **It's the thing that makes LLM tool selection work.**

### The Problem

Consider two flowcharts exposed as tools to an LLM:

- `getUserInfo`
- `getUserDetails`

From the names alone, an LLM can't tell them apart. It will try both. It will guess wrong. It will waste tokens. This is the fundamental tool selection problem — tool names are ambiguous, and short one-line descriptions don't give enough signal.

### The Solution

When developers write descriptions for each stage, the builder accumulates them automatically:

```typescript
const getUserInfo = flowChart('lookupByEmail', lookupFn, 'lookupByEmail', { description: 'search user table by email' })
  .addFunction('fetchProfile', fetchFn, 'fetchProfile', 'load profile from cache')
  .build();

// getUserInfo.description =
// "FlowChart: lookupByEmail
// Steps:
// 1. lookupByEmail — search user table by email
// 2. fetchProfile — load profile from cache"

const getUserDetails = flowChart('registerUser', registerFn, 'registerUser', { description: 'create user in DB if not exists' })
  .addFunction('getUser', getFn, 'getUser', 'fetch full user record with relations')
  .build();

// getUserDetails.description =
// "FlowChart: registerUser
// Steps:
// 1. registerUser — create user in DB if not exists
// 2. getUser — fetch full user record with relations"
```

Now the LLM sees *exactly* what each tool does internally. It knows `getUserInfo` does a lookup + cache read (safe, read-only), while `getUserDetails` creates a user + fetches with relations (has side effects). It picks correctly on the first try.

### Why This Matters for Footprint Specifically

Footprint's whole point is that flowcharts are tools — they get exposed to LLMs via tool-use APIs. The `chart.description` becomes the tool description. The better the description, the better the LLM's tool selection accuracy.

This is a compounding effect:
1. Developer writes a description for each stage (one line each)
2. Builder accumulates them into a full execution plan
3. Decider branches get listed: *"Decides between: approve, reject"*
4. Selector branches get listed: *"Selects from: email, sms, push"*
5. Subflow descriptions get nested and indented
6. Loop targets get noted: *"→ loops back to step 3"*

The result is a complete, structured tool description that gives the LLM enough signal to choose the right tool — not just the name, but the full internal reasoning chain. This is what raises tool selection accuracy from guesswork to precision.

### Per-Stage Descriptions

Stage descriptions are also stored individually in `chart.stageDescriptions` (Map<name, description>). This powers per-stage narrative generation — when the engine runs a stage, it can look up the developer's description and include it in the execution trace. The LLM reading the trace sees not just *what* happened, but *why* the developer intended it.

---

## Design Decisions — Each Traced Back to the Main Goal

| Decision | Why | How it serves the goal |
|---|---|---|
| Dual structure (StageNode + Spec) built in tandem | Runtime graph and visualization spec can never drift apart | Traces match the visualized structure exactly |
| Cursor-based chaining | Linear flows read left-to-right, just like the execution order | Graph shape mirrors how you think about the flow |
| Helper classes for branching (DeciderList, SelectorFnList) | Type system enforces valid branch structure | Can't build a broken graph — compile-time safety |
| stageMap auto-registration | Every function registered as it's added | Engine never encounters a stage with no function — silent failures impossible |
| stageMap collision detection | Same name + different fn reference = build error | Prevents subtle bugs where two different functions fight for the same stage name |
| `build()` seals the builder | After `build()` every builder door that changes the graph refuses (`FlowChartBuilder · _refuseIfSealed`); `build()` again, `toSpec()` and `toMermaid()` still work | No builder call can change a chart after it is built. The graph is not copied: each `build()` hands out the same `root` and `stageMap` by reference, and `toSpec()` returns the live spec object, so code that edits those objects directly still changes the chart |
| `toSpec()` excludes functions | Spec is JSON-safe — no closures, no fn references | Can be serialized, stored in a database, sent over the wire |
| Subflow prefix namespacing (`sf/name`) | Mounted subflow names can't collide with parent names | Nested subflows produce clean, unique stage names in the trace |
| `setDefault()` clones instead of adding a flag | Engine treats default like any other branch ID | No special-case logic in the engine — simpler traversal, fewer bugs |
| No `addSelector` (no-node variant) | Mirrors removal of `addDecider` — all routing creates a node | Every decision is a real stage in the trace — no invisible routing |
| `execute()` intentionally omitted | Belongs in the runner layer, not the builder | Running stays in the runner; `build()` only attaches its `makeRunnable` methods to the chart |
| Description auto-generated from stage descriptions | Every stage's description accumulates into a full execution plan | Becomes the LLM tool description — makes tool selection accurate, not guesswork |

---

## Dependency Graph

```
  FlowChartBuilder
  /       |       \
    DeciderList    SelectorFnList
  \       |       /
       types
  (StageNode, SerializedPipelineStructure, FlowChart, etc.)
```

Runtime imports outside the folder: `runner/RunnableChart` (`makeRunnable`, `chartToMermaid`), `attempt/`, `budget/`, `engine/graph/prefixNodeTree`, `ids/`, `reactive/`, `scope/`, `decide/`, `pause/`, `errors/`, `devMode` and `foottrace`; `types.ts` re-exports the value `ArrayMergeMode` from `engine/types`. The other engine imports are types only.

---

## Test Coverage

Four test tiers (plus feature files beside them) under `test/lib/builder/`:

| Tier | What it proves | Example |
|---|---|---|
| **unit/** | Individual method correctness | FlowChartBuilder.start() sets root and cursor |
| **scenario/** | Multi-step workflow correctness | linear chain → fork-join → decider branching → subflow mounting |
| **property/** | Invariants hold for random inputs (fast-check) | every node has a name, stageMap size = unique stage count |
| **boundary/** | Edge cases and extremes | 200-stage chain, 100 parallel children, 50-branch decider |

### Tested Capacity (Boundary Results)

These are tested and passing — not theoretical limits, but what the test suite proves works:

| What | Tested at | Detail |
|---|---|---|
| Linear chain length | **200** | 200 stages linked via next pointers, all reachable from root ✓ |
| Parallel children | **100** | 100 children under a single fork node ✓ |
| Decider branches | **50** | 50 branches under a single decider ✓ |
| Mounted subflows | **10** | 10 subflows mounted on a single parent ✓ |
| Spec serialization | **50** | 50-stage chain spec traversal matches node chain ✓ |
| Tree validity | **random inputs × 50 runs** | Property test: every node has a non-empty name ✓ |
| StageMap consistency | **random inputs × 50 runs** | Property test: stageMap.size equals unique stage count ✓ |
| Name collision detection | **random inputs × 30 runs** | Property test: duplicate name + different fn always throws ✓ |


## Explicit retries that reconcile an outside operation

**Rule:** declare a stable operation key and a reconciliation adapter before retrying a mutating operation with `addRetryLoop`. The helper uses the same retry decision table as a stage policy, through ordinary chart nodes. `attempts` includes the first pass. A reconciliation result of `applied` completes the workflow; only authoritative `none` allows another attempt. An invalid, failed or unknown reconciliation stops by default.

A `touches` name can use up to 128 UTF-16 code units. The lookup target appends `.reconcile` when it fits. For longer names the lookup keeps the full original name. Read `retryLoop.phase` to distinguish the operation from the lookup. The `reconciled` flag means the lookup callback started. Check `effect` to see what it established.

Each retry starts with the same operation key and a fresh outcome. Earlier failures remain in the attempt history. A lookup that confirms the original attempt succeeded keeps that attempt's error alongside `effect: 'applied'`, since the first reply still failed.

Here an in-memory adapter applies the operation, then loses its response. Its ledger proves the operation already happened, so the workflow finishes without sending again.

```typescript
import { flowChart, FlowChartExecutor } from 'footprintjs';

const applied = new Set<string>();
const chart = flowChart('Load order', () => undefined, 'load')
  .addRetryLoop('payment', {
    touches: 'demo-payments',
    idempotencyKey: ({ args }) => `order-${(args as { id: string }).id}`,
    retry: { attempts: 3, timeoutMs: 50 },
    attempt: (_scope, call) => {
      applied.add(call.idempotencyKey!);
      throw new Error('The response was lost');
    },
    reconcile: (_scope, call) => applied.has(call.idempotencyKey!) ? 'applied' : 'none',
  })
  .build();
void new FlowChartExecutor(chart).run({ input: { id: 'example-1' } });
```

Real adapters must pass the call signal to their provider and authoritatively establish `none`; an empty eventually consistent search is insufficient. The same key survives pause/resume. `wait: 'pause'` makes the retry wait checkpointable, and `onStop: 'continue'` lets the application route a stopped workflow explicitly.

The native call still records its own physical series, attempt and outcome. `AttemptRecord.retryLoop` links it to the logical pass, and the decider's `DecisionEvidence.retryLoop` records the post-reconciliation decision. A past timeout stays a timeout even after reconciliation proves `applied`.

Runnable example: [explicit reconciliation](../../../examples/runtime-features/retry/06-explicit-reconciliation.ts).

`effectDeclarations.ts` owns the unchanged retry/touches validation and spec mirrors moved whole from the oversized facade. Existing builder retry/effect tests cover both declaration orders. `namedDeclarations.ts` validates tags and attaches both kinds of names to the stage and its spec. The builder and advanced runtime nodes share the outside-input name validator. Detach builder admission inspects raw configuration and an own DATA driver descriptor without evaluating driver getters. Plain-data capture claims refuse before inputMapper. Ordinary own or inherited driver accessors retain their original stage-time read after inputMapper; the actual supplied driver is checked by spawn before scheduling. Business input stays opaque.
