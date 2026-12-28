/** Gives a test its own `document`, `matchMedia` and so on, and puts the old ones back after it. A getter stays a getter. */
export function globals(t, all) {
  for (const [name, own] of Object.entries(Object.getOwnPropertyDescriptors(all))) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { ...own, configurable: true });
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]));
  }
}
