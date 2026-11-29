# Start

Creates this arm's subject executor and starts it with the factory-owned run
arguments. The context's identity guard refuses reuse across arms or fresh
resume legs. Native/factory errors escape unchanged. Tests beside this stage
cover isolation and original errors; subject mutation is never intercepted.
