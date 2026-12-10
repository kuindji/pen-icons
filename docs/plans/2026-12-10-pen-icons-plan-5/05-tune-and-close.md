# Section 5: Tuning with the owner, README, close

**Start here.** Read the animation spec, the handoff entries of sections 1–4,
`README.md` (its "Settings", "Styles" and React sections), and
`configurator/README.md` if present.

---

### Task 10: Defaults with the owner

**Files:**
- Modify (only as the owner decides): `src/animate/settings.ts` (`ANIMATE_DEFAULTS`, `ANIMATE_RANGES`), `src/animate/draw.ts` (`BOIL_MAX_PX`), `src/animate/css.ts` (base cycles, depths, keyframe shapes), and their tests' pinned values
- Modify: `docs/specs/2026-12-10-pen-icons-animation-design.md` ("Decided by the owner")

- [ ] **Step 1: Measure** before showing anything: draw every Lucide, Tabler and Tabler filled icon with `animate: ANIMATE_DEFAULTS` at sizes `[16, 24, 48]` for every style (one style at a time, heavy runs one at a time) and record per style the median and maximum `animated` length and any dropped animations (Review Focus 5). Any drop means the budget question goes to the owner in Step 2.
- [ ] **Step 2: Show the owner** the bench over HTTP (`bun run configurator`, registered as a dev server) with animation on and "play all", once with sizes `[16, 24, 48]` (each size its own drawing) and once without sizes (one drawing shown at every size, so boil scales with the display size), and ask, one style group at a time (boil, then flicker, twinkle, flow): is the default strength barely noticeable at 16, 24 and 48 px, light and dark? Is the speed right? Does the maximum look like the most anyone would want? Do not change values without the owner's answer.
- [ ] **Step 3: Apply** the owner's values, update the pinned test values, record each decision with its date in the spec's "Decided by the owner". If the defaults, ranges or the warp changed, re-run Step 1's survey.
- [ ] **Step 4: Run** `bun test ./tests && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: animation defaults tuned with the owner`.

### Task 11: README and close

**Files:**
- Modify: `README.md`, `docs/specs/2026-12-02-pen-icons-design.md` (Roadmap: a line noting plan 5, the animation experiment, done, with a link to its spec), `docs/specs/2026-12-10-pen-icons-animation-design.md` (status: built in plan 5, last code commit), `docs/plans/2026-12-10-pen-icons-plan-5/handoff.md`

- [ ] **Step 1: README "Animation" section** after "Styles": the config key with both settings, defaults and ranges (from `ANIMATE_DEFAULTS`/`ANIMATE_RANGES`, not retyped by hand where a script already writes tables), the per-style table (flicker, twinkle, flow, boil, none), the React prop with a hover example (`const [hover, setHover] = useState(false)` on a button), plain SVG (inline the file, toggle `data-pi-animate` on the `<svg>`; `<img>` doesn't animate), reduced motion, React Native not yet, markup cost (about 3× for boil, only with `animate`).
- [ ] **Step 2: Run** `bun test ./tests && bun run typecheck && bun run build`. Expected: PASS.
- [ ] **Step 3: Whole-plan Codex review** (gpt-6.2-sol, `codex-review` skill, Mode B over the plan's commits, in the background); verify each finding, fix confirmed ones with tests.
- [ ] **Step 4: Handoff entry** closing the plan: last commit, the numbers from Task 10 Step 1, the owner's decisions, what remains (React Native animation; redeploying the hosted configurator with `bun run site:deploy`, which only happens if the owner asks for it).
- [ ] **Step 5: Commit and push** `docs: plan 5 closed (hover animation)`.
