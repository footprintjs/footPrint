# The two films

The home page plays a timed film (`../flow-first`): the old way and its problem, then one flowchart, from the idea to
the live app and back. How it works has a film that the reader scrolls (`../how-it-works`): one run of the same small
order chart (`../order`), from the drawing to "why?". The pictures below the films have
[notes of their own](../motion/README.md).

| Folder | What it holds |
|---|---|
| `../order/order.ts` | The chart. The site shows this file as the code sample. |
| `../order/record.ts` | Runs the chart with footprintjs and asks the library's own readers about it. |
| `../order/fixed.ts` | The same chart after the fix in the film. A test checks that one sign is different. |
| `../flow-first/script.ts` | The words and the timing. |
| `../flow-first/plan.ts` | Where everything in the film stands, and when. Numbers only, no 3D. |
| `../flow-first/cast.ts` | What its two people do, where they stand, and when they speak. Numbers only. |
| `../flow-first/worlds.ts` | The place each part of it is in: sky, light and lines. Each part has its own. |
| `../flow-first/scene/` | What is drawn, with three.js. One file for each part. |
| `../how-it-works/script.ts`, `scroll.ts`, `scene/` | The words and the timing of How it works, how scrolling moves it, and what is drawn. |
| `../how-it-works/Live.astro`, `live.ts`, `view.ts` | The basket below that film. It runs the library in the reader's browser. |
| `look.ts`, `paper.ts`, `math.ts` | Colours, shapes, text, the table, easing. |

## Rules

- **A value on screen comes from a run.** The site build records it, and the words are filled in from it. The film
  of the home page has two runs: the order before the fix, and the same order after it. How it works has one.
- **The old way in the film of the home page is invented**, because it shows code without a flow: the sheets of code
  (`FILES`), the log lines (`LOGS`), what the helper reads (`LOOKS`) and the flow it builds in its head (`NODES`), all
  in `../flow-first/plan.ts`. The film says "example code" beside them. That the helper finds no answer is invented as
  well. In the one measurement we made, on a small program, the agent that had only the code and the logs solved every
  task (`bench/agent-debug`).
- **The two people are invented too**, and what they say is in `../flow-first/scene/talk.ts`. The total and the days in
  it come from the runs.
- **The piles are an example, and the film says so.** They hold what the helper reads in the film. That measurement
  did not show a saving in tokens either, so the film gives no number.
- **Say who keeps what.** The commit log has what each step wrote. What it read is in the snapshot's execution
  tree. The rule a fork followed is kept only by a listener, here `controlDepRecorder()`, and without it the
  walk back stops at the step after the fork.
- **`agrees()` stops the build** when a run no longer does what a film shows. Change the film, not the check.
- **A frame depends only on its time.** `draw(t)` gives the same picture in any order, so stops, scrolling
  back and screenshots all work. `film-scene.test.mjs` plays both films without a screen to check this, and that
  everything in them is seen at some moment.
- **The picture makes room for the words, and stays in the window.** The style sheet says where the words stand. On a
  narrow or tall screen they stand above the picture (`--above`). `../flow-first/play.ts` then
  tells the camera (`../flow-first/scene/eye.ts`) where they end, and the picture begins below them. It never goes
  down more than 15% of the height. Longer words, or bigger letters, lie on its upper part instead.
  `film-eye.test.mjs` checks this.
- **Look at it with its real letters.** The site loads Inter from Google Fonts. A test browser that is cut off from the
  network shows narrower letters, and then the lines break in other places than on the real site.
- **The words work alone.** Without scripts or 3D both films are a plain list. With reduced motion, How it
  works is that list, and the film of the home page waits on a still picture.
- **Other pages must not get heavier.** See "Links and size" in `../../checks/README.md`.

To look at one moment of the film, run this in the browser console (seconds):

```js
document.querySelector('[data-flow-first]').dispatchEvent(new CustomEvent('film:to', { detail: 44 }));
```

Checks: `node --test checks/film*.test.mjs` and `../node_modules/.bin/tsc -p tsconfig.pages.json`, from `docs-site`.
