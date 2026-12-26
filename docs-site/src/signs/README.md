# The signs of an algorithm

footprintjs turns an algorithm into an app as it is: the chart you draw is the chart that runs. So this site is drawn
with the signs of an algorithm, and each sign means here what it means there.

| Sign | In an algorithm | On a page | Class |
|---|---|---|---|
| Box | a step | a card, a picture, a tile | `step`, and `board` for a large one that holds others |
| Oval | start or end | a button, a link that is one | `oval`, `gold` for the main one, `chip` for a small one |
| Six sides | a decision | a question that has more than one answer | `choice` |
| Slanted box | something goes in or comes out | the command to install | `slanted` |
| Sheet with a wave | a document | what the record says | `sheet` |
| Box with double sides | a step that is a flow of its own | a link to another page | `step flow` |
| Bracket | a remark | a note or a tip in the docs | (all asides) |
| Road with footprints | the way of a run | between two parts of a page, in the list of a page's parts, under the page you are on in the header | `Road.astro` |

- The old way of working is grey, with a knot (`way old`); the new way is gold, with a footprint (`way`). The film at the top of the
  home page has the same rule (`../film/palette.ts`).
- What can be pressed goes down when it is pressed (`press`). Gold is where you are, where you have been, or the main thing to do.
- Boxes are plain. The floor has a faint grid, as drawing paper has.
- Each kind of flow keeps its own colour (`../shapes/worlds.ts`). A box takes it when it sets `--rim` and `--side`.
- The colours and the signs that every page needs are in `../../public/theme.css`, and it is the only place with the
  colours of the site. `signs.css` has the ones that only the pages with pictures need. `walk.ts` lets the footprints
  follow the reader, and walks back to the start.
- Without scripts all footprints are there, and the walk back is a link to the top.
