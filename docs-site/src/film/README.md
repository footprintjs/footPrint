# The two films

The home page plays a timed film (`../north-star`). How it works plays one that moves as you scroll
(`../how-it-works`). Both draw one small order chart (`../order`), and both share the parts in this folder.

| Folder | What it holds |
|---|---|
| `../order/order.ts` | The chart. The site shows this file as the code sample. |
| `../order/record.ts` | Runs the chart with footprintjs and asks the library's own readers about it. |
| `../north-star/script.ts`, `../how-it-works/script.ts` | The words and the timing. |
| `../north-star/plan.ts` | Where everything in the home page film stands, and when. Numbers only, no 3D. |
| `../north-star/scene/`, `../how-it-works/scene/` | What is drawn, with three.js. One file for each part. |
| `../how-it-works/live.ts`, `view.ts` | The basket below the film. It runs the library in the reader's browser. |
| `look.ts`, `paper.ts`, `math.ts` | Colours, shapes, text, the table, easing. |

## Rules

- **A value on screen comes from a run.** The site build records it, and the words are filled in from it. Only the
  start of the home page film is invented, because it shows code without a flow: the sheets of code (`FILES`), the
  log lines (`LOGS`) and the flow the helper builds in its head (`NODES`), all in `../north-star/plan.ts`. The film
  says "example code" beside them.
- **The film does not say that AI needs fewer tokens.** We measured it once and the saving was not shown
  (`bench/agent-debug`). The film shows why there is less to put together, and gives no number.
- **Say who keeps what.** The commit log has what each step wrote. What it read is in the snapshot's execution
  tree. The rule a fork followed is kept only by a listener, here `controlDepRecorder()`, and without it the
  walk back stops at the fork. The films call all of it together "the record".
- **`agrees()` stops the build** when a run no longer does what a film shows. Change the film, not the check.
- **A frame depends only on its time.** `draw(t)` gives the same picture in any order, so stops, scrolling
  back and screenshots all work.
- **The words work alone.** Without scripts or 3D both films are a plain list. With reduced motion, How it
  works is that list, and the home page film waits on a still picture.
- **Other pages must not get heavier.** See "Links and size" in `../../checks/README.md`.

To look at one moment of the home page film, run this in the browser console (seconds):

```js
document.querySelector('[data-north]').dispatchEvent(new CustomEvent('film:to', { detail: 45 }));
```

Checks: `node --test checks/film.test.mjs` and `../node_modules/.bin/tsc -p tsconfig.film.json`, from `docs-site`.
