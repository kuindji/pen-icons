# Pen Icons: design

Date: 2026-12-02. Status: Plan 1 done (2026-12-06, ef00619).

## Intent

Pen Icons redraws widely used icon packs, and people's own SVGs, in a
hand-drawn style whose parameters each user tunes. The first style is
**Pen**: the hand BearingKind's own icon set is drawn in (a slight seeded
wobble, outlines inked twice, hatching on the shaded side). More styles
follow before the first release.

It is free and open source (MIT). Its purpose is promotion: developers who
use it see the BearingKind name and website, which also presents Lightpen,
GmailTray and BearingKind's paid apps. Success is adoption by developers;
competing packages get from 200 to 2,700 downloads a month.

Two ways in, one core:

- **npm package** for developers: one config file per project, a CLI that
  generates the icons into their code.
- **Web configurator** on a bearingkind.com subdomain: pick one icon, several
  or a whole pack, tune, download. The page lives in this repo and runs this
  package's core in the browser; `pen-icons tune` serves the same page
  locally ([the configurator spec](2026-12-09-pen-icons-configurator-design.md)).

## Prior art (checked 2026-12-02)

- **sketchicon** (npm `sketchicon`, MIT, since 2026-07): runtime React/Vue/
  Preact/DOM/React Native component over Lucide and Hugeicons geometry.
  Tunable `roughness`, `seed`, `strokeWidth` as props. Filled icons excluded.
  ~213 downloads/month.
- **sketchyicons** (npm `@sketchyicons/*`, MIT, since 2026-07): Lucide only,
  one fixed pre-generated look, eight framework packages. ~2,700
  downloads/month for the React package. Quiet since 2026-08.
- Rough.js-based single-file converters (uwarp Handdrawn, Svg2Rough, the
  Figma Rough plugin): many sliders, one SVG at a time, no packs.

Pen Icons differs by: a richer pen (double pass, hatching, separate line
weights, presets, later more styles); filled icons drawn as inked, hatched
bodies; one project-wide config with static output; a web page that tunes and
downloads whole packs; legibility at 16 px as a stated goal.

## Goals

1. A pure core: SVG in, styled SVG out, deterministic, no file system, no
   network, runnable in Node and in a browser.
2. The Pen style as a port of BearingKind's renderer
   (`assets/baby-sleep-tracker/icons/source/render.ts` in the BearingKind
   repo), producing the same drawing for the same geometry, pen and seed
   (see Determinism for why "same" is not "byte-identical").
3. An SVG importer that turns stroked and filled SVGs into the renderer's
   geometry, with a hatching heuristic and per-icon overrides.
4. Pack adapters for Lucide (`lucide-static`), Tabler outline and Tabler
   filled (`@tabler/icons`), plus a folder of the user's own SVGs, outline or
   filled.
5. `pen-icons.config.ts` and a CLI: `generate` (with `--check`), `preview`
   and `tune`.
6. Output targets: plain SVG files, React components, React Native
   components (react-native-svg).
7. A style interface that later styles plug into without changing the core.
8. A versioned config format with a URL encoding the website shares.

## Non-goals for plan 1

Styles other than Pen, Material/Phosphor/Font Awesome/Heroicons, the website
page, a runtime-drawing component, Vue/Svelte/Angular outputs, icon fonts, PNG
export. Each non-goal except the runtime component and fonts has a later plan
(see Roadmap). Bundler plugins, also a non-goal for plan 1, came in plan 2.

## Anti-goals

Failure even if it technically works:

- Icons that do not read at 16 px.
- Output that changes between runs, machines or Node versions for the same
  config and pack version.
- Network access or telemetry from the package. `tune` serves the page on
  `127.0.0.1` and opens it in the browser; the package itself never calls
  out.
- BearingKind branding inside the rendered icons. Branding goes in the CLI
  output, generated file headers, the README and the website.
- Shipping third-party pack icons inside the npm package. The user's own
  installed pack is read at generate time; the package redistributes nothing.
- BearingKind's own drawings (`art.ts`) entering this repo. Only the renderer
  is ported.

## Constraints

- **Owner's tooling:** Bun for development, TypeScript, tests with `bun test`.
  The published CLI must run under Node (`npx pen-icons`), so it ships built
  JavaScript.
- **Tests exercise behaviour,** never source text (the owner's rule in
  BearingKind): golden files for rendered output, assertions on parsed
  geometry and on CLI results.
- **No `any`;** typed boundaries, narrow `unknown`.
- **Licences pass through:** Lucide is ISC, Tabler is MIT. Generated output
  carries a notice naming each pack used and its licence.
- **Owner's workflow:** work on `main`; plans split into sections with small
  handoff documents, one session per section; plans and code are reviewed
  with Codex (gpt-6.2-sol).

## Approaches considered

How icons reach a developer's app:

- **A. Generate command** (chosen first): `pen-icons generate` writes static
  files. Works for any framework, including React Native; nothing at
  runtime; identical to what the website downloads. Costs a regenerate step.
- **B. Runtime component:** no build step, but every render pays for the
  drawing. This is sketchicon's model. Not planned.
- **C. Bundler plugins** (chosen second, before release): rewrite imports at
  build time over the same core. Nicest for developers, one plugin per
  bundler, Metro awkward.

Owner's decision (2026-12-02): A first, C as its own plan before any release.

## Decided by the owner

- Public repo `kuindji/pen-icons`, MIT. Local clone
  `~/Projects/@kuindji/pen-icons`, Taskflow project "Pen Icons".
- Keep the original style name **Pen**; more styles come later in the same
  repo, before release, as their own plan.
- Delivery: A first, then C before release.
- Plan 1 supports Lucide and Tabler and the user's own SVGs, outline and
  filled. Other filled packs come as their own plan before release.
- The web configurator lives on a bearingkind.com subdomain in BearingKind's
  private repo and installs this core from npm. BearingKind's own icon
  pipeline later imports the renderer from this package too. Superseded
  2026-12-09: the configurator's code lives in this repo (`configurator/`),
  hosted on the subdomain independently of the main site; see
  [the configurator spec](2026-12-09-pen-icons-configurator-design.md).

- Legibility bar (owner, 2026-12-02): a fixed, versioned sample of about 40
  icons each from Lucide, Tabler outline and Tabler filled, chosen to cover
  the hard cases (dense detail, small enclosed shapes, text-like glyphs, large
  filled areas). The owner reviews the sample's preview sheet at 16 px, light
  and dark, and signs it off before plan 1 is done. Icons outside the sample
  must generate without errors; the owner spot-checks them. Later styles are
  judged against the same sample.
- Legibility sign-off (owner, 2026-12-06): the sample (`samples/*.json`,
  141 icons) at default settings, seed `samples`, sizes 16 and 24, signed off
  at 16 px, light and dark, base and sized ("everything looks really well"),
  with a spot-check of 100 seeded-random non-sample icons per pack. It covers
  the drawings as of commit `044fb60` (the tuned defaults of `bfd14df`); later
  commits of plan 1 do not change drawings.
- Preview sheet format (owner, 2026-12-06): each row defines each distinct
  drawing once (`<g id>` in a hidden `<svg>`) and shows it at every size and
  band with `<use href="#…">`, so a whole pack's sheet opens in a browser
  (Lucide `"*"` with sizes: about 70 MB, was about 570 MB). In-page `#`
  references are the only links besides `data:` images and the website.

## Design

### Pipeline

```
pack adapter / custom folder ──▶ SVG text
SVG text ──importer──▶ Art geometry (bodies, fills, lines, dots)
Art + style + settings + seed ──style.draw──▶ SVG body markup
SVG body ──target──▶ .svg file | React component | React Native component
```

Everything left of the targets is the core and is pure.

### Geometry model

Keep BearingKind's `Art` shape (`geom.ts`): `bodies` (outlined twice and
hatched), `fills` (solid ink), `lines` (open or closed strokes, optional
width), `dots`, `clear` and `over` (masked layering), `wk` (line-width
factor), `hatch` (the fraction of each body hatched, in place of the pen's). All coordinates in a 24-unit box. The importer is the only new
producer; the renderer port consumes it unchanged.

### Pen style

A port of `render.ts`: mulberry32 PRNG seeded by an FNV-1a hash, resampling
at 0.55 units, a slow random walk (`wander`), Catmull-Rom curves converted to
cubic Béziers, a fainter second outline pass at 0.45 opacity, and hatching
clipped to each body and to the shaded fraction of its bounding box. Its
`Pen` settings become the style's public settings:

| Setting | Default (BearingKind `ICON_PEN`) |
|---|---|
| `wobble` (`amp`) | 0.2 |
| `outlineWidth` | 1.6 |
| `lineWidth` | 1.75 |
| `secondPass` (width; 0 turns it off) | 0.7 |
| `hatch.angle` | 60 |
| `hatch.spacing` | 1.5 |
| `hatch.width` | 0.5 |
| `hatch.opacity` | 0.7 |
| `hatch.coverage` (`frac`) | 0.55 |

Parity: the port follows `render.ts` as of BearingKind commit `5fe4dc210`
(moved from `471ce1ab4` when the port landed; since `471ce1ab4`, `second: 0`
and `hatch.frac: 0` skip the second pass and the hatching, `lineScale` scales
lines that set their own width, an optional pen `name` joins the ids, an
`Art`'s own `hatch` replaces the pen's fraction, and `iconBody` takes a seed
apart from the id). The port replaces `Math.hypot`,
`Math.cos` and `Math.sin` with the portable math below, so its output can
differ from `render.ts` in the last digit of a coordinate or, rarely, in the
number of resampled segments. The parity test compares the two on fixture
geometry: same markup skeleton, every number within 0.02. Fixtures are
produced once from BearingKind's renderer under Bun on geometry written for
this repo (not BearingKind's drawings), at the default pen and at
BearingKind's light pens (`light-pens.ts`), which exercise `second: 0`,
`frac: 0` and `lineScale`. If `render.ts` changes again before the port
lands, the port follows the newer commit and this pin moves. When
BearingKind adopts the package (plan 6) its SVGs are regenerated once and
may change imperceptibly.

The internal `Pen` keeps `render.ts`'s fields except `name`: the port takes
the id prefix directly, and the parity test passes `bst-<id>` (or
`bst-<id>-<name>`) as that prefix. `lineScale` and `name` are not public
settings (builder's call, recorded here): the importer sets each imported
line's width from its source stroke width scaled by the public `lineWidth`
(source 2 → `lineWidth`), so `lineWidth` reaches every imported line; the
configurable id prefix does `name`'s job.

### Determinism

JavaScript engines disagree on `Math.hypot`, `Math.sin`, `Math.cos` and
`Math.atan2` in the last bits (verified 2026-12-02: Node 22 and Bun 1.4
differ; only `Math.sqrt` and the basic operators agree, as IEEE 754
requires). Since the CLI runs on Node and the configurator in any browser,
the core never calls those functions: `src/math.ts` provides `hypot`,
`sin`, `cos` and `atan2` built from `+ - * /` and `Math.sqrt` only (fdlibm
algorithms). A test pins their bit patterns on fixed inputs under Bun and
under the built package on Node.

Ids of clip paths and masks are prefixed per icon (configurable prefix,
default `pi-<pack>-<icon>`), so many icons can be inlined in one document.

### Seeds

Seed string per icon: `<config seed>/<pack>/<icon name>`. Same config and
same pack version give byte-identical output. Changing the config seed gives
a different but equally deterministic set: this is what makes a user's set
their own.

### Size variants

Optional `sizes` (for example `[16, 24]`). For each size the style receives
the target size and may adjust: Pen scales wobble down and drops the second
pass at 14 px and below (the curve between is the builder's, tuned on the
preview sheet). Components pick the drawing for the nearest size at or above
the requested `size`, else the largest. Without `sizes`, one drawing.
BearingKind's light pens (`light-pens.ts`, settings for icons at 12–14 px)
are the starting point for the small-size settings.

Tuned on the sample sheet (builder, 2026-12-06): at 16 px and below the pen
is BearingKind's light-b pen in full (outline 1.15, line 1.3, line scale
1.3/1.75, wobble ×0.8, hatch width 0.42, coverage 0.5, each as a factor of
the user's setting), with hatching sparser (spacing 2.8, light-b has 2.4)
and fainter (opacity 0.5, light-b has 0.6): with light-b's hatching, the
detail inside a body (Tabler filled `keyboard`'s keys, `circle-x`'s cross,
Lucide `bot`'s eyes) merged with the hatch at 16 px. From 16 to 20 px the
factors move linearly to 1; the second pass is still dropped only at 14 px
and below. Drawings without `sizes` are unchanged.

### Importer

Input: an SVG string. Output: `Art`, or an error naming the element.

- Elements: `path`, `circle`, `ellipse`, `rect` (with `rx`/`ry`), `line`,
  `polyline`, `polygon`, nested `g`, `transform` on any of them.
- `viewBox` other than 24 × 24 is scaled into the 24 box, preserving aspect
  ratio, centred.
- Inherited presentation attributes (`fill`, `stroke`, `stroke-width`,
  `fill-rule`) resolve per element. Elements with `stroke="none"` and
  `fill="none"` are dropped (Tabler's invisible bounding path).
- Path data, including arcs, is flattened to polylines; subpaths split at
  `M`.
- Unsupported content (`text`, `image`, `use`, gradients, filters, masks,
  `clipPath`) is an error for that icon, reported with file and element; the
  CLI continues with the other icons and exits non-zero.

Classification:

- **Stroked, open subpath** → `lines`.
- **Stroked, closed subpath:** a body (hatched) when its area is at least a
  threshold and it is not inside another body; otherwise a closed line. A
  subpath without `Z` that ends within 0.05 of its start counts as closed
  (builder's call, recorded here: Tabler draws its loops without `Z`, and
  Lucide's `settings` ends a few thousandths short of its start).
- **Filled shape:** its filled region, computed exactly under the element's
  fill rule (the Clipper library's union with that fill type, which handles
  nested, crossing and self-crossing rings), becomes bodies with holes;
  holes stay unhatched. A region smaller than the body threshold stays a
  solid fill (builder's call, recorded here). A `line` element, or a shape
  whose filled region is empty, is handled by its stroke alone. Tiny
  circles become `dots`, filled or stroked (builder's call, recorded here:
  Lucide draws its dots as stroked circles of radius 1).
- **Limits:** a point outside [−48, 72] after normalisation, or more than
  20 000 flattened points in one icon, fails that icon. So do more than
  20 000 vertices of filled regions, and a filled shape whose segments
  cross more than 50 000 times (counted before Clipper runs). Region
  nesting is rebuilt by containment, not read from Clipper's tree (which
  misplaces holes that share an edge with their outer). A filled contour that touches itself
  (a figure-eight) is split into simple regions only when that is cheap (at
  most 5 000 points and 1 000 contacts) and the split checks out (the same
  coverage as the plain union, no degenerate contours); otherwise it stays one region of the same
  area (builder's call, recorded here: Clipper's StrictlySimple grows much
  faster than linearly and misses some contacts).
- **Stroke width:** the source width scales the style's line widths (Lucide
  and Tabler use 2).

The thresholds are the builder's to tune on the preview sheet. Tuned
(2026-12-06): the body threshold is 30 units² (was 12; a circle of radius
3), because hatching a smaller shape reads as a grey blob at 16 px: Tabler
`share`'s circles stay outlines and the toes of Tabler filled `paw` stay
solid ink. Dots stay at radius 1.25 and below. Per-icon
overrides in the config: `hatch: "none" | "all" | number[]` (subpath
indices, as `preview --indices` shows them).

### Packs

| Pack id | npm package (user installs) | Files |
|---|---|---|
| `lucide` | `lucide-static` | `icons/<name>.svg` |
| `tabler` | `@tabler/icons` | `icons/outline/<name>.svg` |
| `tabler-filled` | `@tabler/icons` | `icons/filled/<name>.svg` |
| `custom` | none | the config's `custom.dir`, `<name>.svg` |

Adapters resolve the package from the user's project; a missing package is
an error with the install command. The generated manifest records each
pack's version.

### Config

`pen-icons.config.ts` (also `.js`, `.mjs`, `.json`), typed by a
`defineConfig` helper:

```ts
import { defineConfig } from "pen-icons";

export default defineConfig({
    style: "pen",
    settings: { wobble: 0.25, hatch: { angle: 45 } },
    seed: "my-app",
    sizes: [16, 24],
    icons: {
        lucide: ["calendar", "settings", "chevron-right"],
        "tabler-filled": ["heart"],
        custom: ["logo"],
    },
    custom: { dir: "./icons-src" },
    overrides: { "lucide/calendar": { hatch: "none" } },
    out: { dir: "./src/icons", targets: ["svg", "react", "react-native"] },
});
```

`icons` may list `"*"` for a whole pack. The config carries a schema
version. Loading `.ts` under Node is the builder's call (a small loader
dependency is acceptable).

Icon names, from a list or from a pack's files, must match
`^[A-Za-z0-9][A-Za-z0-9_-]*$`; a custom file that does not is a failure.

### CLI

- `pen-icons generate [--check]`: draws everything, writes only changed
  files, removes files of icons no longer listed, writes the manifest and the
  licence notice. If any icon or pack fails, it writes and removes nothing
  and exits non-zero (all or nothing). `--check` writes nothing and exits
  non-zero on any difference. A file is removed only when the previous
  manifest lists it in canonical form, it is a regular file inside
  `out.dir` reached without symlinks, and its first line is exactly the
  generated header for its format; an existing file without that header is
  never overwritten.
- `pen-icons preview`: writes a static HTML contact sheet of the configured
  icons at 16, 20, 24 and 32 px, light and dark, with subpath indices on
  demand. Needed to tune the importer, and useful to users. It reports the
  same icon failures as `generate` and exits 1 on any.
- `pen-icons tune [--config <file>] [--port <n>] [--no-open]`: serves the configurator, built
  into the package (`dist/configurator/`), on `127.0.0.1` (a free port unless
  `--port`), with a per-run token, and opens it with the config's style,
  settings, seed and icon list in the URL. The page saves the tuned config
  back after showing its diff (the old file kept as `<name>.bak`,
  `<name>.bak-2`, …) and stops `tune` with Done
  ([the configurator spec](2026-12-09-pen-icons-configurator-design.md)).
  Changed 2026-12-09: it used to open the hosted page; `--url` is gone.
- Every command prints one line naming Pen Icons and its website.

### Outputs

Under `out.dir`:

- `svg/<pack>/<name>.svg`, ink `currentColor`: the drawing for the largest
  size (or the only drawing). With `sizes`, each other size is written beside
  it as `<name>.<size>.svg` (builder's call, recorded here: the base path
  never changes when `sizes` is added or removed).
- `react/<pack>/<name>.tsx`: a component taking `size`, `color`, `title`,
  `className`, `style` and other SVG props; inline SVG; no runtime
  dependency beyond React.
- `react-native/<pack>/<name>.tsx`: the same over `react-native-svg`, `color`
  defaulting to black (React Native has no inherited colour).
- `index.ts` per component target, re-exporting every icon (the `svg`
  target has none; builder's call, recorded here). Generated imports are
  extensionless: the output is for bundlers (Vite, webpack, Metro, Next),
  not for Node's own ESM resolution.
- Components prefix their clip and mask ids per instance (`useId`), so an
  icon rendered twice on one page never repeats an id. Standalone SVG files
  keep their fixed ids.
- `pen-icons.manifest.json` (config hash, pack versions, package version,
  the files it owns) and `NOTICE.md` (Pen Icons, then each pack used with
  the full text of its installed `LICENSE`).
- Each generated file starts with a header: generated by Pen Icons, do not
  edit, the website URL. The manifest carries it as its first property,
  `generatedBy`.

### Style interface

```ts
interface Style<S> {
    name: string;
    defaults: S;
    validate(raw: unknown, path: string): S;
    lineWidth(settings: S): number; // the importer scales source strokes to it
    draw(art: Art, settings: S, ctx: { seed: string; size: number | undefined; idPrefix: string }): string;
    work(art: Art, settings: S, size: number | undefined): number; // estimated points, checked against a budget before draw
}
```

The package's main entry (`pen-icons`) exports only the browser-safe core
and `defineConfig`; Node-only APIs (config loading, packs, generate) are at
`pen-icons/node`.

Plan 1 ships only `pen`. The config's `style` names a registered style.

### URL encoding

`#v=<schema version>&c=<base64url of compact JSON>` of style, settings,
seed, sizes and icon list. Custom SVGs and custom icon names never go into
the URL. Paths in a config (`out.dir`, `custom.dir`) and pack lookup are
relative to the config file's directory. The format is
part of the public contract the website relies on.

## Roadmap

Each is its own plan:

1. **Core, Pen, importer, Lucide/Tabler, config, CLI, outputs** (this design).
2. **Bundler plugins** (approach C): done in plan 2, designed in
   [the plugins spec](2026-12-06-pen-icons-plugins-design.md): Vite, Vitest,
   webpack, Rspack, Rollup, esbuild, Bun, Metro, Next and Jest, each with a
   test project.
3. **More styles:** done in plan 3, designed in
   [the styles spec](2026-12-07-pen-icons-styles-design.md): eleven styles
   beside Pen (`brush`, `dry-brush`, `pencil`, `rough`, `spatter`, `neon`,
   `constellation`, `cut-paper`, `stamp`, `pixelate`, `wind`), all shipped.
4. **Web configurator** (plan 4, brought forward 2026-12-09): done in plan 4,
   designed in [the configurator spec](2026-12-09-pen-icons-configurator-design.md);
   `tune` serves it from the package. Hosted at
   `https://pen-icons.bearingkind.com` since 2026-12-10 (Cloudflare Workers
   static assets; `bun run site:deploy`).
5. **Filled pack adapters:** Material Symbols, Phosphor, Font Awesome Free,
   Heroicons. Moved to very late (owner, 2026-12-09).
6. **BearingKind adopts the package** for its own icons, in BearingKind's
   repo, verified by its existing `export.ts --check`.

Off the list: **hover animation** (plan 5, an experiment the owner chose on
2026-12-10), done, designed in
[the animation spec](2026-12-10-pen-icons-animation-design.md). The `animate`
config key and the React `animate` prop; React Native stays still for now.

First npm release after plans 1–5, and after the React Native output has
been seen on a device (clip paths with holes are the risk; tests can only
type-check that target): the generated React Native component for the
`ring` fixture (`tests/fixtures/custom/ring.svg`, a filled circle with a
hole) must show the hole empty and hatching only on the ring, matching its
SVG output. Seen on an iPhone 15 Pro on 2026-12-07 (Pen, Release build of
the device fixture `tests/device/`): hole empty, hatching only on the ring,
matching the comparison sheet.

## Left to the builder

- Repository layout (one package or a small workspace), build tool for the
  Node CLI, lint and format setup.
- SVG/XML and path parsing: own code or small, well-known dependencies.
- Importer thresholds and the size-variant curve, tuned on the preview sheet.
- Component naming details (PascalCase rules for names like `tabler-filled`
  `heart` → `TablerFilledHeart`).
- Error message wording, CLI flags beyond those named here.
