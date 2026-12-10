# Pen Icons animation: design

Date: 2026-12-10. Status: built in plan 5 (design approved by the owner on
2026-12-10; last code commit `488e5e5`).

An experiment the owner chose on 2026-12-10, after the configurator. It is not
on the main spec's roadmap. The npm release still waits for other apps
(MailTray, TaskTray, Journal) to ship on bearingkind.com, so this lands in an
unreleased package.

## Intent

UI icons that "live a little" while the app says so. An app writes
`<X animate={isHovered} />`. While `animate` is true the icon loops a quiet
motion, and when it turns false the icon is at rest. There's no intro or outro
and nothing happens on click. The app owns the state, so the same switch
works for hover, focus, a selected row or the iPad pointer.

The owner would use it on their own sites, and it makes the package more
attractive once it is public. bearingkind.com already does the same thing by
hand: its Pen underline and glyph rule "boil" on hover, stacking three
inkings and showing each for a third of a 937.5 ms cycle
(`journal/web/bearingkind/src/site.css`, `pen-boil`).

## Goals

- One animation per style, chosen because the style suggests it (owner
  agreed, 2026-12-10):

  | Style | Animation |
  |---|---|
  | Neon | **flicker**: a slight, uneven pulse of the glow |
  | Constellation | **twinkle**: a few stars dim and brighten, out of step |
  | Wind | **flow**: the streaks move downwind |
  | Pen, Pencil, Brush, Dry brush, Rough, Spatter, Stamp, Cut paper | **boil**: the drawing wobbles slightly, as if redrawn |
  | Pixelate | none: `animate` is accepted and does nothing |

- Barely noticeable by default, adjustable up to clearly visible: a
  `strength` setting and a `speed` setting in the config.
- The animation is a loop with no start or end transition. Turning
  `animate` off shows the rest frame on the next paint.
- Outputs: React components (`animate` prop) and plain SVG files (an
  attribute the page toggles on the inlined `<svg>`). The bundler plugins get
  it for free because they print the same components.
- The configurator tunes `strength` and `speed` live, and its grid and focus
  drawer play the animation.

## Non-goals

- React Native animation. The RN component accepts `animate` (so shared code
  type-checks) and draws the rest frame. A later step once the look is
  settled.
- Entrance or exit animations, click feedback, draw-on.
- Choosing an animation per icon or per instance, or more than one
  animation per style.
- Animating a plain SVG used through `<img>` or `?url`. Only inline SVG
  can be toggled.

## Anti-goals

- **Drawing changes for configs without `animate`.** Without the key,
  every drawing and every plain SVG file is byte for byte what it is today.
  Component files change in one place only: the prop described under
  Outputs.
- **Motion for people who asked for none.** Under
  `prefers-reduced-motion: reduce` the icon stays at rest whatever
  `animate` says.
- **Runtime JavaScript for the motion.** CSS drives it. The component only
  switches an attribute.
- **Motion that reads as a glitch or a blur.** Boil moves vector geometry, so
  frames stay crisp at 16 px. They are not pixel filters.
- **Wind streaks touching other ink** while they move. At rest the renderer
  keeps them 0.8 units clear of other ink, and the motion must keep that
  true.
- **Breaking the configurator's promise.** The page draws byte for byte
  what `generate` writes, frames included.

## Constraints

- Owner's tooling: Bun, TypeScript, no `any`, tests on behaviour.
- The core stays browser-safe. The configurator's worker uses the same entry
  to build frames.
- `markupTree` (`src/generate/markup.ts`) accepts only `defs, g, path,
  circle, ellipse, rect, clipPath, mask` and rejects `style` and `class`
  attributes. Anything the animation adds to a style's markup must get
  through it. The animation's own CSS is added by the targets, outside the
  style's markup.
- Every element of a drawing carries ids with the drawing's `idPrefix`, and
  the React output swaps that prefix for a `useId` value. Frames duplicate
  `defs` (clip paths, masks), so each frame needs its own ids that the same
  substitution still covers.
- React peer range is `>=18`, so a solution can't depend on React 19's
  `<style>` hoisting.
- Budgets (`src/draw.ts`): `WORK_BUDGET` 200 000 points and `MARKUP_BUDGET`
  262 144 characters per drawing.

## Approaches

- **A. Frames and tags baked when icons are generated** (chosen, 2026-12-10;
  the owner left the how to Claude). Boil frames are the drawing pushed
  through a small seeded warp. Flicker, twinkle and flow are CSS on parts
  the renderer tags. Pros: vector-crisp at 16 px, no runtime script, and
  every path that prints components (generate, plugins, configurator)
  inherits it. Cons: a boiling icon is about 3× the markup, but only when
  `animate` is configured.
- **B. An SVG filter at runtime** (turbulence displacement switched between
  seeds). Tiny markup, but it warps pixels, so a 24 px icon shimmers blurry
  instead of looking redrawn. It's also costly with many icons on screen
  and does nothing for flicker, twinkle or flow. Rejected.
- **C. Redraw live in the browser.** It ships the drawing engine to every
  user, and the main spec rules out a runtime-drawing component. Rejected.

## Design

### Config

A new top-level key, `animate`:

```ts
animate?: { strength?: number; speed?: number };
```

- **Absent:** no animation markup at all (the anti-goal above).
- **Present** (even `{}`): animation markup is generated with defaults for
  missing fields.
- `strength`: how far things move, or how deep the flicker and twinkle go.
  It is a unitless 0–1 range with a low default. Each animation maps it to
  its own quantity, defined so that one strength looks about equally strong
  at every size: boil amplitude is set in pixels, not icon units.
- `speed`: cycles per second, or a cycle length. Builder's call which,
  with a range and a default near the site's 937.5 ms boil.
- Wherever the style choice and settings go, `animate` goes too:
  - `ConfigCommon` / `ResolvedConfig`, `CONFIG_KEYS` and `resolveConfig`
    with a validator (`src/config/schema.ts`);
  - `configHashInput` (`src/config/hash.ts`), since it changes output;
  - the tune URL payload (`src/config/url.ts`: `TunePayload`,
    `PAYLOAD_KEYS`, `tunePayload`, `validateTunePayload`), as an optional
    key, so links made before the change still decode;
  - the save path (`withTuned`, `fileObject` in `src/config/source.ts`), so
    `tune` writes it.

### Drawing

`drawIcon` takes the resolved `animate`. When it is set, each drawing (every
size) carries the rest body plus what its style's animation needs. The rest
body is the drawing as it is today.

- **Boil:** two more frames, each the rest body passed through a warp. The
  warp is a smooth seeded displacement field over the 24-unit box, at
  amplitude ∝ `strength` (in pixels at that drawing's size), with a
  different field per frame. One module, shared by all eight boiling
  styles, written against the markup styles emit:
  - absolute and relative path commands (`M C L Z h v l m a`, compact
    implicit line-tos), with arcs moving their endpoints;
  - `circle`/`ellipse` centres, including the `rotate(a x y)` pivot;
  - clip and mask geometry inside `defs`, warped by the same field as the
    frame so hatching stays inside its shape;
  - Pen's and Pencil's clip `rect`s become warped paths, and Cut paper's
    `translate(…)` shadow is warped in its own coordinates;
  - full-canvas mask background `rect`s are left alone.

  The rest frame is frame 0. Frames are seeded from the icon's seed, so
  generation stays deterministic.
- **Flicker** (Neon): the glow paths, one per tube width, are tagged. CSS
  varies their opacity on an uneven loop whose depth comes from `strength`.
  The core tubes stay steady.
- **Twinkle** (Constellation): today all stars share one `path`. With
  `animate` set, the renderer splits them into a few groups (deterministic
  from the seed), each tagged. CSS dims each group in turn. With `animate`
  absent the renderer's output is unchanged.
- **Flow** (Wind): the streak paths are tagged. CSS moves a dash pattern
  along them, downwind. Every streak already runs downwind from its start,
  and a dash only shows parts of the streak's own length, so a streak never
  grows past its rest extent and never nears other ink. Browsers restart a
  dash pattern at each subpath, so streaks sharing a path would move in
  lockstep. With `animate` set, the renderer therefore splits each
  width-and-opacity path into a few phase groups (deterministic from the
  seed), each with its own delay, as Twinkle does with stars. Without
  `animate`, Wind's output is unchanged. The plain icon drawn over the
  streaks stays still.
- **Pixelate:** nothing added.

Tags have to survive `markupTree`. How they are written (a new allowed
attribute such as `data-pi`, mapped to what each target needs) is the
builder's call.

Budgets: the work and markup budgets keep applying to the rest frame as
today. Frames are reported separately (the configurator's stats show the
total), and frames that would push past the markup budget drop the boil for
that drawing with a warning; it does not fail. Whether to count frames in
`WORK_BUDGET` is the builder's call. The warp is cheap next to drawing.

### Outputs

- **The prop, always:** `animate?: boolean` is in `PenIconProps` (React
  and RN types, `TYPES` in `src/generate/targets.ts`, the `.d.ts` stubs in
  `src/virtual/`, `build-static.ts`) and every component destructures it,
  whatever the config says. Without that, the plugins' static types (built
  without reading any config) couldn't offer the prop, and a component
  built without `animate` configured would spread it onto `<svg>`, where
  React warns. So `types.ts`, the component files and their goldens change
  once for everyone. Without `animate` configured the prop does nothing.
- **React:** with `animate` configured, the
  component writes a marker attribute (`data-pi-animate`) on the root
  `<svg>` while `animate` is true. The root always carries an animation key
  (`data-pi-a`, from the kind and the settings), the drawing holds its
  frames or tagged parts, and one `<style>` element holds the keyframes and
  rules. Keyframe names and selectors are scoped by the key, so icons with
  different settings on one page never match each other's rules, and
  repeated identical CSS costs nothing. The rules are scoped to the
  marker and wrapped in `prefers-reduced-motion: no-preference`. Boil
  frames are stacked and shown one at a time with a `step-end` opacity
  animation (the site uses visibility; opacity keeps an `<svg>` the app
  hides hidden). With `animate` not configured, the component is exactly
  today's.
- **React Native:** accepts and ignores `animate`, and emits the rest frame
  only (no frames, no style).
- **Plain SVG files:** with `animate` configured, the file holds the frames
  or tags and the `<style>`. Inlined in a page, setting the same marker
  attribute on the root starts it. The README documents the attribute.
- Changes go through `describeComponent` / `ROOT`, so the bundler plugins
  (`src/plugin/modules.ts`, which reuses them) need no separate work.

### Configurator

- An "Animation" section in the panel, built by hand like seed and sizes:
  on/off (adds or removes the `animate` key), `strength`, `speed`.
- Grid cells and the focus drawer's specimen and swatches play the
  animation while hovered. A panel toggle, "play all", animates every cell
  at once for tuning (Claude's call: it makes judging strength across a
  whole set possible).
- The worker builds frames with the core (`drawIcon` with `animate`), so
  the page matches `generate`. The draw job (`configurator/src/draw-job.ts`)
  gains `animate`. The grid's `drawingSvg` re-prefixes ids, so it must also
  re-prefix the frames' ids and the rule names.
- Stats show markup with frames.
- Save and download carry `animate`, through the payload and `withTuned`.

## Testing

- A config without `animate`: every drawing and SVG golden is unchanged
  (the anti-goal). Component goldens change only by the prop.
- The warp: identity at strength 0; every command and element kind above
  survives a round trip through `markupTree`; frames are deterministic;
  clip and mask ids stay unique per frame.
- Each target with `animate` configured compiles and type-checks (the
  existing test projects), and the rules are scoped to the marker and to
  reduced motion.
- Wind: no streak's flow extent leaves its rest extent.
- Config: validation, URL round trip (with and without `animate`; old
  links decode), save writes the key.
- Owner's look: a sheet or the configurator with each animation at the
  default and at maximum, at 16, 24 and 48 px, light and dark.

## Decided by the owner

- 2026-12-10: the experiment is hover animation, looping while
  `animate` is true, barely noticeable by default and configurable; API
  `<X animate={isHovered} />`; add it to the configurator.
- 2026-12-10: the per-style table above (flicker, twinkle, flow, boil,
  none for Pixelate).
- 2026-12-10, on the bench: the defaults stay (strength 0.25, speed 1;
  ranges strength 0–1, speed 0.25–4; boil at most 1 px at the drawn size)
  and the markup budget stays 262,144 characters. Over it, at most two
  icons per boil style draw still with a warning (mostly
  `tabler-filled/brand-signal`). The on/off control became a switch: the
  owner read an "Off" button as the way to turn it off.

## Claude's calls (for the owner to check)

- Approach A (frames and tags baked at generate time).
- Web first; React Native accepts the prop and stays still.
- The `animate` prop is always typed and always taken out of `...props`,
  so component files change once even without the config key (drawings
  and SVG files don't).
- Wind's streaks are split into phase groups when `animate` is set, so they
  don't flow in lockstep.
- `animate` absent means no extra output at all.
- Boil is a geometric warp of the rest drawing, not a redraw with a new
  seed. A new seed would change the whole drawing, too much for "barely
  noticeable".
- The configurator's "play all" toggle.

## Left to the builder

- The warp field (noise type, its scale in the 24-unit box), the default
  strength and speed and their ranges, the frame count (2 more frames, as on
  the site, unless tuning says otherwise). The owner judges the defaults in
  the configurator.
- How tags and the marker attribute are spelled, and how `markupTree`
  carries them.
- Flicker's and twinkle's keyframe shapes, twinkle's group count.
- The configurator section's layout, within the page's existing look.
