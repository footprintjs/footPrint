# The two films

The home page begins with a film of paper that the reader scrolls (`../pop-up`): a drawing, what becomes of it when it is
only turned into code, and the same drawing as the app that runs. How it works has a film of its own (`../how-it-works`):
one run of the same small order chart (`../order`), from the drawing to "why?". The pictures below the films have
[notes of their own](../motion/README.md), and so has [the flight](../flight/README.md) on the home page.

| Folder | What it holds |
|---|---|
| `../order/order.ts` | The chart. The site shows this file as the code sample. |
| `../order/record.ts` | Runs the chart with footprintjs and asks the library's own readers about it. |
| `../order/fixed.ts` | The same chart after the fix in the film. A test checks that one sign is different. |
| `../pop-up/` | The film of the home page ([its notes](../pop-up/README.md)). |
| `../how-it-works/script.ts`, `scroll.ts`, `scene/`, `film.css` | The words and the timing of How it works, how scrolling moves it, what is drawn, and its style. |
| `../how-it-works/Live.astro`, `live.ts`, `view.ts` | The basket below that film. It runs the library in the reader's browser. |
| `math.ts`, `things.ts`, `foot.ts` | What both films need: easing, things in 3D and words printed on them, a footprint. |
| `Live.astro`, `place.ts` | Whether a film can play here at all, and how a reader keeps the place when the phone is turned. |

## Rules

- **A value on screen comes from a run.** The site build records it, and the words are filled in from it. The film
  of the home page has two runs: the order before the fix, and the same order after it. How it works has one.
- **What did not happen in a run is drawn, and the film says so** ("A drawn example"): that AI turns the drawing into
  code, how that code lies about, and that AI brings the code for each box. "From a recorded run" stands where the values
  are real.
- **No number for time or tokens.** In the one measurement we made, on a small program, the agent that had only the code
  and the logs solved every task (`bench/agent-debug`), and it did not show a saving in tokens either. So neither film
  says that anything is saved.
- **Say who keeps what.** The commit log has what each step wrote. What it read is in the snapshot's execution
  tree. The rule a fork followed is kept only by a listener, here `controlDepRecorder()`, and without it the
  walk back stops at the step after the fork.
- **`agrees()` stops the build** when a run no longer does what a film shows. Change the film, not the check.
- **A frame depends only on its time.** `draw(t)` gives the same picture in any order, so stops, scrolling
  back and screenshots all work. `film-scene.test.mjs` plays both films without a screen to check this, and that
  everything in them is seen at some moment.
- **Look at it with its real letters.** The site loads Inter from Google Fonts. A test browser that is cut off from the
  network shows other letters, and then the lines break in other places than on the real site.
- **The words work alone.** Without scripts or 3D both films are a plain list. With reduced motion, How it works is that
  list, and the film of the home page shows one still picture for each part.
- **Other pages must not get heavier.** See "Links and size" in `../../checks/README.md`.

Checks: `node --test checks/film*.test.mjs checks/pop-up*.test.mjs` and `../node_modules/.bin/tsc -p tsconfig.pages.json`,
from `docs-site`.
