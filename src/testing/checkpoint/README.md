# Detached checkpoint admission — local Step 1 candidate

This leaf is for the optional testing kit, not the native executor. It accepts
ordinary detached JSON data, copies own enumerable data descriptors and refuses
accessors without evaluating them. It never calls `toJSON`. Dates, functions,
undefined, non-finite numbers, symbols, sparse arrays, foreign prototypes and
cycles get the named `checkpoint-not-plain-data` result. Repeated references are
copied as detached values; prototype-shaped keys remain ordinary own data.

This is deliberately narrower than native trusted checkpoints. A foreign
Proxy can run its own reflection traps; this is not a sandbox for arbitrary
host objects. Ordinary getter bodies are never called. Plain records with missing or unknown-format fields also pass the data boundary;
that is not a valid-checkpoint claim. Native format/version,
chart-address and resume semantics remain native checks. After admission,
`resumeDetachedCheckpoint` makes exactly one native call, passes the original
answer, and preserves its result or original rejection. No retry or timer.

`admit.test.mjs` checks data admission and detachment; `resume.test.mjs` checks
the adapter boundary with a small port double. Those tests **do not prove real
native resume**. Actual native resume and named saved queries have separate integration tests.
The optional public testing entry composes this leaf; no native engine file changes.
