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
  interface View { set: string; filter: string; page: number; compare: Compare; focus: string | null; targets: Target[]; theme: "both" | "light" | "dark" }
  interface PageState { payload: TunePayload; custom: string[] | "*"; view: View; base: string | null } // base: the revision this draft started from ("" = there was no config file); null = unbound (an old link without `r`, or hosted)
  function defaultView(targets: Target[]): View; // set "selection", filter "", page 0, compare none, focus null, theme "both"
  function stateFromInitial(i: TuneInitial): PageState;
  function encodeFragment(s: PageState): string; // `v=1&c=…` exactly as encodeTuneUrl writes them, then `&p=<base64url of canonicalJson(view)>`, then `&r=<base>` when base is not null (`r=` for "")
  function decodeFragment(fragment: string, fallback: PageState): { state: PageState; error: string | null };
  ```
  `base` is the draft's base revision: `stateFromInitial` sets it to `initial.file.revision` (or `""` without a file), the CLI's printed URL carries it as `r` (Task 5), and every `config-text` and `save` sends it, never a newer revision fetched later. A fragment without `r` decodes to `base: null`, never inheriting the fallback's. `custom` never enters the fragment; on decode it comes from `fallback`. Neither does a custom icon's name: `encodeFragment` writes `focus` as null when it names a `custom/…` icon (the focus stays in memory), and never writes `filter` or `page` (search text can name a custom icon; both stay in memory, and a decoded view has `filter: ""`, `page: 0`). Set ids are never custom names. A bad `c` (anything `decodeTuneFragment` throws on) gives `fallback` whole and the thrown message; a good `c` with a bad or missing `p` keeps the payload, takes `fallback.view`, and reports the `p` problem only when `p` was present. A pinned compare's settings are validated against the payload's style (`resolveStyle`); invalid pins fall back to `{ kind: "none" }` with a message.

- [ ] **Step 1: Write failing tests:** a decoded `r` becomes `base` (`r=` gives `""`); a fragment without `r` gives `base: null` even when the fallback has one; encode → decode round trip equals the state (custom taken from the fallback); with custom `["secret-logo"]`, focus `custom/secret-logo` and filter `"secret"`, in both the `selection` view and the `pack:custom` view, the **decoded** `c` payload and the decoded `p` view contain no `secret` anywhere (check the decoded JSON, not the base64 text); a literal fragment written by today's `encodeTuneUrl` (no `p`) decodes; `c` from `encodeTuneUrl` for the same payload is the same substring; a truncated `c`, an unknown style and a setting out of range each give the fallback and a non-empty error; a bad `p` keeps the payload with error; no `p` keeps the payload without error; an empty fragment gives the fallback without error.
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
  type Channel = "main" | "compare"; // downloads use their own worker (Task 13)
  interface DrawJob {
      id: number; channel: Channel; style: StyleName; settings: unknown; seed: string;
      sizes?: number[]; idPrefix: string; overrides: Record<string, IconOverride>;
      icons: { pack: PackId; name: string; svg: string }[];
  }
  type DrawReply =
      | { id: number; channel: Channel; key: string; icon: DrawnIcon | null; error: string | null; markup: number[]; work: number[] }
      | { id: number; channel: Channel; done: true };
  function jobConfigInput(job: DrawJob): Record<string, unknown>; // the raw config: only the defined fields, so no `sizes` key when unsized
  function jobConfig(job: DrawJob): ResolvedConfig;               // resolveConfig(jobConfigInput(job))
  function drawOne(job: DrawJob, index: number): DrawReply; // pure: what the worker sends for job.icons[index]
  interface Scheduler {
      begin(channel: Channel): number;                       // reserve the channel's next id, before any await (SVG fetches)
      send(id: number, job: Omit<DrawJob, "id">): boolean;   // posts only when id is still the channel's latest (else false)
      cancel(channel: Channel): void;                        // forget the channel's job; the worker is told to drop it
      receive(r: DrawReply): DrawReply | null;
      busy(channel: Channel): boolean;
  }
  function createScheduler(post: (msg: DrawJob | { cancel: Channel }) => void, nextFrame: (fn: () => void) => void): Scheduler;
  ```
  `drawOne` builds the request with `drawRequestFor(jobConfig(job), pack, name, svg)` plus `onWork`, so a drawing equals `generate`'s; `idPrefix` is the config's prefix (`pi` by default), which `drawRequestFor` and `drawIcon` extend per icon and size as in `generate`; `key` is `<pack>/<name>`; `markup` is each drawing's body length; a failure is `icon: null` and the error's message. The worker answers each job icon by icon, yielding (`setTimeout(0)`) between icons and dropping a job as soon as a newer job of the same channel has arrived. The scheduler gives ids in increasing order, posts at most one job per channel per frame (a newer `send` in the same frame replaces the unposted one), drops a `send` whose id is no longer the latest (a slow SVG fetch for an older view finishing late), and `receive` returns `null` for any reply older than the channel's latest id or of a cancelled channel.

- [ ] **Step 1: Write failing tests:** `buildWorkers` (Task 6) now lists `src/draw.ts` among its inputs; `drawOne` for Lucide `calendar` (fixture SVG), Stamp defaults, sizes `[16, 24]`, prefix `app`, an override `"lucide/calendar": { hatch: "none" }`, equals what `generate` draws for the same config (`drawIcon(drawRequestFor(resolveConfig(sameConfig), …))`), including every id, and reports two `markup` and two `work` values; the same without sizes draws one drawing, and `"sizes" in jobConfigInput(job)` is false; an over-budget icon gives `icon: null` and the budget message; scheduler: three `send`s in one frame post once (the last); `begin` A, `begin` B, `send` B, then `send` A returns false and posts nothing; a reply from an older id is `null`; `cancel` posts `{ cancel }` and later replies of that job are `null`; `main` and `compare` ids are independent; `busy` is true until the latest job's `done`.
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
  - `api.ts`: `getJson<T>(path: string): Promise<T>`, `postJson<T>(path: string, body: unknown): Promise<T>`, `postEmpty(path: string): Promise<void>` (for 204 routes), `getText(path: string, signal?: AbortSignal): Promise<string>` — relative `api/…` URLs; the token read from `?t=` into `sessionStorage` (`pen-icons-token`), then removed from the address bar with `history.replaceState`, so a reload keeps it; sent as `X-Pen-Icons-Token` when present; cleared on Done (Task 14).
  - `sets.ts` (pure): `viewIcons(view: View, selection: TunePayload["icons"], custom: string[] | "*", sets: IconSet[], packs: PackInfo[]): { pack: PackId; name: string }[]` — `"selection"` (the payload's icons, `"*"` expanded, then custom, `"*"` expanded from the `custom` pack), a set id from `sets()`, or `pack:<id>` (that pack's names); then `view.filter` (case-insensitive substring of the name) before paging; unknown ids give `[]`. `pageOf(icons, page): { icons; more: boolean; page: number }` with `PAGE_SIZE = 120`, the page clamped to the last one there is (0 when empty). Changing the set or the filter resets `page` to 0. A focus restored from the fragment is fetched and drawn by its key even when it is not on the current page.
  - `grid.ts`: `renderGrid(root: HTMLElement, icons, drawings: Map<string, DrawReply>, theme)` — a light band (`#fff`, ink `#1c1c1c`) and a dark band (`#17181b`, ink `#ececec`) as the sheets use, each icon at 16, 24 and 48 px through `pickDrawing`, every copy re-prefixed (`reprefixIds`) so ids never repeat on the page; a cell still drawing shows its previous drawing dimmed; an error shows the message.
  - `main.ts`: load `initial`, `packs`, `sets`; state from the fragment over `stateFromInitial`; when `canSave` and the fragment's `base` is null or differs from the current revision (`initial.file?.revision ?? ""`), because the file was created, changed or deleted since the draft began, show "The config file changed since this draft started" with "Load from file" (take `initial`) and "Keep my draft" (keep the payload; the save dialog then previews against the current revision and binds that revision to what the user confirms, Task 14); fetch each shown icon's SVG once (cache by key); draw through the scheduler (`main` channel); write the fragment on every state change (`history.replaceState`); a set picker (selection, the context's sets, each pack) with a search field (`view.filter`); each view change `begin`s a revision before fetching SVGs and `send`s with it.

- [ ] **Step 1: Write failing tests** for `viewIcons` and `pageOf`: selection with `tabler: "*"` expands to the pack's names in order, then custom names; `sample-lucide` returns that set's icons; `pack:lucide` returns all names; filter `"zoom"` on `pack:lucide` finds names past the first 120 and `pageOf(…, 0)` shows them; `pageOf` of 10 icons at page 3 clamps to page 0; an unknown id returns `[]`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/sets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** (`worker.ts` replaces Task 6's placeholder, served at `worker.js` per Task 6's contract); in the browser (dev bench): the fixture icons draw in both bands at three sizes; a reload keeps working on a `--project` bench (token kept); editing the fragment to another style redraws; switching to `sample-tabler-filled` draws the sample; no console errors; ids unique (the number of `id` attribute values on the page equals the size of the set of them); after editing a style's code with the bench open, the page reloads and redraws with the change.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator icon grid`.

Section end: Codex review of Tasks 7–9 (brief it on Review Focus 3 and 4), handoff entry.
