# by-feature

The docs, one page for each feature: its moving picture, its code, what the run wrote down, its API with the options of each call, and the guides that tell more. The menu and the Features page have the same names, words and colours, because all three read one list.

| File | One job |
|---|---|
| `list.ts` | The features in the order of the menu. For each one: its API, the options to show first, and its guides. The kinds of flow take their names and pictures from `../kinds/kinds.ts`. |
| `cards.ts` | What the card of a name says. It comes from the comments and the types of the code, through [the reference](../reference/README.md). |
| `words.ts` | A type in a word or two. |
| `marked.ts` | A line of a comment as safe HTML. |
| `menu.ts` | The features as items of the menu, each with its dot. |
| `guides.ts` | On the page of a guide, marks its feature in the menu. |
| `samples/` | A small whole program for each feature that is not a kind of flow. It runs while the site is built. The page shows its code and its answer, and its picture gets the values from it. |
| `pictures.ts`, `pictures/` | The moving picture of every feature, and what it tells to somebody who cannot see it. The kinds of flow have theirs in `../shapes/`. |
| `Look.astro`, `look.css` | The same picture at the top of a guide. |
| `code.ts` | The code of a feature as the page shows it, and the same code with all that it needs, to paste. |
| `ran.ts` | That code, and what its run answered. |
| `moments.ts` | What a recorder can hear, for the page about recorders. |
| `text.ts`, `plain.ts` | The same page as plain text, for an AI: `/features/<slug>.md`. The page has it too, for the button that copies it (`copy.ts`). |
| `films.ts`, `Film.astro` | The film of a feature, if it has one: a minute with a voice. |
| `share.ts`, `Share.astro` | The words of a post about a feature, and what stands beside a link to it. |
| `Feature.astro`, `Card.astro`, `Moments.astro`, `feature.css` | The page. It has one look in both themes: paper, or the real world for a feature with `real: true` ([its notes](../real/README.md)). |

## A new feature

1. Give it a place in `list.ts`. A new kind of flow goes into `../kinds/kinds.ts`, and its API into `FLOWS`.
2. If it is not a kind of flow, write `samples/<slug>.ts`: the code between `// #region code` and `// #endregion`, and an `answer`. If the code uses something from above the region, say what an app has there: `// In an app: const file = 'orders.jsonl';`. A test compiles the plain text of every feature.
3. Draw its picture in `pictures/<slug>.ts`, and say in `pictures.ts` what it tells. What people build is a small paper world (`../motion/`). What happens while a flow runs is a short flight (`../flight/hop.ts`), and the feature is `real: true`. In both, the run is the paper plane.
4. Put `<Look of="<slug>" />` first on the guide that explains it.
5. Run `npm run docs` in the root, then the tests.

## A new film

1. Put its three files beside the front page, in `films/` of the repository `footprintjs.github.io`: `<slug>.mp4`, `<slug>.jpg` and `<slug>.vtt`.
2. When they are live, name it in `films.ts` with its question, its seconds and the version of footprintjs that ran for it. If the same film is on YouTube, add what stands behind `youtu.be/`: a small link appears under the player.

## The rules

- **Few options first.** `first` names those that most people need, and all that nobody can leave out. The others stand behind "more options", and a call with a long tail of special cases (`rest`) sends its reader to the page of all its options.
- **The words are in the code.** A card shows the sentences that the comment begins with, up to 170 letters. When a card is hard to read, change the comment.
- **Nothing is forgotten.** Each thing that a chart, a branch, a scope and an executor can do is on a page, or on a list with the reason in [`checks/by-feature.test.mjs`](../../checks/by-feature.test.mjs). So a new method of the library fails that test until it has a place.
- **A wrong name stops the build.** So does an option that the library no longer has, and a feature without a sample.
- **What a page shows has run.** No answer is written by hand.

`/footPrint/api/` still has every name from A to Z, for the search and for an AI.
