# Pen Icons: more styles (plan 3)

Date: 2026-12-07. Status: approved by the owner on 2026-12-07. Plan 3 done (2026-12-08, 61e10ca): all
eleven styles shipped, none dropped.

Extends [the main design](2026-12-02-pen-icons-design.md) (Roadmap item 3).
Everything there still holds unless this document says otherwise:
determinism, no network, no telemetry, no third-party icons in the package,
branding outside the drawings, the legibility bar, Bun for development,
behaviour-only tests, no `any`. [The plugins spec](2026-12-06-pen-icons-plugins-design.md)
is unaffected: a style is a config setting, and every bundler serves
whatever the config's style draws.

## Intent

Pen Icons exists for adoption (main spec, Intent). Pen alone is one look; a
developer whose app does not suit a hand-inked pen has nothing to take.
Plan 3 adds eleven styles that are each a different look, not Pen with other
settings, and more "artistic" than a change of ink: a style may break and
redraw the icon's lines as long as the symbol stays recognisable. All of
them stay one ink colour, so components keep taking their colour from
`currentColor` (React) or `color` (React Native).

## Goals

1. Eleven new styles beside Pen, each selectable with the config's `style`
   and tunable with its own `settings`, on every target (SVG files, React,
   React Native), from the CLI and from every bundler plugin.
2. Each style reads at 16 px: the owner signs it off on the legibility
   sample, as the main spec requires of later styles.
3. Each style is deterministic, seeded like Pen (`<seed>/<pack>/<name>`), and
   byte-identical across Bun, Node and browsers.
4. A comparison sheet that shows one set of icons in every style, so the
   owner (and later users) can compare styles side by side.

## Non-goals

More than one style per config (one `style` per project, as today); a
per-icon or per-pack style; colour (a second ink, gradients); SVG filters
(`feTurbulence`, blur); raster output; changing Pen or its drawings; the web
configurator's controls for the new settings (plan 5 reads them from the
core, see Design).

## Anti-goals

- A style that is Pen with different settings (the owner rejected Marker for
  this: "basically the same, but filled").
- A style whose icons stop being recognisable, or that does not read at
  16 px on the sample.
- A style that needs a second colour, a filter, or anything React Native's
  `react-native-svg` cannot draw.
- Output that differs between engines or runs.
- Generated files so large that a project of a few hundred icons notices
  them (see Budgets).

## Approaches considered

**Which styles** (owner, 2026-12-07, judged on throwaway sketches served
locally: four rounds, 25 candidates, 11 kept). A sheet of the sketches, with
the pack's own icon and Pen beside them, is the visual reference for this
spec (see Reference). Rejected: Marker (Pen, filled); Technical, Woodcut,
Watercolor, Engraving, Calligraphy, Stipple, Chalk (round 2: "not artistic
enough"); One line, Cubist, Embroidery (round 3); Extrude, Long shadow,
Stained glass, Trace contour (round 4).

**How to build them** (owner, 2026-12-07):

- **A. One spec, one plan, all eleven.** A foundation section, then one
  section per style, each ending with the owner's sign-off. **Chosen**: the
  sections are independent, and one spec keeps settings, sizes and budgets
  consistent across the styles.
- B. One spec, two plans (stroke styles, then effect styles): a shorter first
  plan, at the cost of a second plan and review cycle.
- C. A style toolkit first, each style then a mix of its effects: less code
  per style, but a framework shaped by eleven guesses before any style is
  signed off. In A, shared helpers grow in the first section that needs
  them.

## Decided by the owner (2026-12-07)

- The eleven styles below, Pen staying the default.
- Styles may break and change the drawing's lines, as long as the symbol is
  still recognisable. One colour only.
- Approach A.
- Filled icons stay solid in every style but Neon (see Filled shapes).
- Brush signed off by the owner (2026-12-07) at commit 5b9b59e (first at bb374ea, again after the review fixes): defaults width 2.2, pressure 0.55, taper 1.6, wobble 0.14, wash 0.22. The whole-plan review changed its drawing at 61e10ca (a solid's edge is also clipped off a hole that lies near a slanted outer edge, not only near the outer ring's box; Tabler filled `gift` and `file-spreadsheet` gain the clip, unchanged to the eye on the sheets): signed off in advance by the owner (2026-12-08), to be reviewed, at commit 61e10ca. Simulator check passed (2026-12-09, iPhone 18 Pro Max simulator: the drawings match the comparison sheet); iPhone re-check pending.
- Dry brush signed off by the owner (2026-12-08) at commit fd52a11 (first at 0602df7, again after the review fixes; confirmed again at 7668ff7, where Pencil's review also kept its scrub out of holes): defaults width 2.4, fibres 5, dryness 0.5, gap 0.1, wobble 0.22.
- Pencil signed off by the owner (2026-12-08) at commit 7668ff7 (first at cb8429a, again after the review fixes): defaults width 0.85, passes 3, wobble 0.28, shading angle 65, spacing 0.9, layers 2, width 0.45, opacity 0.32, coverage 0.6.
- Rough signed off by the owner (2026-12-08) at commit ba8d0b3: defaults width 1.2, passes 2, roughness 0.6, overshoot 0.55, scribble angle 139, spacing 1.6, width 0.55, opacity 0.75. Owner-approved: passes drift slowly (inertia 0.85, a 1.5-unit step) so they miss each other; the scribble turns at the body's edge; overshoot at most a quarter of a line's length and jitter at most a tenth of its box, so dots and small loops keep their shape; at 16 px the one pass is 1.4 × the width.
- Spatter signed off by the owner (2026-12-08) at commit e5d94e9 (first at 91b8d38, again after the review fixes): defaults width 1.6, core 0.7, spread 1.8, density 6, drop 0.42, opacity 0.8, body density 1.6, coverage 0.55. Owner-approved: the body spray thins linearly to none at its left edge; droplets the core hides are left out and droplet paths written in compact numbers; a loop whose hole would be narrower than its core is a blot; a solid's spray never lands inside any of its rings (a gap between two solids, as in custom `crossing`, can catch some); Tabler's markup median at 2.5 × Pen's (16 429 against 6 524) accepted.
- Neon signed off by the owner (2026-12-08) at commit 87ce15f (first at 66beb00, again after the review fixes): defaults width 2.1, wall 0.5, bend 52, glow width 2.6, glow opacity 0.13. Owner-approved: a bend turning at most 160° is a mitred seam (both runs reach the bend and are cut along its bisector, 0.35 apart between the walls, the outer corner reaching at most half the tube's width past it), so tubes never cross there; a loop opens at a seam with a 0.8 gap; a curve tighter than the tube's half width that turns more than `bend` (a small rounded tip) is one sharp corner; a line's own ends and a sharper bend are round, pulled back 0.4 (or 20 % of a short run); a loop too small to open is one ring of the tube's outer side.
- Constellation signed off by the owner (2026-12-08) at commit 04ede7f (first at f58b7ff, again after the review fixes): defaults width 1.0, detail 0.7, star 1.1, link width 0.6, link opacity 0.75, tint 0.25. Owner-approved: a stroke's stars closer than 1.6 × `star` are one star (the links keep every key point); a loop within its stroke's width or that gap of its box's centre is a dot (a stroked one a star of 1.8 × its reach plus half its width, a tinted one its tint and one star, a small hole its outline only, kept empty); at 16 px links are 1.8 × heavier (planned 1.5), their opacity raised to 0.85 (0 stays 0), and the tint 1.4 × stronger; the simplification's operation cap is charged to `work` as cap ÷ 16, like the coverage index's visits.
- Cut paper signed off by the owner (2026-12-08) at commit 87a30b5 (first at c6d1019, again after the review fixes): defaults width 2.0, tear 0.4, tilt 6, shift 0.6, shadow x 0.7, y 0.9, opacity 0.25. Owner-approved: an outlined (not filled) body's paper is grown to its stroke's outer edge (its rings united with the band the stroke covers), so it matches the source's footprint and a line ending at its frame is a slit, not a nub; fills and dots inside a piece are cut out of it like lines (each drawn outside the pieces only); a dot drawn as a stroke (no longer than half its width) is punched out round at 0.85 × its width; strip edges tear at 0.7 × `tear` (planned 0.4); touching pieces join (one ink: no shadow can part them); strips have no shadow, each strip its own path; a paper outline far larger than its pieces fails as too complex.
- Stamp signed off in advance by the owner (2026-12-08), to be reviewed, at commit 97ab6f8 (first at c3ceee9, again after the review fixes): defaults width 2.4, wear 0.22, speckles 140, speck 0.4, patch 0.35 (as planned). Deviations chosen on the sheets: a stroke no longer than half its width (a dot drawn as a stroke) is a round disc at 1.15 × half its width, not the square its caps would make; a mark wears at most a quarter of its box, so a dot or tiny loop keeps its shape; a solid wears its outer ring only, its other rings drawn exactly through their own points, and the rings inside the outer one clipped out (a ring outside it is an island and stays); strokes of one width share one path (in the order their widths first appear); the mask is left out when speckles and patch are both 0. Simulator check passed (2026-12-09, iPhone 18 Pro Max simulator: masks, holes, overlaps and opacities match the comparison sheet); iPhone check pending.
- Pixelate signed off in advance by the owner (2026-12-08), to be reviewed, at commit acf08aa (first at 92369cc; the review fixes leave every sample and spot drawing unchanged): defaults width 2.0, grid 16, coverage 0.5 (planned 0.4). Seedless. Deviations chosen on the sheets: coverage 0.5, so a cell is inked when a majority (3) of its 5 samples are, which keeps small cut-outs in filled icons open (Tabler filled clock hands, keyboard keys, circle-plus) and outline strokes at one weight (0.4 filled them in); a filled body is its even-odd region only, its ring not stroked as well (so a filled pack is not grown by half a stroke); every stroke and dot is tested at least √2/4 of a cell each side (the farthest any point lies from a sample), so none slips between the samples; when no cell reaches `coverage` but some sample is inked, the cells with the most inked samples are inked, so a thin icon at a high coverage is not blank; the grid stays the setting at 24 px (16 cells, 1.5 px each, not pixel-aligned there), since the grid is the style's look; a `clear` region erases by winding number (nonzero), as the other styles' masks do. Simulator check passed (2026-12-09, iPhone 18 Pro Max simulator: masks, holes, overlaps and opacities match the comparison sheet); iPhone check pending.
- Wind signed off in advance by the owner (2026-12-08), to be reviewed, at commit 61e10ca (first at 9a6cdf4, again after the review fixes at f991c69 and 6810602; the whole-plan review at 61e10ca drops a streak whose edges leave it no room, which was written backward (`h-.6`, `h-.4`): the golden custom `crossing`, and on the sheets Lucide `mouth` and `wallet`, Tabler `octahedron`): defaults width 1.8, direction 0, scale 0.84, streaks spacing 0.45, density 0.65, length 7, opacity 0.6 (as planned). Deviations chosen on the sheets: the plain icon is written as straight segments through the importer's points (it inks exactly what the coverage test samples); a streak that would reach other ink (inside a hole, between parts, Lucide `settings`' teeth) runs at most half the way there and stops 0.8 short of it, so holes and gaps stay open; streaks stop at the box's edge; at 16 px (blended from 20 px) the rows are at least 1.5 units apart (one pixel, planned spacing × 2) with density × 0.6 (planned 0.75), length kept (planned × 0.6, which left the streaks too short to see), opacity + 0.2, scale 0.9 (as planned), each streak starting 1 unit past its edge (attached streaks read as part of the glyph: Lucide `heading-1`'s 1 became a t), none shorter than 1.8, and none that would reach other ink; a streak's two edges (not only its centre row) keep 0.8 off other ink, so at 16 px no part of a streak touches the icon, and its butt end's corners stay in the box; a `clear` region is masked as straight segments (as the coverage test reads it). Simulator check passed (2026-12-09, iPhone 18 Pro Max simulator: masks, holes, overlaps and opacities match the comparison sheet); iPhone check pending.

## Design

### The styles

Each entry: the style's id (the config's `style` value), its look, how it
treats the importer's geometry (bodies: closed shapes the importer would
hatch; fills; lines; dots), and how it changes at 16 px and below. The
sketches' first-cut settings are a starting point, not a target; the sample
sheet is.

**Stroke styles** (each stroke redrawn; the icon keeps its layout):

- **`brush`**: an ink brush. Strokes swell and taper under drifting
  pressure; bodies get a pale wash (about 22 % ink) under a brushed outline;
  fills solid. Small: almost even width, short tapers.
- **`dry-brush`**: fast gestures. Each stroke is a tapering brush stroke
  that splits into bristle fibres and runs dry toward its end; a closed loop
  is left open, ensō-like (about 86–94 % of the way round, starting at a
  seeded point); dots become brush dabs. Small: no fibres, a smaller gap.
- **`pencil`**: graphite. Two or three light, slightly offset passes per
  line; bodies shaded with layered fine strokes on the shaded side. Small:
  two passes, one shading layer.
- **`rough`**: a loose sketch. Strokes doubled, missing each other and
  overshooting their ends; closed loops overlap instead of closing; bodies
  filled with a zig-zag scribble. Small: one pass, sparser scribble.
- **`spatter`**: sprayed on. A firm core line with an airbrush halo of
  droplets, denser near the line. Small: a thicker core, fewer, larger
  droplets.
- **`neon`**: a bent glass tube. Strokes drawn hollow (an outline of the
  stroke), broken where the tube bends sharply and once on each closed loop,
  with a faint glow (a wide stroke at low opacity). Fills become tube
  outlines, dots small rings. Small: a narrower hollow, the glow kept.
- **`constellation`**: each stroke reduced to its key points (simplified),
  drawn as small stars joined by fine lines; fills a faint tint with stars
  at their corners; dots larger stars. Small: fewer points, bigger stars,
  heavier lines.

**Effect styles** (the icon as a whole is reinterpreted):

- **`cut-paper`**: shapes torn from paper. Bodies are solid with torn edges,
  each turned a few degrees and shifted, over a soft shadow; lines inside a
  body are cut out of it; lines outside are torn paper strips. Small: less
  tilt, finer tears.
- **`stamp`**: a rubber stamp. Heavy, slightly rough strokes, masked by
  speckles where the ink missed and one pale patch where the stamp pressed
  lightly. Small: fewer, larger speckles, a fainter patch.
- **`pixelate`**: the icon redrawn on a grid of square cells (16 × 16 by
  default), a cell inked when enough of it is covered by the plainly drawn
  icon. At 16 px a 16-cell grid is pixel-exact. The seed has little to do
  here (builder's call whether it varies anything).
- **`wind`**: a gust. The icon, drawn plainly and scaled down a little to
  leave room, with streaks trailing off every edge that faces away from the
  wind. Small: fewer, thicker streaks.

### Filled shapes

The importer turns a large filled region (Tabler filled `heart`, a custom
filled logo) into a body, and today nothing records that it was filled. The
owner chose (2026-12-07) to keep such shapes solid, so that a filled pack
still looks filled in every style:

- The importer marks each body that came from a fill; `Art` gains one
  optional field for it (absent means none, so existing `Art`, BearingKind's
  included, keeps its meaning). Pen ignores it and draws exactly as before.
- Each style gives a filled body a solid treatment: Brush, Pencil and Rough
  ink it solid under their own edge; Dry brush scrubs it in with dense
  strokes; Spatter sprays it solid (a filled core, droplets at the edge);
  Constellation tints it inside its stars; Cut paper is solid already;
  Stamp stamps it solid, speckles and all; Pixelate fills every cell it
  covers; Wind draws it solid and streaks off it. Neon is the exception: a
  tube cannot be solid, so a filled shape is a tube outline with a stronger
  glow inside.
- A stroked closed outline (Lucide's calendar frame) is not a filled body and
  keeps the style's body treatment as described above.

### Shared foundation (the first section)

- **Portable math.** Styles use only `src/math.ts` (`hypot`, `sin`, `cos`,
  `atan2`, `PI`) and the basic operators; no `Math.random`, `Math.sin`,
  `Math.atan2`, `Math.hypot`. Randomness is `mulberry32(seedOf(seed))`, one
  stream per drawing, as in Pen. `clipper-lib` may be used for its boolean
  operations only (integer arithmetic); its offsetting (`ClipperOffset`)
  calls `Math.sin`, `Math.atan2` and others and is not used (builder's
  call, from the builder check): stroke outlines and offsets are our own
  code on the portable math. The browser-sandbox test covers every style.
- **The style registry.** `StyleName` and `STYLE_NAMES` grow to twelve; each
  style is a `Style<S>` with its own settings type, defaults, ranges and
  validation (`mergeNumbers` with a `RangeTree`, as Pen), so a misspelt
  setting is an error naming the key path. Settings stay numbers within a
  range (builder's call): a setting that is a count (Pixelate's grid) is
  rounded, a direction (Wind's) is an angle in degrees, so the ranges the
  website reads keep Pen's shape. Each style's defaults and ranges
  are exported from the core entry for the web configurator.
- **Ids.** Every clip path and mask id a style emits starts with the
  drawing's `idPrefix` followed by `-`, so `reprefixIds` and the components'
  per-instance ids keep working unchanged.
- **Filled bodies.** The `Art` field and the importer's marking (see Filled
  shapes) land here, with Pen's drawings unchanged (goldens).
- **Overrides.** The importer still decides which closed shapes are bodies,
  and the `hatch` override (`"none"`, `"all"`, indices) still decides it per
  icon; each style draws its body treatment (wash, shading, scribble, paper)
  on exactly those shapes. `Art.hatch` (the shaded fraction) applies to the
  styles that shade one side (Pen, Pencil, Spatter's halo if it shades).
- **Budgets.** Each style implements `work` (its estimated points, checked
  against the existing budget before drawing). New: a markup budget per
  drawing, so droplets, speckles and fibres cannot make files huge. Builder's
  call on the number, chosen so that every icon of the three packs draws
  within it at default settings, and recorded in this spec. Exceeding either
  budget fails that icon, as today.
- **React Native.** Only elements and attributes `react-native-svg` draws:
  paths, circles, ellipses, groups with transforms, clip paths, masks,
  opacity, dashed strokes. No filters, no patterns, no `shape-rendering`
  reliance. The generated components' element map gains what the styles
  emit (ellipses, for one). Each style section type-checks its React Native
  components, and before the owner's sign-off renders a fixture screen of
  that style on the owner's iPhone with `agent-device` (builder's call: a
  masked or hollowed stroke that react-native-svg draws wrong must be found
  before sign-off, not at release).
- **Comparison sheet.** A development script (not a public command) that
  draws a set of icons in every style at 16, 24 and 48 px, light and dark,
  like the spike's page, for tuning and for the owner. Whether `pen-icons
  preview` also gets a `--style` flag is the builder's call.

### Records (plan 3 close, 2026-12-08)

- **Markup budget:** 262 144 characters per drawing body (`MARKUP_BUDGET`), unchanged through the
  plan; the work budget stays 200 000 points. Every icon of the three packs draws within both in
  every style at default settings, sizes 16 and 24 (`ALL_ICONS=1 bun test ./tests/all-icons.test.ts`
  at 61e10ca).
- **Markup per drawing at default settings** from that run, median / max (the max's icon), Lucide,
  Tabler, Tabler filled:

  | Style | Lucide | Tabler | Tabler filled |
  |---|---|---|---|
  | `pen` | 12 542 / 42 478 (package-open) | 6 524 / 45 153 (percentage-90) | 32 956 / 86 692 (email-stamp) |
  | `brush` | 14 751 / 31 815 (fence) | 12 585 / 36 616 (dice-6) | 20 025 / 138 185 (brand-signal) |
  | `dry-brush` | 11 775 / 35 622 (hop) | 10 985 / 37 205 (laurel-wreath-3) | 30 133 / 151 469 (brand-signal) |
  | `pencil` | 13 017 / 44 693 (puzzle) | 11 085 / 51 047 (dice-6) | 20 975 / 182 478 (brand-signal) |
  | `rough` | 8 312 / 37 494 (puzzle) | 6 148 / 41 672 (dice-6) | 16 100 / 145 842 (brand-signal) |
  | `spatter` | 19 886 / 57 777 (loader-pinwheel) | 16 429 / 63 758 (brand-livewire) | 15 235 / 80 998 (brand-signal) |
  | `neon` | 11 833 / 28 670 (grape) | 10 964 / 31 830 (replace-user) | 14 781 / 63 383 (brand-signal) |
  | `constellation` | 1 431 / 6 757 (grape) | 1 523 / 4 548 (topology-star-ring-3) | 3 424 / 19 255 (brand-signal) |
  | `cut-paper` | 6 174 / 14 919 (fence) | 5 056 / 18 007 (brand-storj) | 7 818 / 53 583 (blender) |
  | `stamp` | 10 113 / 18 690 (hop) | 9 842 / 22 379 (brand-storj) | 12 475 / 53 072 (brand-signal) |
  | `pixelate` | 603 / 1 337 (fence) | 558 / 1 055 (brand-signal) | 425 / 853 (brand-signal) |
  | `wind` | 1 353 / 4 185 (grape) | 1 371 / 4 685 (brand-signal) | 2 056 / 13 409 (brand-signal) |

- **`pen-icons preview`** has no `--style` flag (builder's call, section 1): it draws the config's
  style; the development sheets (`scripts/sample-sheet.ts --style`, `scripts/style-sheet.ts`)
  compare styles.
- **Pixelate is seedless:** the seed varies nothing in it.
- **Dropped styles:** none.

### Sign-off

Per style, the main spec's bar: the legibility sample (`samples/*.json`, 141
icons) at default settings, seed `samples`, sizes 16 and 24, light and dark,
base and sized, plus a spot-check of 100 seeded-random non-sample icons per
pack, all drawing without errors. The owner signs each style off before its
section ends; a style the owner rejects after tuning is dropped from the
plan, not shipped half-liked.

### Config, URL, outputs

- `style` takes any of the twelve ids; `settings` is validated against that
  style. A config that names Pen (or no style) hashes and draws exactly as
  before.
- The tune URL already carries `style` and `settings`; the new ids and their
  settings become part of the URL contract the website reads.
- Generated files, served modules and headers are unchanged apart from the
  drawing.

### Reference

The spike's sketches are throwaway code, but their look is what the owner
approved. Their source and screenshots are in
[2026-12-07-pen-icons-styles-spike/](2026-12-07-pen-icons-styles-spike/README.md)
(owner, 2026-12-07) as a visual reference only, not to be reused as product
code.

## Left to the builder

- Each style's public settings (names, defaults, ranges), its small-size
  curve and its tuning on the sample sheet.
- The markup budget's value.
- Shared helpers and where they live under `src/styles/`.
- Section order within the plan (stroke styles first, effect styles last is
  the expected order).
- Error wording.
