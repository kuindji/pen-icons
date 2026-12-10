# Pen Icons configurator: design

Date: 2026-12-09. Status: built in plan 4 (last code commit `50955d8`);
design approved by the owner; hosted at `pen-icons.bearingkind.com` since
2026-12-10.

Roadmap item 4 of [the main spec](2026-12-02-pen-icons-design.md), brought
forward: it comes next, before the filled pack adapters (item 5), which move
to very late.

## Intent

One web page where a person picks icons, tunes a style's settings and sees
every icon redraw as they go, then downloads one icon, all of them, or the
config. The same page serves three uses:

1. **The owner's tuning bench, now.** Run from this repository with a dev
   server, so a change to a style's code or settings shows on the page at
   once. The reason to build it now (owner, 2026-12-09) is to tune the styles
   better before more icon packs arrive. It stays private for now: no link
   to it anywhere.
2. **`pen-icons tune`, local.** The npm package ships the built page. `tune`
   serves it on localhost with the project's current config and installed
   packs, and offers to overwrite the config file with the tuned one.
3. **The public configurator, later,** at `pen-icons.bearingkind.com`: preview,
   tune, download single icons or all of them, download the config.

## Goals

- A settings change redraws the visible icons while the controls stay
  responsive (drawing runs off the page's main thread).
- Every style and every setting it declares is tunable. The controls are
  built from `STYLE_SETTINGS` (defaults, ranges, count settings), not written
  per style, so a new style or setting appears without page changes.
- What the page draws is byte for byte what `generate` writes for the same
  config, seed and icon (same core, same determinism).
- Tuning aids for the owner: the fixture icons and the sample sets
  (`samples/*.json`), 16, 24 and 48 px, light and dark, a seed with reroll,
  reset to defaults, a compare column (defaults, or another style), one icon
  enlarged, each icon's markup size and work against the budgets, and drawing
  errors (`too-complex`) shown in place.
- Downloads: one icon's SVG; all selected icons for chosen targets (`svg`,
  `react`, `react-native`) as a zip made by the core's `buildOutputs`, with
  `NOTICE.md`; the config file.
- `tune` offers to overwrite the project's config file.
- The page's state lives in the URL fragment (the existing tune format), so a
  setup can be bookmarked or handed to a session.

## Non-goals

- Publishing and hosting. The page is built so a static folder can go to the
  subdomain, but deploying it, and the hosted site's pack files, are a later
  step.
- Branding beyond fonts, general styling and the background tiles, analytics,
  marketing copy.
- Editing per-icon `overrides` on the page. Existing overrides are applied to
  the preview and kept when the config is written.
- The filled pack adapters.

## Anti-goals

- The npm package shipping pack icons. The built page goes into the package;
  Lucide's and Tabler's SVGs never do.
- The local `tune` server reachable from other machines, or writable by
  other web pages open in the same browser.
- `tune` overwriting the config without the user seeing what changes, or over
  a file that changed on disk since it was loaded.
- The page drawing differently from `generate`.
- Anything the page needs from BearingKind's repository at build or run time.

## Constraints

- Public repository, MIT. The page's code is public (owner: it always was
  going to be, since `tune` serves it from the package).
- Independent of the main bearingkind.com site: its own folder, build and
  later its own deploy to the subdomain.
- Owner's tooling: Bun, TypeScript, no `any`, tests on behaviour.
- The CLI and the `tune` server run under Node (published as built JS).
- The core is browser-safe today (`pen-icons` main entry: `drawIcon`,
  `buildOutputs`, `STYLE_SETTINGS`, `encodeTuneUrl`, `decodeTuneFragment`);
  the page uses only that entry.

## Approaches

- **A. In BearingKind's repo** (the main spec's plan): a new site under
  `main/web/`, pen-icons linked as a local dependency. Nothing moves when it
  is published, but every tuning step crosses repositories, under
  BearingKind's own rules and alongside other agents working on its site.
- **B. The page in this repo; hosting independent** (chosen by the owner,
  2026-12-09): a folder here, built into the npm package and later deployed
  as a static site. Tuning stays in one repository, and `tune` serves the same
  build. Costs: the page's code is public (accepted).

## Design

### Where it lives

`configurator/` at the repository root: its HTML, CSS, TypeScript and assets.
The build writes `dist/configurator/` (static files), which the package
already ships (`files: ["dist", …]`). Tests under `tests/configurator/`.

### Icon sources

The page asks one interface for icons, so the three uses differ only in it:

```ts
interface IconSource {
    packs(): Promise<{ id: PackId; version: string; licence: string; names: string[] }[]>;
    svg(pack: PackId, name: string): Promise<string>;
    initial(): Promise<Initial | undefined>; // the config to start from
}
// Initial: the tune payload, plus (under `tune`) overrides, idPrefix and the
// custom icons' names
```

- **Dev:** a Bun dev server in this repo serves the page and the packs from
  this repo's `node_modules` (`lucide-static`, `@tabler/icons`), plus the
  sample and fixture lists.
- **Local (`tune`):** the `tune` server serves the same endpoints from the
  user's project: its installed packs (resolved as `generate` resolves them)
  and its custom icons (they never leave the machine; they are not in the
  URL).
- **Hosted:** static files deployed beside the page (not in the npm
  package). `scripts/build-site.ts` writes them from the dev context in
  hosted mode: the config's defaults over the fixture's pack icons, the
  fixture and sample sets, this repo's installed packs, no custom pack, no
  saving. Served by Cloudflare Workers static assets (free; `_headers` types
  the extensionless answers), chosen over S3 and CloudFront because the
  domain's DNS is already on Cloudflare (owner, 2026-12-10: the cheaper
  host).

### State

- **The selection** is the config's `icons`: what `tune` saves and what the
  zip holds. Viewing a set (fixture, a sample, a pack's names) never changes
  it; icons are added and removed explicitly, a whole pack as `"*"` (kept as
  `"*"` on save). Custom icons appear only under `tune`, selectable like the
  rest, and never enter the URL. (Builder's call.)
- **The config-like part** (style, settings, seed, sizes, selection) is the
  existing tune payload, in the fragment's `c` as today. Page-only state (the
  viewed set, compare, enlarged icon, download targets) goes in further
  fragment parameters beside `v` and `c`; the decoder already ignores unknown
  parameters, so the format stays version 1. (Builder's call.)
- **Sizes:** the panel's sizes control is the config's `sizes` and is saved.
  Each preview column shows what `generate` would use at that size
  (`pickDrawing` over the configured sizes), so the screen matches the files.
  The dev bench starts with sizes 16 and 24, as the sheets did. (Builder's
  call.)
- **Compare:** the chosen style's defaults, another style at its defaults, or
  a pinned snapshot of the current settings ("pin" to keep a version while
  tuning on). Not separately tunable. (Builder's call.)
- **Overrides and id prefix:** under `tune`, `initial()` also returns the
  config's `overrides` and `out.idPrefix`, the preview applies them and the
  zip uses them. The hosted page has neither (defaults). (Builder's call.)

### The page

Plain TypeScript and DOM (no framework), like BearingKind's site. Layout: a
settings panel (style picker, generated sliders and fields, seed, sizes),
an icon area (light and dark bands, each icon at 16, 24 and 48), a picker for
icon sets (fixture, the three samples, a pack's names with search, the
config's own list), the compare column, an enlarged view, and the download
and save actions.

Drawing runs in a Web Worker: the page sends the style, settings, seed and
icon SVGs; the worker calls `drawIcon` and returns drawings, markup length and
work, or the error. A newer request supersedes queued ones, so dragging a
slider never builds a backlog. Visible icons first.

### `pen-icons tune`

`tune` stops opening the remote URL. It loads the config (with no config
file it starts from the defaults and offers to create `pen-icons.config.ts`;
a config without `icons` starts with an empty selection; builder's call), starts a server on
`127.0.0.1` (a free port), and opens the page with the config in the
fragment. The server:

- serves `dist/configurator/` and the icon endpoints above;
- requires a random token, made per run and passed in the opened URL, on
  every request but the static files, so other pages in the browser cannot
  read the project's icons or write the config;
- on save, receives the tuned payload, writes the config file, and exits
  when the page says it is done (or on Ctrl-C).

Saving: the page shows the new file and a diff against the current one, and
writes only after the user confirms. The written file holds every setting of the style, not only those changed
from the defaults (owner, 2026-12-09: once a user has chosen a style, nothing
should change on its own, even when a later package version retunes the
defaults). The written file keeps the config's
format (`.ts`, `.mjs` and `.js` as a `defineConfig` literal, `.json` as
JSON) and every part the page does not edit (`out`, `custom`, `overrides`).
Code in the old file that is not plain data (imports other than
`defineConfig`, computed values, comments) is lost, and the diff says so
before the user confirms. The server refuses to write when the file changed
on disk since it was loaded. The previous file is kept as
`<name>.bak` (builder's call, below).

### Look

BearingKind's fonts (Rubik 400, 500, 600, with their OFL licence) and general
styling (colours, type sizes, spacing) copied into `configurator/` as static
files: no build link to BearingKind. The background is a set of static tiles,
light and dark, faint behind the panels: abstract pen marks (hatching patches,
scribbles, short wobbly strokes, ink dots) drawn by this package's Pen
renderer at build time from shapes written in this repository. Never
BearingKind's drawings and never pack icons.

The mark (header and favicon, 2026-12-10, owner: "integrate the pen into the
common icon style"): BearingKind's icon system, a held glyph over the cradle.
The glyph is an upright fountain pen nib (flared shoulders, breather hole, slit,
and solid collar base); the cradle is rebuilt from the numbers
of BearingKind's drawn app icons' cradle (one cubic in their 120-unit square,
stroked 7 wide), so it lands where theirs does. Both are drawn by this
package's Pen with BearingKind's finer icon pen settings
(`scripts/configurator-mark.ts` writes `configurator/assets/mark.svg` and
`favicon.svg`; cream `#F4E7CE` on the page's primary `#873355`). No code or
drawing comes from BearingKind's repository.

### Determinism and checks

The page draws with the same core as the CLI, so outputs match by
construction. Tests: the worker's drawing for a fixture icon equals
`drawIcon` under Bun; the written config loads back to the same resolved
config as the tuned payload; the zip holds exactly `buildOutputs`' files; the
`tune` server refuses requests without the token, refuses to write a file
changed on disk, binds only to `127.0.0.1`.

## Decided by the owner

- 2026-12-09: the configurator comes next; filled pack adapters move to very
  late.
- 2026-12-09: approach B; the page's code is public; hosting independent of
  the main bearingkind.com site.
- 2026-12-09: keep BearingKind's fonts and general styling; draw Pen-style
  background tiles.
- 2026-12-09: `pen-icons tune` serves the page locally (replacing the remote
  URL) and offers to overwrite the config file.
- 2026-12-09: a saved config holds every setting, so nothing changes on its
  own across package upgrades.
- 2026-12-09: background tiles are abstract pen marks drawn by the Pen
  renderer from this repo's own shapes, static.
- 2026-12-09: the page's design approved by the owner at commit `50955d8`;
  findings from using it go to later plans.

## Left to the builder

- The dev server and build (Bun's HTML bundling or a script), the worker's
  message format, the zip writer (small own code or a small dependency).
- Layout and interaction details within the goals above; the owner reviews
  the page.
- `tune`'s flags (`--port`, `--no-open`; whether `--url` stays).
- Keeping `<name>.bak` on save.
- How the hosted site's pack files are produced (at deploy time).

Builder's calls made in plan 4:

- Dev server and build: Bun's HTML bundling (`bun run configurator` with
  `--project <dir>` for a real project; `scripts/build-configurator.ts` for
  `dist/configurator/`). The workers are separate bundles (`worker.js`,
  `bundle-worker.js`) beside the page. The background tile is inlined into
  the CSS, so `dist/configurator/` has no `assets/` folder.
- The zip writer is this repo's own (`src/zip.ts`, stored entries).
- `tune` takes `--port` and `--no-open`; `--url` is gone.
- Save keeps every previous file: `<name>.bak`, then `<name>.bak-2` and so
  on.
- Colours: BearingKind's site has dark app palettes only, so the page uses
  Journal's light and dark palettes, with a system/light/dark toggle.
