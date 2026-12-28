# The pop-up film of the home page

A flowchart on yellow paper stands up like a pop-up book, an order walks through it, and its footprints lead back from the
answer to the cause. It goes on as far as the reader scrolls, in both directions. The rules for both films are in
[their notes](../film/README.md).

| File | Its one job |
|---|---|
| `script.ts` | The words of each part, when things happen, and where the page stops for a part. |
| `plan.ts` | Where everything stands, and who is where at a moment. Numbers only, no 3D. |
| `runs.ts` | The two recorded runs, and `agrees()`, which stops the build when they say something else. |
| `worlds.ts` | What is behind the sheet at a moment, and whether the words are dark on it. |
| `PopUp.astro`, `Film.astro`, `pop-up.css` | The part of the page: its words, its road with a box for each part, and its style. |
| `start.ts`, `play.ts` | Starts it, and plays it: the scroll, the buttons, and rest when nobody moves. |
| `scene/` | What is drawn, with three.js. One file for each thing; `story.ts` puts them together, and `stage.ts` shows them. |
| `scene/shots.ts`, `eye.ts` | What the camera sees in each part, and the camera itself. |

## Rules

- **Seen from high above, the whole chart is the logo.** The steps stand where the logo has its line, and `plan.ts` takes
  the places from it. Move one, and the last picture is wrong.
- **The picture makes room for the words.** The style sheet says where they stand: above the picture on a narrow or tall
  screen, beside it on a wide one (`--beside`). `play.ts` tells the camera which part is left free, and the camera always
  sees all of a shot in it. `film-eye.test.mjs` checks this.
- **The words follow the light.** `worlds.ts` makes them dark as soon as the sky behind them is bright enough, not at a
  certain time. `pop-up.test.mjs` asks for enough contrast at every moment at which words are there.
- **Boxes are plain paper with a line around them**, as in the drawing, until their code falls into them.

To look at one moment, run this in the browser console (0 to 15.6, a whole number for about each part):

```js
document.querySelector('[data-pop-up]').dispatchEvent(new CustomEvent('film:to', { detail: 9 }));
```
