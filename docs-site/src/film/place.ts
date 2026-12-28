/**
 * A reader who turns the phone stays at the line they were reading. The page gets another length then, and a browser
 * may only keep the distance to its top. A story in 3D that is as long as 15 windows makes the difference very large:
 * the reader would land in another part of the page. The front page of the family began with the same file.
 */

/**
 * `bar` stays at the top of the window, and people read below it. `lines` is all that can be read, in the order of the
 * page. A line can be a whole story: then `stageOf` gives the stage that stands still in the window while it goes by.
 */
export function keepPlace(bar: Element, lines: Iterable<Element>, stageOf: (line: Element) => HTMLElement | null | undefined): void {
  /**
   * As high as the window while a phone shows its address bar, and as wide as it is with its scroll bar. Who only hides
   * the address bar does not turn the phone, and an open search that takes the scroll bar away does not either.
   */
  const pane = document.body.appendChild(document.createElement('i'));
  pane.style.cssText = 'position: fixed; top: 0; width: 100vw; height: 100vh; height: 100svh; visibility: hidden';
  const size = () => `${pane.offsetWidth} ${pane.offsetHeight}`;
  /** Where the page can be read from, in pixels from the top of the window. Right after a turn Safari can say that the bar is far below its place. */
  const edge = () => { const { bottom, height } = bar.getBoundingClientRect(); return Math.max(0, Math.min(bottom, height)); };
  /** How far the page goes until a line is over, in pixels. A story is over when its end and the end of its stage meet. */
  const way = (line: Element, height: number) => {
    const still = stageOf(line);
    // right after a turn the stage may still leave room for the bar as it was. Where it ends in the window does not depend on that
    return still ? height - (parseFloat(getComputedStyle(still).top) + still.offsetHeight - edge()) : height;
  };
  /** The first line that can be seen: which part of its way it has gone, or how many pixels it is below the edge. */
  let place: { readonly line: Element; readonly gone: number; readonly below: number } | undefined;
  /** Where the page has gone by itself. Until the reader scrolls, the place stays the same: who turns back is where they were. */
  let went: number | undefined;
  const take = () => {
    const at = edge();
    place = went = undefined;
    if (scrollY < 1) return; // the top of the page stays the top
    for (const line of lines) {
      const { top, bottom, height } = line.getBoundingClientRect();
      if (bottom <= at) continue; // it is over, or hidden: then its end is at 0
      if (place && !place.line.contains(line)) return; // of two lines inside each other it is the inner one
      place = { line, gone: Math.max(0, at - top) / way(line, height), below: Math.max(0, top - at) };
      if (stageOf(line)) return; // its words stand still while it goes by
    }
  };
  const back = () => {
    if (!place) return;
    const { top, height } = place.line.getBoundingClientRect();
    scrollBy({ top: top + way(place.line, height) * place.gone - place.below - edge(), behavior: 'instant' });
    went = scrollY;
  };
  let before = size();
  const follow = () => {
    const now = size();
    if (now !== before) back();
    else if (went === undefined || Math.abs(scrollY - went) > 1) take();
    before = now;
  };
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
  new ResizeObserver(follow).observe(pane); // Safari can have the new height a little later, and does not tell
  follow(); // a browser may have put the reader here, after a reload or on the way back
}
