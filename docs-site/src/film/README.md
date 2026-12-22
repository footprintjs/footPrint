# The two films

The pictures below the home page film, and those of the Features page, have [notes of their own](../motion/README.md).

The home page plays a timed film (`../flow-first`): the old way and its problem, then one flowchart, from the idea to
the live app and back. How it works plays one that moves as you scroll (`../how-it-works`). Both draw one small order
chart (`../order`), and both share the parts in this folder.

| Folder | What it holds |
|---|---|
| `../order/order.ts` | The chart. The site shows this file as the code sample. |
| `../order/record.ts` | Runs the chart with footprintjs and asks the library's own readers about it. |
| `../flow-first/fixed.ts` | The same chart after the fix in the home page film. A test checks that one sign is different. |
| `../flow-first/script.ts`, `../how-it-works/script.ts` | The words and the timing. |
| `../flow-first/plan.ts` | Where everything in the home page film stands, and when. Numbers only, no 3D. |
| `../flow-first/cast.ts` | What its two people do, where they stand, and when they speak. Numbers only. |
| `../flow-first/worlds.ts` | The place each part of it is in: sky, light and lines. Each part has its own. |
| `../flow-first/scene/`, `../how-it-works/scene/` | What is drawn, with three.js. One file for each part. |
| `../how-it-works/live.ts`, `view.ts` | The basket below the film. It runs the library in the reader's browser. |
| `look.ts`, `paper.ts`, `math.ts` | Colours, shapes, text, the table, easing. |

## Rules

- **A value on screen comes from a run.** The site build records it, and the words are filled in from it. The home
  page film has two runs: the order before the fix, and the same order after it.
- **The old way in the home page film is invented**, because it shows code without a flow: the sheets of code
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
  walk back stops at the fork. The films call all of it together "the record".
- **`agrees()` stops the build** when a run no longer does what a film shows. Change the film, not the check.
- **A frame depends only on its time.** `draw(t)` gives the same picture in any order, so stops, scrolling
  back and screenshots all work. `film-scene.test.mjs` plays both films without a screen to check this, and that
  everything in them is seen at some moment.
- **The picture makes room for the words, and stays in the window.** The style sheet says where the words stand. On a
  narrow or tall screen they stand above the picture of the home page film (`--above`). `../flow-first/play.ts` then
  tells the camera (`../flow-first/scene/eye.ts`) where they end, and the picture begins below them. It never goes
  down more than 15% of the height. Longer words, or bigger letters, lie on its upper part instead.
  `film-eye.test.mjs` checks this.
- **Look at it with its real letters.** The site loads Inter from Google Fonts. A test browser that is cut off from the
  network shows narrower letters, and then the lines break in other places than on the real site.
- **The words work alone.** Without scripts or 3D both films are a plain list. With reduced motion, How it
  works is that list, and the home page film waits on a still picture.
- **Other pages must not get heavier.** See "Links and size" in `../../checks/README.md`.

To look at one moment of the home page film, run this in the browser console (seconds):

```js
document.querySelector('[data-flow-first]').dispatchEvent(new CustomEvent('film:to', { detail: 44 }));
```

Checks: `node --test checks/film*.test.mjs` and `../node_modules/.bin/tsc -p tsconfig.film.json`, from `docs-site`.
