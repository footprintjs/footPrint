# reference

The API reference: a page for every name that a reader can import, made from the code when the site is built.

```sh
npm run docs                       # in the root: TypeDoc reads the code and writes api-docs.json
npm run build --prefix docs-site   # the site makes the pages
```

TypeDoc only reads the code. The pages are ours, so they have the menu, the search, the two themes and the phone layout of every other page of the docs.

| File | One job |
|---|---|
| `core/` | From TypeDoc's JSON to Markdown. It knows no site and no library, and it imports nothing from outside its folder. |
| `site.ts` | What `core/` must be told: our guides and examples, where the code is, where foottrace is, which door is internal. |
| `pages.ts` | The pages, given to Astro's loader of the docs. |
| `menu.ts` | On the page of a name, marks its door in the menu. |
| `build.ts` | Links from every text to the names it mentions, how the search weighs these pages, and the old addresses. |
| `../../public/reference.css` | The look. Only these pages load it. |

The parts of `core/`, in the order in which they work:

| File | One job |
|---|---|
| `typedoc.ts` | The part of TypeDoc's JSON that is read. Another version of its schema stops the build. |
| `book.ts` | All names, the door of each one and its address. |
| `outline.ts` | The headings of a page and their anchors. |
| `print.ts`, `type.ts` | A type as text that knows where it may be broken. |
| `comment.ts` | A comment of the code as Markdown. |
| `page.ts` | What the page of a name says, piece by piece. |
| `write.ts` | The pieces as Markdown: rich for the site, plain for an AI. |
| `door.ts` | The page of a door, and the list of everything. |
| `names.ts`, `uses.ts` | Which name a piece of code in a text means, and which texts use a name. |

## Addresses

`/footPrint/api/<door>/<kind>/<name>/`. The kind is in it because `FlowChart` and `flowChart` are two names, and some disks take them for one. Next to each page is the same text without a design, at the same address with `.md` in place of the last `/`, and `/footPrint/api/llms.txt` lists all of them. TypeDoc's own addresses, from before, lead to the new ones and keep the place on the page.

## A link must be sure

A name in a text becomes a link the first time that a section says it, and only when it can mean one thing. `FlowChartExecutor`, `decide()` and `executor.run()` are sure. `name` and `attempts` are ordinary words, so they stay as they are. So does `.run()`, because more than one thing has a method `run`: `main` in `site.ts` lists the names whose methods are looked at. On the page of a name, its own members and parameters are no links. A new word that stands for a thing in our examples goes into `words` in `site.ts`.

## Nothing gets lost

A page tells what the code tells, also what the reference does not know. A tag that has no place of its own is shown with its own name. Some doors hand out a thing under another name than its home does: its page says both, and the door shows the one that you import there. A new kind of type stops the build.

A comment is only words here. It cannot put HTML on a page, and its links lead only to `http`, `https`, `mailto` or this site.

## What it does not do

It does not write what the code does not say. A name without a comment has a page with its type and its uses, and no description. And it knows only what TypeDoc writes: in a tuple, TypeDoc leaves out the `...` of a part that has a name.

Tests, in [`checks/`](../../checks/):

- `reference.test.mjs`: each file of `core/`, with a small library made by hand.
- `reference-pages.test.mjs`: every page of the site against TypeDoc's JSON, and the last steps of the build. The library in `checks/reference/` has every shape once. The real TypeDoc reads it, and `expected.md` has its pages, as a person has read and approved them.
