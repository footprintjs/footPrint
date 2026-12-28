# Generated-site checks

These checks compare two **real builds** of the site: the pull request's base
and its candidate. Pages are free to change. A pull request can add, edit, move
or delete a page, but it cannot break a link, damage the feed or grow the
JavaScript and CSS. Both docs applications install their committed locks with
`npm ci`, including the reviewed compatibility overrides below, without forcing
peer dependencies. Build in `TZ=UTC`.

```sh
node --test checks/*.test.mjs
node checks/compare-sites.mjs /path/to/baseline/dist dist /path/to/report.json
```

After the Astro build generates `.astro/types.d.ts`, run the strict source check
from `docs-site` (the repository's root TypeScript is already installed):

```sh
../node_modules/.bin/tsc --noEmit --strict --skipLibCheck --allowJs --allowImportingTsExtensions --moduleResolution bundler --module preserve --target esnext .astro/types.d.ts src/env.d.ts src/content.config.ts src/blog/*.ts src/reference/*.ts src/pages/blog/rss.xml.ts src/pages/api/*.ts
```

The home page, How it works, Features and the page of each feature run flows while they are built. They have
their own type check, which resolves `footprintjs` to this repository's source as
the site does:

```sh
../node_modules/.bin/tsc -p tsconfig.pages.json
```

`reference.test.mjs` and `reference-pages.test.mjs` check how the pages of the API
reference are made, and that they lose nothing that the code says. They read
`api-docs.json`, so run `npm run docs` in the root first. `reference/` holds a small
library with every shape once, and its approved pages. After a change that is meant,
write them again with `UPDATE=1 node --test checks/reference-pages.test.mjs`, and read
the difference.

`by-feature.test.mjs` holds [the docs by feature](../src/by-feature/README.md) to the
library: no card without a sentence, no method of a chart or an executor forgotten, no
guide without its feature. It reads `api-docs.json` too.

`pages.test.mjs` holds what these pages show to the runs it comes from. `parts.mjs`
makes every such part once for it.

The moving pictures have tests of their own, because each frame is worked out from one number and needs no screen:

| Tests | What they hold |
|---|---|
| `film.test.mjs`, `film-scroll.test.mjs` | How it works: its words, its timing, and how scrolling moves it. |
| `pop-up.test.mjs`, `pop-up-play.test.mjs` | The film of the home page: its words, its light and its way, and the player with a browser that is only pretended. |
| `film-scene.test.mjs`, `film-eye.test.mjs` | Both films: a frame depends only on its time. And what each part speaks about is in the window, in 38 sizes. |
| `flight.test.mjs` | The run half of the home page: the sheet that folds itself, the notes, the chain and the four screens. |
| `place.test.mjs` | Who turns the phone stays at the line they were reading, also inside the take-off and the flight. |
| `turns.test.mjs` | When a recorder in the queue gets its turn, on How it works. |
| `pictures.test.mjs` | The pictures below the films and on Features. |

`theme.test.mjs` holds the colours of [the look](../src/signs/README.md) to what can be read by night and by day, and
the footprints to the reader. `logos.test.mjs` holds each feature to a logo of its own.

`playground-links.test.mjs` holds the names of the playground samples that the pages link
to. The playground opens its first sample for a name it does not know, so a wrong link
looks like a working one. The test reads only this repository: it cannot see that the
playground gave a sample another name.

The `Docs site checks` pull-request workflow builds the exact PR base and
candidate, runs the documentation snippets, and uploads the report even on
failure. `npm run docs` comes before each build, because the site makes its
reference from `api-docs.json`. It also runs `npm run check:api-doors`, which
warns when the reference and the package's doors disagree. See
[its notes](../../scripts/api-doors/README.md), and
[how a page of the reference is made](../src/reference/README.md).

## What fails

`compareSites` in `compare-sites.mjs` fails for these reasons:

- **An empty build.** Either build has no HTML or no RSS feed.
- **A new broken local link.** See "Links and size".
- **A damaged feed.** See "The feed".
- **JavaScript or CSS growth.** See "Links and size".

Every rule has a test in `compare-sites.test.mjs` that makes it fail, next to a
test for the content change it must allow.

Page text, navigation, head metadata and the page list are not compared. The
report lists `pages.added` and `pages.removed` for the reviewer. A deleted page
that another page still links to fails the link check, but nothing here can see
links from outside the site, so check those when you delete a page. These checks
do not replace a look at the actual pages in a browser.

## The feed

`site-audit.mjs` reads each RSS feed it finds. The site has **one** feed,
`blog/rss.xml`. The check fails when:

- a feed path from the base build is gone, or a feed has no items;
- an item that stays in the feed changes its date, because that reorders it for
  feed readers;
- an item leads to no generated page;
- a post page is in no feed.

A post keeps its `guid` because the URL is its file name, and
[the blog notes](../src/blog/README.md) say never to rename a post. This check
cannot tell a rename from a delete and an add. It reads both as allowed.

Feed bytes may change. They hold the post text, the links in it and the site
description, and all of these change with ordinary content work. The report keeps
each feed's SHA-256, byte count and items for the reviewer. `presentation.test.mjs`
tests how a post is turned into feed content.

## Links and size

The link checker resolves local routes, assets and fragments against the built
site. Other projects on the same host, external sites and non-HTTP actions are
not fetched. All pre-existing broken links are reported individually; the check
fails on every newly introduced failure. This is a **no-new-regressions** result,
not a claim that existing documentation is link-clean. A failure is a page plus
a reference, so a broken reference that every page shares would fail each new page.

No site-size budget existed before the blog migration. The budget is therefore
**zero growth from the actual baseline**, for total JavaScript/CSS bytes and the
JavaScript/CSS loaded by each page. Page budgets include inline code/styles and
generated local imports, including lazy imports. A new page has no baseline of its
own and counts only toward the total. Gzip figures are also reported, but raw bytes
are the deterministic gate: a changed content hash can alone alter gzip compression.
No percentage allowance or fixed extra kilobytes are granted.

Three named exceptions, the first for page budgets only and the others for every budget:

- A page that moves bytes from scripts to styles. Each page's CSS may grow by as
  many bytes as that page's JavaScript shrank in the same comparison with the
  baseline, never more: the page's raw JavaScript and CSS bytes together do not
  grow. The home page needed this when it stopped being a prebuilt script
  application and became an ordinary docs page that loads the shared style
  sheet. The whole-site totals get no such room: site JavaScript and site CSS
  must each not grow, and no page's JavaScript may grow.
- The pages with a design of their own: the home page, How it works, Features,
  the page of each feature, and the guides that open with the picture of a feature or stand in [the sky](../src/real/README.md). They have a fixed ceiling in place of zero growth: `CEILINGS` in
  `site-audit.mjs`, in raw bytes for each page. The home page has the highest one for styles, because it tells two halves of the work: paper, and the real world. The films of the home page and of
  How it works need a 3D library, and a moving picture has its numbers in the page,
  where they count as JavaScript. The page of one feature is about as heavy as a page of a
  guide. How it works also runs footprintjs itself in the
  browser, so its ceiling leaves room for the engine to grow. Files that only these pages load are listed
  under `ownOnly` and stay out of the site totals. As soon as another page loads one
  of them, it counts in the total and in that page's budget again, and the check
  fails. A page gets a ceiling only by name (`features/*` stands for each feature, `guides/*/*` for each guide), and
  only while it has such a design (`data-wide-page`, or `data-own-look` beside the menu). **Load a film's script directly, not with `import()`:** a second
  lazy import makes the bundler split a helper out of the search script, and every
  page of the site grows.

- The look of every page: `theme.css`, which holds the colours and the signs of the whole site
  ([its notes](../src/signs/README.md)). Zero growth cannot hold for a new look either. It stays out of every
  other budget and has one limit, `THEME` in `site-audit.mjs`, in raw bytes. The name is exact: a second file for
  the look counts as any other style sheet.

Any further exception needs a named, reviewed change here and a test that proves
the rule around it still fails.

## SVG selector compatibility

SVGO 4.1.0 and its css-select dependency request css-what 7. The docs
application pins 8.1.0 under SVGO only. The checks verify both resolutions
and run the SVG optimizer on a child selector with an unmatched sibling.
Revisit the pin when both callers accept the updated parser directly.

## Expressive Code dependency compatibility

`package.json` scopes a `postcss-nested` 7.0.2 override to
`@expressive-code/core@0.44.2`. Core otherwise selects Nested 6 and the vulnerable
`postcss-selector-parser` 6 line ([GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf)).
Nested 7 uses the patched parser 7 line; the committed lock resolves 7.1.6.
This is an application-maintained compatibility exception, not an upstream
Expressive Code compatibility guarantee. Reevaluate and remove it when upgrading
core to a version that accepts a patched parser through its own dependencies.

Nested 7 preserves the CommonJS plugin API, default options and PostCSS 8 peer
range used by core. Its Node 18 floor fits this application's Node 22/24 builds.
It also changes comment movement: inline comments can leave an empty parent rule
after core strips comments. The tests deliberately retain this output difference;
they do not claim universal byte equivalence with Nested 6. The reviewed Node 22
and 24 builds kept all generated CSS/JS asset bytes and all 203 rendered code
blocks identical to the unchanged baseline, alongside the full site parity check.

`expressive-code.test.mjs` checks the installed dependency chain, public plugin
nesting/at-rule/comment processing, and exact public syntax HTML, CSS and frame
scripts. Its hashes come from the unchanged core 0.44.2 baseline and must be
reviewed when dependencies change, not updated just to make a test pass.
