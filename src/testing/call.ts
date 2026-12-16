/** Invoke a caller port without lending it a kit-owned receiver. Explicit binds remain native. */
export function callPort<Args extends unknown[], Result>(port: (...args: Args) => Result, ...args: Args): Result {
  return port(...args);
}
