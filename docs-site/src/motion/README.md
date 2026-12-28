# The moving pictures

The home page and How it works, below their films, and the Features page show flows as small worlds seen from above. Each picture is drawn as SVG when the site
is built, from a run that was recorded in that build. The page gets the drawing and a list of
numbers, and a small player sets the looks from these numbers. There is no animation library.

| Folder | What it holds |
|---|---|
| `track.ts` | What one thing does over time. Pure numbers, so a test can ask for any moment. |
| `iso.ts`, `person.ts` | The world: blocks, ways, signs, people. `Scene.walk()` lets the run fly, and says when it is where. `Scene.back()` lets somebody walk back from a value on foot, in green. |
| `plane.ts`, `floor.ts`, `note.ts` | The paper plane that is the run and how it flies, the shadow under a block, and a sheet with lines that are written one by one. |
| `frames.ts` | `Sheet`: all that moves in one part of a page, the words around the picture too. Each thing has a number (`data-m`). |
| `play.ts` | The player. A picture plays while it is in the window, and only what changes just now is touched. |
| `View.astro`, `Shared.astro`, `Pause.astro`, `LitCode.astro` | A picture on the page, what all pictures share, the button that stops them, and code that lights up while it works. |
| `../shapes/` | Every kind of flow has a file for its picture. The home page shows seven of them (`HOME`), Features all. |
| `../kinds/` | The names and words of all kinds, the charts that run (`charts.ts`), and what the record says about them (`said.ts`). |
| `../kinds/tape.ts`, `clock.ts` | Runs a chart and keeps what its recorders heard. The clock is ours, the order of things is the library's. |
| `../flight/` | The run half of the site: the flight with four recorders that the reader's thumb moves, and who waits for a slow recorder, from the run in `../recorders/race.ts` ([its notes](../flight/README.md)). |
| `../turns/` | When a recorder in the queue gets its turn: one runway for all that is ready (How it works). |
| `../first/`, `../home/` | The first flow, the end of the page, and the parts of the home page. |

## Rules

- **A value on screen comes from a run**, and so does the order of what happens. `sure()` stops the build when a run no
  longer does what its picture shows. Change the picture, not the check. The time a step takes is ours, and the page
  says so where it matters.
- **The code on the page is the code that ran.** `region()` of `../model/region.ts` cuts it out of the source file between two marks.
- **An example never looks at the real time and shares nothing with another run.** Astro makes the parts of a page at the
  same time, on a computer that may be slow. Wait with `wait()` of `../kinds/clock.ts`, and make counters inside the
  function that builds the chart. `pages.test.mjs` makes everything one by one and all at once, and compares.
- **A frame depends only on its time.** A `Track` is asked for a moment. It has no state, so a picture can start, stop
  and stand still anywhere.
- **The page is complete before anything moves.** Each part has a still moment that tells its story (`still`). It is what
  readers see without scripts, and when they have asked for less motion.
- **The run is a paper plane**, in every picture, film and menu. It leaves one footprint on each step where it stayed, because
  footprints are the record. Who walks back from a value goes on foot.
- **Every kind of flow has its own colours** (`../shapes/worlds.ts`), so the eye finds it at once. On the home
  page the whole tile is a link to that kind on the Features page.
- **No rule may depend on which style sheet comes first.** Astro puts sheets that several pages use into files of their
  own, and a new page can change the order in which all pages load them. When two sheets say something about the same
  thing, the rule that must win has one class more.
- **A part has class names of its own.** The cards of the film have the names of its chapters as classes (`start`,
  `title`), so a rule for one of these would change the film. `pictures.test.mjs` checks the names.
- **Look at it with its real letters**, as the film's notes say (`../film/README.md`).
- **What rests costs nothing.** In each frame a browser sorts everything on the page again that is painted with a
  transform or an opacity of its own, also what is far from the window. A few hundred such things are enough to slow a
  phone down. So the places of a block's sides and of a footprint are in their paths, what rests has no transform, and
  what cannot be seen in a drawing is hidden. (Words of the page are never hidden, because a screen reader reads them.)
  One layer for the whole drawing is right while it plays (`data-plays`), but a layer for each thing in it is not: with
  `Element.animate()` or `will-change` on every one of them, seven pictures side by side fell from 118 frames a second
  to 22. A box that scrolls is a layer too, so code far from the window does not scroll (`data-far`). Look at a new part
  in the browser's performance view, with a CPU that is four times slower.
- **Everything is on the page, all the time.** Do not leave out what is far from the window, not with
  `content-visibility` either: a picture of the whole page, as phones take it, would show empty places.
- **The numbers are in the page**, so a longer picture makes it heavier. See "Links and size" in `../../checks/README.md`.

To look at one moment of a picture, run this in the browser console (seconds):

```js
document.querySelector('[data-picture]').dispatchEvent(new CustomEvent('picture:to', { detail: 4 }));
```

The flight of the home page listens to the same event, on `[data-tape]`, and its take-off on `[data-takeoff]`.

A new kind of flow on this page needs a chart and an entry in `../kinds/`, a picture in `../shapes/`, and an entry in
`shapes.ts` and `worlds.ts`.

Checks: `node --test checks/pictures.test.mjs checks/flight.test.mjs checks/pages.test.mjs` and `../node_modules/.bin/tsc -p tsconfig.pages.json`,
from `docs-site`.
