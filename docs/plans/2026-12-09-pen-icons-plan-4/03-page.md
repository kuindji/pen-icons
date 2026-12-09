# Section 3: Page foundation

**Start here.** Read the configurator spec ("State", "The page"), handoff.md,
and the Interfaces of Tasks 3, 4 and 6. Code to read first:
`configurator/` as Section 2 left it, `src/config/url.ts`,
`src/draw.ts` (`drawIcon`, `pickDrawing`, `reprefixIds`),
`src/generate/request.ts` (`drawRequestFor`), `scripts/style-sheet.ts` (how
one drawing is shown at several sizes with its own ids).

Page code lives in `configurator/src/`, imports the core only from
`../../src/index.ts`, uses the DOM lib only (the worker types its own scope
with a small local interface), and keeps logic in pure modules that
`bun test` covers; DOM wiring is checked in the browser (Playwright MCP
against `bun run configurator`).

---

### Task 7: Page state and the fragment

**Files:**
- Create: `configurator/src/state.ts`, `configurator/src/fragment.ts`
- Test: `tests/configurator/fragment.test.ts`

**Interfaces:**
- Consumes: `encodeTuneUrl`, `decodeTuneFragment`, `TunePayload`, `TuneInitial`.
- Produces:
  ```ts
  type Compare = { kind: "none" } | { kind: "defaults" } | { kind: "style"; style: StyleName } | { kind: "pinned"; settings: unknown };
  interface View { set: string; compare: Compare; focus: string | null; targets: Target[]; theme: "both" | "light" | "dark" }
  interface PageState { payload: TunePayload; custom: string[]; view: View }
  function defaultView(targets: Target[]): View; // set "selection", compare none, focus null, theme "both"
  function stateFromInitial(i: TuneInitial): PageState;
  function encodeFragment(s: PageState): string; // `v=1&c=…` exactly as encodeTuneUrl writes them, then `&p=<base64url of canonicalJson(view)>`
  function decodeFragment(fragment: string, fallback: PageState): { state: PageState; error: string | null };
  ```
  `custom` never enters the fragment; on decode it comes from `fallback`. A bad `c` (anything `decodeTuneFragment` throws on) gives `fallback` whole and the thrown message; a good `c` with a bad or missing `p` keeps the payload, takes `fallback.view`, and reports the `p` problem only when `p` was present. A pinned compare's settings are validated against the payload's style (`resolveStyle`); invalid pins fall back to `{ kind: "none" }` with a message.

- [ ] **Step 1: Write failing tests:** encode → decode round trip equals the state (custom taken from the fallback); the encoded string contains no custom name; `c` from `encodeTuneUrl` for the same payload is the same substring; a truncated `c`, an unknown style and a setting out of range each give the fallback and a non-empty error; a bad `p` keeps the payload with error; no `p` keeps the payload without error; an empty fragment gives the fallback without error.
- [ ] **Step 2: Run** `bun test ./tests/configurator/fragment.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both modules.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator state in the URL fragment`.

### Task 8: Drawing worker and scheduler

**Files:**
- Create: `configurator/src/worker.ts`, `configurator/src/scheduler.ts`, `configurator/src/draw-job.ts` (the message types)
- Test: `tests/configurator/scheduler.test.ts`, `tests/configurator/draw-job.test.ts`

**Interfaces:**
- Consumes: `resolveConfig`, `drawRequestFor`, `drawIcon`, `DrawRequest.onWork`.
- Produces:
  ```ts
  type Channel = "main" | "compare" | "bundle";
  interface DrawJob {
      id: number; channel: Channel; style: StyleName; settings: unknown; seed: string;
      sizes: number[] | undefined; idPrefix: string; overrides: Record<string, IconOverride>;
      icons: { pack: PackId; name: string; svg: string }[];
  }
  type DrawReply =
      | { id: number; channel: Channel; key: string; icon: DrawnIcon | null; error: string | null; markup: number[]; work: number[] }
      | { id: number; channel: Channel; done: true };
  function drawOne(job: DrawJob, index: number): DrawReply; // pure: what the worker sends for job.icons[index]
  interface Scheduler { draw(job: Omit<DrawJob, "id">): number; receive(r: DrawReply): DrawReply | null; busy(channel: Channel): boolean }
  function createScheduler(post: (job: DrawJob) => void, nextFrame: (fn: () => void) => void): Scheduler;
  ```
  `drawOne` builds the request with `drawRequestFor(resolveConfig({ style, settings, seed, sizes, overrides, out: { idPrefix } }), pack, name, svg)` plus `onWork`, so a drawing equals `generate`'s; `key` is `<pack>/<name>`; `markup` is each drawing's body length; a failure is `icon: null` and the error's message. The worker answers each job icon by icon, yielding (`setTimeout(0)`) between icons and dropping a job as soon as a newer job of the same channel has arrived. The scheduler gives ids in increasing order, posts at most one job per channel per frame (a newer `draw` in the same frame replaces the unposted one), and `receive` returns `null` for any reply older than the channel's latest id.

- [ ] **Step 1: Write failing tests:** `drawOne` for Lucide `calendar` (fixture SVG), Pen defaults, sizes `[16, 24]`, prefix `pi-lucide-calendar` equals `drawIcon(drawRequestFor(…))` and reports two `markup` and two `work` values; an over-budget icon gives `icon: null` and the budget message; scheduler: three `draw` calls in one frame post once (the last); a reply from an older id is `null` after a newer job posts; `main` and `compare` ids are independent; `busy` is true until the latest job's `done`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/scheduler.test.ts ./tests/configurator/draw-job.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three modules (`worker.ts` is the thin loop around `drawOne`).
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator drawing worker and scheduler`.

### Task 9: The icon grid

**Files:**
- Create: `configurator/src/api.ts`, `configurator/src/grid.ts`, `configurator/src/sets.ts`
- Modify: `configurator/index.html`, `configurator/src/main.ts`
- Test: `tests/configurator/sets.test.ts`

**Interfaces:**
- Consumes: Tasks 7–8, the API routes of Task 4.
- Produces:
  - `api.ts`: `getJson<T>(path: string): Promise<T>`, `postJson<T>(path: string, body: unknown): Promise<T>`, `getText(path: string): Promise<string>` — relative `api/…` URLs; the token read once from `?t=` (then removed from the address bar with `history.replaceState`, kept in memory) sent as `X-Pen-Icons-Token` when present.
  - `sets.ts` (pure): `viewIcons(view: View, selection: TunePayload["icons"], custom: string[], sets: IconSet[], packs: PackInfo[]): { pack: PackId; name: string }[]` — `"selection"` (the payload's icons, `"*"` expanded, then custom), a set id from `sets()`, or `pack:<id>` (that pack's names); unknown ids give `[]`. `PAGE_SIZE = 120`: the grid shows that many and a "more" button.
  - `grid.ts`: `renderGrid(root: HTMLElement, icons, drawings: Map<string, DrawReply>, theme)` — a light band (`#fff`, ink `#1c1c1c`) and a dark band (`#17181b`, ink `#ececec`) as the sheets use, each icon at 16, 24 and 48 px through `pickDrawing`, every copy re-prefixed (`reprefixIds`) so ids never repeat on the page; a cell still drawing shows its previous drawing dimmed; an error shows the message.
  - `main.ts`: load `initial`, `packs`, `sets`; state from the fragment over `stateFromInitial`; fetch each shown icon's SVG once (cache by key); draw through the scheduler (`main` channel); write the fragment on every state change (`history.replaceState`); a set picker (selection, the context's sets, each pack).

- [ ] **Step 1: Write failing tests** for `viewIcons`: selection with `tabler: "*"` expands to the pack's names in order, then custom names; `sample-lucide` returns that set's icons; `pack:lucide` returns all names; an unknown id returns `[]`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/sets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser (dev bench): the fixture icons draw in both bands at three sizes; editing the fragment to another style redraws; switching to `sample-tabler-filled` draws the sample; no console errors; ids unique (`document.querySelectorAll("[id]")` has no duplicates).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator icon grid`.

Section end: Codex review of Tasks 7–9 (brief it on Review Focus 3 and 4), handoff entry.
