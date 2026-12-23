# first

A library that has every shape once. The pages made from it are in `expected.md`.

## Functions

<div class="ref-names ref-function">

- [`attempt()`](/first/functions/attempt/) Tries it until it works.
- [`isPolicy()`](/first/functions/isPolicy/)
- [`make()`](/first/functions/make/) Returns `Runner`.
- [`mustBe()`](/first/functions/mustBe/) Stops when it is not one.
- [`read()`](/first/functions/read/) One text.
- [`runner()`](/first/functions/runner/) Another thing than `Runner`.
- [`takes()`](/first/functions/takes/)

</div>

## Classes

<div class="ref-names ref-class">

- [`Base`](/first/classes/Base/) Runs things.
- [`Runner`](/first/classes/Runner/) Runs things by a `Policy`.
- [`Shown`](/first/classes/Shown/)

</div>

## Types

<div class="ref-names ref-type">

- [`Both`](/first/types/Both/) Two ways to call it.
- [`Closable`](/first/interfaces/Closable/) A thing that can be closed.
- [`Counts`](/first/types/Counts/)
- [`Handler`](/first/types/Handler/)
- [`Loose`](/first/types/Loose/)
- [`Maker`](/first/types/Maker/) What can be made with `new`.
- [`Mixed`](/first/types/Mixed/)
- [`Odd`](/first/types/Odd/) Not a type of the JavaScript of TypeDoc: `Map<string>` &amp; more.
- [`Outcome`](/first/enums/Outcome/) How it went.
- [`Outside`](/first/types/Outside/) The code has another name for it inside.
- [`Pair`](/first/types/Pair/)
- [`Parts`](/first/types/Parts/)
- [`Policy`](/first/interfaces/Policy/) The rules of a try.
- [`Schema`](/first/interfaces/Schema/) What JSON can say about a value.
- [`Whole`](/first/types/Whole/)

</div>

## Values

<div class="ref-names ref-value">

- [`LIMIT`](/first/variables/LIMIT/)
- [`words`](/first/variables/words/) The words.

</div>

---

# second

The door beside it.

## Functions

<div class="ref-names ref-function">

- [`runner()`](/first/functions/runner/) Another thing than `Runner`. Its home is `first`.

</div>

## Classes

<div class="ref-names ref-class">

- [`Engine`](/first/classes/Runner/) Runs things by a `Policy`. Its home is `first`, where its name is `Runner`.

</div>

## Types

<div class="ref-names ref-type">

- [`Policy`](/first/interfaces/Policy/) The rules of a try. Its home is `first`.

</div>

## Values

<div class="ref-names ref-value">

- [`defaults`](/second/variables/defaults/) It takes what another door has.

</div>

---

# Outcome

Type from `first`

How it went.

```ts
import { Outcome } from 'first';
```

## Values

### `Failed`

`'failed'`

### `Ok`

`'ok'`

It worked.

In the code: [first.ts](/code/first.ts)

---

# Base

Class from `first`

Runs things.

```ts
import { Base } from 'first';
```

## Definition

```ts
abstract class Base
```

## Constructor

### `new Base()`

```ts
new Base(): Base
```

## Methods

### `run()`

```ts
run(): string
```

Runs one.

### `stop()`

```ts
abstract stop(): void
```

Each one stops in its own way.

In the code: [first.ts](/code/first.ts)

---

# Runner

Class from `first`

Runs things by a [`Policy`](/first/interfaces/Policy/).

```ts
import { Runner } from 'first';
```

Also from [`second`](/second/), where its name is `Engine`.

It keeps nothing between two runs.

## Example

```ts
new Runner({ times: 2, report: {} }).run();
```

## Definition

```ts
class Runner<T extends string = string>
  extends Base
  implements Closable
```

- `T`: `string` (type parameter). What a run gives.

## Constructor

### `new Runner()`

```ts
new Runner<T extends string = string>(
  policy: Policy,
  first?: T,
): Runner<T>
```

- `T`: `string` (type parameter). What a run gives.
- `policy`: `Policy`. The rules.

## Methods

### `close()`

```ts
close(): void
```

### `start()`

```ts
start(): number
```

**Deprecated:** Use [`Base.run`](/first/classes/Base/#run).

**Throws:** When it is closed.

### `stop()`

```ts
stop(): void
```

Each one stops in its own way.

### `forTest()`

```ts
static forTest(policy?: Policy): Runner
```

Makes one for a test.

## Properties

### `note`

`string` (optional)

### `policy`

`Policy` (read only)

### `state`

`'idle' | 'running'` (starts as `'idle'`)

Where it is now.

### `count`

`number` (static, starts as `0`)

How many there are.

### `left`

`number` (read only)

How many are left.

### `speed`

`number` (write only)

From 1 to 10.

## Inherited

From [`Base`](/first/classes/Base/): [`run`](/first/classes/Base/#run).

Not the same: the function [`runner()`](/first/functions/runner/).

In the code: [first.ts](/code/first.ts)

---

# Shown

Class from `first`

```ts
import { Shown } from 'first';
```

## Definition

```ts
class Shown extends Hidden
```

## Constructor

### `new Shown()`

```ts
new Shown(): Shown
```

## Properties

### `kept`

`boolean` (starts as `true`)

From a class that no door hands out.

In the code: [first.ts](/code/first.ts)

---

# Closable

Type from `first`

A thing that can be closed.

```ts
import type { Closable } from 'first';
```

## Methods

### `close()`

```ts
close(): void
```

In the code: [first.ts](/code/first.ts)

---

# Policy

Type from `first`

The rules of a try.

```ts
import type { Policy } from 'first';
```

Also from [`second`](/second/).

## Methods

### `before()`

```ts
before?(attempt: number): boolean
```

Asked before each try.

## Properties

### `max-wait`

`number` (optional)

A quoted name.

### `report`

`{ onError?: (error: Error) => void }`

- `report.onError`: `(error: Error) => void` (optional). Told of each error.

### `times`

`number` (read only)

At least 1.

### `wait`

`number` (optional, default `100`)

How long to wait, in ms.

**See also:** [`Policy.times`](/first/interfaces/Policy/#times)

In the code: [first.ts](/code/first.ts)

---

# Schema

Type from `first`

What JSON can say about a value.

```ts
import type { Schema } from 'first';
```

## Definition

```ts
interface Schema
```

It may have other properties too:

```ts
[key: string]: unknown
```

Whatever else the standard has.

## Properties

### `type`

`string` (optional)

In the code: [first.ts](/code/first.ts)

---

# Both

Type from `first`

Two ways to call it.

```ts
import type { Both } from 'first';
```

## Definition

```ts
type Both = {
  (one: string): string;
  (one: number, two: number): number;
}
```

## Parameters

- `one`: `string` or `number`
- `two`: `number` (optional)

## Returns

`string` or `number`

In the code: [first.ts](/code/first.ts)

---

# Counts

Type from `first`

```ts
import type { Counts } from 'first';
```

## Definition

```ts
type Counts = { [name: string]: number; total: number }[]
```

In the code: [first.ts](/code/first.ts)

---

# Handler

Type from `first`

```ts
import type { Handler } from 'first';
```

## Definition

```ts
type Handler = (error: Error, again: () => void) =>
  | void
  | Promise<void>
```

## Parameters

- `error`: `Error`
- `again`: `() => void`

## Returns

`void | Promise<void>`

In the code: [first.ts](/code/first.ts)

---

# Loose

Type from `first`

```ts
import type { Loose } from 'first';
```

## Definition

```ts
type Loose = [
  (string | undefined) extends unknown ? 1 : 2,
  (() => void)[],
  keyof (Policy | Schema),
]
```

In the code: [first.ts](/code/first.ts)

---

# Maker

Type from `first`

What can be made with `new`.

```ts
import type { Maker } from 'first';
```

## Definition

```ts
type Maker<in out T extends object>
new (policy: Policy): T
```

## Parameters

- `policy`: `Policy`

## Returns

`T`

## Properties

### `label`

`string` (read only)

In the code: [first.ts](/code/first.ts)

---

# Mixed

Type from `first`

```ts
import type { Mixed } from 'first';
```

## Definition

```ts
type Mixed =
  | (string | -1n | 'it\'s')[]
  | typeof words
  | Policy['report']
  | Promise<Record<string, { a: 1 }>>
```

In the code: [first.ts](/code/first.ts)

---

# Odd

Type from `first`

Not a type of the JavaScript of TypeDoc: `Map<string>` &amp; more. It has <b>no</b> style.

**A title of its own**

```ts
import type { Odd } from 'first';
```

**Beta.**

**Since:** 2.0

## Definition

```ts
type Odd = string
```

In the code: [first.ts](/code/first.ts)

---

# Outside

Type from `first`

The code has another name for it inside.

```ts
import type { Outside } from 'first';
```

## Properties

### `a`

`Policy`

In the code: [first.ts](/code/first.ts)

---

# Pair

Type from `first`

```ts
import type { Pair } from 'first';
```

## Definition

```ts
type Pair = readonly [
  first: string,
  second?: number,
  rest: bigint[],
]
```

In the code: [first.ts](/code/first.ts)

---

# Parts

Type from `first`

```ts
import type { Parts } from 'first';
```

## Definition

```ts
type Parts<T> = T extends (infer One extends string)[]
  ? One
  : T extends { a: infer A } ? A | null : never
```

In the code: [first.ts](/code/first.ts)

---

# Whole

Type from `first`

```ts
import type { Whole } from 'first';
```

## Definition

```ts
type Whole<T> = {
  -readonly [K in keyof T as `get-${string
    & K}`]-?: () => T[K];
}
```

In the code: [first.ts](/code/first.ts)

---

# LIMIT

Value from `first`

```ts
import { LIMIT } from 'first';
```

## Definition

```ts
const LIMIT: 10
```

In the code: [first.ts](/code/first.ts)

---

# words

Value from `first`

The words.

```ts
import { words } from 'first';
```

## Properties

### `add`

`(a: number, b: number) => number` (read only)

Adds two.

### `hello`

`'hello'` (read only)

Said first.

In the code: [first.ts](/code/first.ts)

---

# attempt()

Function from `first`

Tries it until it works.

```ts
import { attempt } from 'first';
```

## Definition

```ts
attempt<const T>(
  job: (signal: AbortSignal) => Promise<T>,
  options?: { times?: number; readonly wait: number },
  ...rest: string[],
): Promise<T>
```

## Parameters

- `job`: `(signal: AbortSignal) => Promise<T>`. What to try.
- `options`: `{ times?: number; readonly wait: number }` (optional). How to try.
- `options.times`: `number` (optional). How often.
- `options.wait`: `number` (read only). Between two tries.
- `...rest`: `string[]`

## Returns

`Promise<T>`

What the job gave.

In the code: [first.ts](/code/first.ts)

---

# isPolicy()

Function from `first`

```ts
import { isPolicy } from 'first';
```

## Definition

```ts
isPolicy(value: unknown): value is Policy
```

## Parameters

- `value`: `unknown`

## Returns

`value is Policy`

In the code: [first.ts](/code/first.ts)

---

# make()

Function from `first`

```ts
import { make } from 'first';
```

## Definition

```ts
make(policy: Policy): Runner
```

## Parameters

- `policy`: `Policy`

## Returns

`Runner`

In the code: [first.ts](/code/first.ts)

---

# mustBe()

Function from `first`

Stops when it is not one.

```ts
import { mustBe } from 'first';
```

## Definition

```ts
mustBe(value: unknown): asserts value is Policy
```

## Parameters

- `value`: `unknown`

## Returns

`asserts value is Policy`

In the code: [first.ts](/code/first.ts)

---

# read()

Function from `first`

**1.** One text.

**2.** All texts.

```ts
import { read } from 'first';
```

## Definition

```ts
read(path: string): string
read(paths: readonly string[], limit?: number): string[]
```

## Parameters

- `path`: `string` (optional)
- `paths`: `readonly string[]` (optional)
- `limit`: `number` (optional)

## Returns

`string` or `string[]`

In the code: [first.ts](/code/first.ts)

---

# runner()

Function from `first`

Another thing than [`Runner`](/first/classes/Runner/).

```ts
import { runner } from 'first';
```

Also from [`second`](/second/).

## Definition

```ts
runner(): Runner
```

## Returns

`Runner`

Not the same: the class [`Runner`](/first/classes/Runner/).

In the code: [first.ts](/code/first.ts)

---

# takes()

Function from `first`

```ts
import { takes } from 'first';
```

## Definition

```ts
takes(one: Outside, times?: number): void
```

## Parameters

- `one`: `Outside`
- `times`: `number` (optional, default `3`)

In the code: [first.ts](/code/first.ts)

---

# defaults

Value from `second`

It takes what another door has.

```ts
import { defaults } from 'second';
```

## Definition

```ts
const defaults: Partial<Policy>
```

In the code: [second.ts](/code/second.ts)
