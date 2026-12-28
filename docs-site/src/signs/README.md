# The signs of an algorithm

footprintjs turns an algorithm into an app as it is: the chart you draw is the chart that runs. So this site is drawn
with the signs of an algorithm, and each sign means here what it means there.

| Sign | In an algorithm | On a page | Class |
|---|---|---|---|
| Box | a step | a card, a picture, a tile. Orange in a drawing | `step`, and `board` for a large one that holds others |
| Oval | start or end | a button, a link that is one. Green | `oval`, `go` for the main one, `chip` for a small one |
| Six sides | a decision | a question that has more than one answer. Blue | `choice` |
| Slanted box | something goes in or comes out | the command to install | `slanted` |
| Sheet with a wave | a document | what the record says | `sheet` |
| Box with double sides | a step that is a flow of its own | a link to another page | `step flow` |
| Bracket | a remark | a note or a tip in the docs | (all asides) |
| Road with footprints | the way of a run | between two parts of a page, in the list of a page's parts, under the page you are on in the header | `Road.astro` |

- The colours are the ones most people know from flowcharts. No standard asks for them: the standard has only the shapes.
- The floor is yellow squared paper, by day and on every page with pictures. By night the docs are dark. Where a recorder is at
  work, there is no paper: that part, or the whole page, stands in the sky ([its notes](../real/README.md)).
- The old way of working is dark and grey, with a knot (`way old`). The new way is on yellow paper, with a footprint (`way`). The film
  at the top of the home page has the same rule: while the drawing is gone, its world is grey (`../pop-up/worlds.ts`).
- What can be pressed goes down when it is pressed (`press`). Gold is where you are, and what is pressed.
- Where the keyboard is, there is one ring for the whole site: a light line and a dark one, so that it can be seen on paper and on
  every tile. No page makes its own. Something with a shadow of its own adds `var(--lit, 0 0 #0000)` to it.
- Boxes are plain. Each kind of flow keeps its own colour in its picture (`../shapes/worlds.ts`).
- **Each feature has a logo**, a flowchart so small that one glance says what the feature does. `icons.ts` draws all of them into one
  file, and `Logo.astro` shows one. The menu has them too. A feature without a logo stops the build.
- The colours and the signs that every page needs are in `../../public/theme.css`. `signs.css` has the ones that only the
  pages with pictures need. A drawing may have colours of its own: the films (`../how-it-works/scene/palette.ts`, `../pop-up/scene/cut.ts`), and the
  old way beside the new one (`../as-is/ways.css`). `walk.ts` lets the footprints
  follow the reader, and walks back to the start.
- Without scripts all footprints are there, and the walk back is a link to the top.
