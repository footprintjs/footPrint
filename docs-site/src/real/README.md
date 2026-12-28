# The real world

The site has two worlds, and one can tell them apart without reading:

- **What you build is paper**: the flowchart, on yellow paper with lines (`../../public/theme.css`, `../signs/`).
- **Where it runs and a recorder writes, it is the real world**: the sky, and quiet dark glass, as of a screen that somebody watches. There is no paper behind it.

This rule holds on every page. It stays simple: one real thing at a time, flat words on dark glass, and nothing that is only there to look good.

| file | its one job |
|---|---|
| `real.css` | The pieces: `.real` (the air), `.glass` (a dark screen), `.label` (what one writes in the code), `.lamp` (its inner element is the light), `.recorder` (the orange box at the top of each part about recorders), and the torn edge where the paper ends or begins. |
| `Real.astro` | A part of a page: the paper is torn open above it and below it. |
| `Page.astro`, `page.css` | A whole page beside the menu. The signs stay the same as on paper, because only their colours change. The menu and the header stay paper. |
| `pictures/` | The real things. Every picture comes from `bake/`, nothing is downloaded. |
| `bake/` | `node src/real/bake/bake.mjs <folder for the large files> [name ...]` draws them again with Blender. `torn.mjs` makes the torn edges. |
| `scene/` | The same light in a moving picture (three.js): the air, real paper, rings of steel. |
| `near.ts` | Loads that when the reader comes near, and shows the drawing again when there is no 3D. |

The sun is the same everywhere: from the upper left and in front (`SUN` in `scene/air.ts`, `sun()` in `bake/studio.py`).

## A new page or part about recorders

- A part of a wide page: put it inside `<Real>`.
- A feature: `real: true` in `../by-feature/list.ts`.
- A guide: put `<Look of="<slug>" />` (`../by-feature/Look.astro`) with such a feature first, or `Page.astro` when it is about recorders in general. A test asks this of every guide that such a feature leads to.
