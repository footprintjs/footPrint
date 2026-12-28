/**
 * Real paper and real metal need 3D. They come when the reader is near. Where there is no 3D, the drawing stays.
 * `make` builds the real thing, and `turn` hears whether it is the one to be seen now.
 */
export function near<T>(root: HTMLElement, canvas: HTMLCanvasElement, make: () => Promise<T>, turn: (real: T | undefined) => void): void {
  new IntersectionObserver(async (entries, watch) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    watch.disconnect();
    try {
      const real = await make();
      const show = (is: boolean) => { root.classList.toggle('is-real', is); turn(is ? real : undefined); };
      canvas.addEventListener('webglcontextlost', () => show(false));
      canvas.addEventListener('webglcontextrestored', () => show(true));
      show(true);
    } catch (error) {
      if (import.meta.env.DEV) console.error(error);
    }
  }, { rootMargin: '200% 0px' }).observe(root);
}
