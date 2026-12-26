/** Turns the algorithm into the app and back. It does so once by itself, when a reader comes to it; then the reader has the switch. */
export function switches(root: HTMLElement): void {
  const group = root.querySelector<HTMLElement>('[data-switch]')!;
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('[data-to]')];
  const show = (what: string) => {
    root.dataset['asIs'] = what;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset['to'] === what));
  };
  /** From now on a change moves (as-is.css). */
  const moves = () => { root.dataset['moves'] = ''; };
  group.hidden = false;
  const own = new AbortController();
  for (const button of buttons) button.addEventListener('click', () => { own.abort(); moves(); show(button.dataset['to']!); });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  show('plan');
  const eye = new IntersectionObserver(([seen]) => {
    if (!seen!.isIntersecting) return;
    eye.disconnect();
    setTimeout(() => { if (own.signal.aborted) return; moves(); show('app'); }, 1500);
  }, { threshold: 0.5 });
  eye.observe(group);
  own.signal.addEventListener('abort', () => eye.disconnect());
}
