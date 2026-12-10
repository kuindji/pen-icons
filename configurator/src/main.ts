// The page: loads the context, keeps its state in the fragment, and draws the viewed icons through the worker.

import type { ConfigText, IconSet, PackInfo, TuneInitial } from "../../src/index.js";
import { clearToken, getJson, getText, postEmpty, postJson } from "./api.js";
import { type BundleReply, configDownload, iconFile, type PackMeta, pageConfig } from "./bundle.js";
import { type DownloadResult, downloadAll } from "./download.js";
import type { DrawJob, Drawn } from "./draw-job.js";
import { type BandId, renderFocus } from "./focus.js";
import { decodeFragment, encodeFragment } from "./fragment.js";
import { BANDS, type GridEmpty, renderGrid, setPlayAll, wirePlayback } from "./grid.js";
import { glyph, titleize } from "./icons.js";
import { jobIcons } from "./job-icons.js";
import { createOutputsPanel } from "./outputs-panel.js";
import { afterSave, confirmSave, previewSave, type SaveDeps } from "./save.js";
import { createSaveUi, type SaveOutcome } from "./save-ui.js";
import { createPanel } from "./panel.js";
import { createCompareTrack } from "./compare-track.js";
import { createScheduler } from "./scheduler.js";
import {
    addAll,
    isSelected,
    removeAll,
    type Selection,
    selectedIcons,
    setWholePack,
    strayOverrides,
    toggle,
} from "./selection.js";
import { type IconRef, PAGE_SIZE, pageOf, viewIcons } from "./sets.js";
import {
    type Compare,
    type PageState,
    stateFromInitial,
    THEMES,
    type Theme,
    type View,
    withPayload,
} from "./state.js";
import { compareJob, compareSignature } from "./stats.js";
import { createUrlWriter } from "./url-writer.js";
import { message, statusOf } from "./errors.js";
import { applyScheme, SCHEMES, type Scheme, schemeLabel, storedScheme } from "./scheme.js";
import { make } from "./dom.js";
import { createDropdown, type DropdownOption } from "./dropdown.js";
import { showIntro } from "./intro.js";

const el = <T extends HTMLElement>(id: string): T => {
    const found = document.getElementById(id);
    if (found === null) throw new Error(`the page has no #${id}`);
    return found as T;
};

function notify(text: string | null): void {
    const box = el("notice");
    box.hidden = text === null;
    box.textContent = text ?? "";
}

/** Keeps `--top-height` to the top block's height (the header, and the notices when shown). */
function trackTop(): void {
    const top = el("top");
    const set = (): void =>
        document.documentElement.style.setProperty("--top-height", `${top.offsetHeight}px`);
    new ResizeObserver(set).observe(top);
    set();
}

const SCHEME_META: Record<Scheme, { icon: "auto" | "sun" | "moon"; text: string }> = {
    system: { icon: "auto", text: "Auto" },
    light: { icon: "sun", text: "Light" },
    dark: { icon: "moon", text: "Dark" },
};

/** The colour scheme segmented control: Auto, Light or Dark, kept across visits. */
function startScheme(): void {
    const group = el("scheme-group");
    let scheme = storedScheme();
    const buttons = new Map<Scheme, HTMLButtonElement>();
    const show = (): void => {
        for (const [s, btn] of buttons) {
            const active = s === scheme;
            btn.classList.toggle("active", active);
            btn.setAttribute("aria-pressed", String(active));
        }
    };
    for (const s of SCHEMES) {
        const meta = SCHEME_META[s];
        const btn = make("button", { type: "button", title: schemeLabel(s) });
        btn.setAttribute("aria-label", schemeLabel(s));
        btn.append(glyph(meta.icon, 13), make("span", { textContent: meta.text }));
        btn.addEventListener("click", () => {
            scheme = s;
            applyScheme(scheme, true);
            show();
        });
        buttons.set(s, btn);
        group.append(btn);
    }
    applyScheme(scheme, false);
    show();
}

/** Copies text to the clipboard; returns whether it succeeded. */
async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = make("textarea", { value: text });
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        let ok = false;
        try {
            ok = document.execCommand("copy");
        } catch {
            ok = false;
        }
        area.remove();
        return ok;
    }
}

/** `?r=<revision>` under `tune` (where the server checks it), nothing on the dev bench. */
const revisionQuery = (i: TuneInitial): string => (i.canSave ? `?r=${i.file?.revision ?? ""}` : "");

/**
 * The context, all of one load: the config first, then its packs and sets asked for with its revision. A load in
 * between (another tab) answers 409, and the three are read again.
 */
async function loadContext(): Promise<{
    initial: TuneInitial;
    packs: PackInfo[];
    sets: IconSet[];
}> {
    let introChecked = false;
    for (let attempt = 1; ; attempt++) {
        const initial = await getJson<TuneInitial>("api/initial");
        if (!introChecked) {
            introChecked = true;
            if (!initial.canSave) showIntro(el<HTMLDialogElement>("intro-dialog"));
        }
        const q = revisionQuery(initial);
        try {
            const [packs, sets] = await Promise.all([
                getJson<PackInfo[]>(`api/packs${q}`),
                getJson<IconSet[]>(`api/sets${q}`),
            ]);
            return { initial, packs, sets };
        } catch (e) {
            if (statusOf(e) !== 409 || attempt >= 3) throw e;
        }
    }
}

async function start(): Promise<void> {
    const { initial, packs, sets } = await loadContext();
    /** The first set with icons, else the first pack that lists some; null when there is none. */
    const firstBrowsableSet = (): string | null => {
        const set = sets.find((s) => s.icons.length > 0);
        if (set !== undefined) return set.id;
        const openPack = packs.find((p) => p.error === null && p.names.length > 0);
        return openPack === undefined ? null : `pack:${openPack.id}`;
    };
    // nothing selected: open on something to pick from instead of an empty grid
    const picked = selectedIcons({ icons: initial.payload.icons, custom: initial.custom }, packs);
    const startSet =
        picked.icons.length === 0 && picked.unavailable.length === 0 ? firstBrowsableSet() : null;
    const loaded = stateFromInitial(initial);
    const fromFile: PageState =
        startSet === null ? loaded : { ...loaded, view: { ...loaded.view, set: startSet } };
    let state: PageState = fromFile;
    /** Bumped whenever a link replaces the draft, so a save that finishes later binds only its own draft. */
    let draftId = 0;

    // ---- mobile settings drawer
    const narrow = matchMedia("(max-width: 860px)");
    const side = el("side");
    const sideBackdrop = el("side-backdrop");
    const work = el("work");
    const sideToggle = el<HTMLButtonElement>("side-toggle");
    const sideClose = el<HTMLButtonElement>("side-close");
    sideToggle.prepend(glyph("sliders", 14));
    let sideOpen = false;
    const syncSide = (): void => {
        const open = sideOpen && narrow.matches;
        side.classList.toggle("open", open);
        sideBackdrop.hidden = !open;
        sideToggle.setAttribute("aria-expanded", String(open));
        syncInert();
    };
    const setSideOpen = (open: boolean): void => {
        sideOpen = open;
        syncSide();
        if (open) sideClose.focus();
        else if (narrow.matches) sideToggle.focus();
    };
    sideToggle.addEventListener("click", () => setSideOpen(!sideOpen));
    sideClose.addEventListener("click", () => setSideOpen(false));
    sideBackdrop.addEventListener("click", () => setSideOpen(false));

    // ---- the fragment
    const urlWriter = createUrlWriter(
        (hash) => {
            const url = new URL(location.href);
            url.hash = hash;
            history.replaceState(history.state, "", url.href);
        },
        (fn, ms) => setTimeout(fn, ms),
    );
    window.addEventListener("pagehide", () => urlWriter.flush());

    // ---- the draft's base against the file as it is now (moved on by this page's own saves)
    let current = initial.file?.revision ?? "";
    const changed = el("changed");
    /** Shows the warning when this draft did not start from the file as it is now. */
    const checkBase = (): void => {
        changed.hidden = !(initial.canSave && state.base !== current);
    };
    el("load-file").addEventListener("click", () => {
        void reloadFromFile();
    });
    el("keep-draft").addEventListener("click", () => {
        state = { ...state, base: current };
        checkBase();
        update(false);
    });

    // ---- drawing
    const worker = new Worker("worker.js", { type: "module" });
    const scheduler = createScheduler(
        (m) => worker.postMessage(m),
        (fn) => requestAnimationFrame(() => fn()),
    );
    const drawings = new Map<string, Drawn>();
    /** The compare column's drawings, by key; empty when compare is off. */
    const compared = new Map<string, Drawn>();
    const svgs = new Map<string, Promise<string>>();
    let latest = 0;
    const track = createCompareTrack();
    let comparing = false;
    let shown: IconRef[] = [];
    let total = 0;
    let framed = false;
    const grid = el("grid");
    const status = el("status");
    const focusBox = el("focus");

    const compareLabel = (c: Compare): string => {
        switch (c.kind) {
            case "none":
                return "";
            case "defaults":
                return `${titleize(state.payload.style)} defaults`;
            case "style":
                return `${titleize(c.style)} defaults`;
            case "pinned":
                return "Pinned";
        }
    };

    /** Keeps background panes inert when an overlay (focus or mobile rail) covers them on narrow viewports. */
    function syncInert(): void {
        const focusOpen = state.view.focus !== null && narrow.matches;
        const railOpen = sideOpen && narrow.matches && !focusOpen;
        side.inert = focusOpen;
        work.inert = focusOpen || railOpen;
    }

    /** Set by a click or Enter on a cell: the drawer's close button takes keyboard focus once it is shown. */
    let focusClose = false;
    /** The enlarged icon's key as the drawer closes: keyboard focus goes back to its cell once the grid is drawn. */
    let returnTo: string | null = null;
    /** The band (`light` or `dark`) the drawer was opened from, so focus returns to the same cell. */
    let openedBand: BandId = "light";
    /** The 192px inspector stage surface. */
    let stageBand: BandId = "light";
    const closeFocus = (): void => {
        returnTo = state.view.focus;
        setView({ focus: null }, false);
    };

    const emptyState = (): GridEmpty => {
        const q = state.view.filter.trim();
        if (q !== "") {
            return {
                title: `No icons match "${q}"`,
                actionLabel: "Clear filter",
                onAction: () => {
                    search.value = "";
                    setView({ filter: "", page: 0 }, true);
                },
            };
        }
        if (state.view.set === "selection") {
            const target = firstBrowsableSet();
            return {
                title: "No icons selected",
                detail: "Pick icons from a pack or sample set to preview and export them.",
                ...(target === null
                    ? {}
                    : {
                          actionLabel: "Browse icons",
                          onAction: () => setView({ set: target, filter: "", page: 0 }, true),
                      }),
            };
        }
        return { title: "No icons in this set" };
    };

    const render = (): void => {
        framed = false;
        const isPickable = (icon: IconRef): boolean | null =>
            icon.pack === "custom" && initial.customDir === null
                ? null
                : isSelected(selection(), icon.pack, icon.name);

        renderGrid(grid, shown, drawings, state.view.theme, {
            latest,
            focus: state.view.focus,
            compare: comparing ? compared : null,
            compareLatest: track.latest(),
            picked: isPickable,
            empty: emptyState(),
        });

        const key = state.view.focus;
        const main = key === null ? undefined : drawings.get(key);
        const other = key === null ? undefined : compared.get(key);
        const focusedIcon = key === null ? null : iconOf(key);
        renderFocus(
            focusBox,
            key === null
                ? null
                : {
                      key,
                      main,
                      mainStale: main === undefined || main.id < latest,
                      compare: comparing
                          ? {
                                label: compareLabel(state.view.compare),
                                reply: other,
                                stale: other === undefined || other.id < track.latest(),
                            }
                          : null,
                      picked: focusedIcon === null ? null : isPickable(focusedIcon),
                      stageBand,
                  },
            {
                close: closeFocus,
                saveSvg(icon, size) {
                    const file = iconFile(icon, size);
                    saveFile(file.name, file.text, "image/svg+xml");
                },
                copySvg(icon, size) {
                    const file = iconFile(icon, size);
                    return copyText(file.text);
                },
                togglePick() {
                    if (focusedIcon !== null)
                        select(
                            toggle(
                                selection(),
                                focusedIcon.pack,
                                focusedIcon.name,
                                namesOf(focusedIcon.pack),
                            ),
                        );
                },
                stageBandChange(b) {
                    stageBand = b;
                    renderSoon();
                },
            },
        );
        syncInert();
        if (focusClose && state.view.focus !== null) {
            focusBox.querySelector<HTMLElement>(".close")?.focus();
            focusClose = false;
        }
        if (returnTo !== null && state.view.focus === null) {
            const cell = `.cell[data-key="${CSS.escape(returnTo)}"]`;
            (
                grid.querySelector<HTMLElement>(`.band.${openedBand} ${cell}`) ??
                grid.querySelector<HTMLElement>(cell)
            )?.focus();
            returnTo = null;
        }
        const busy = scheduler.busy("main") || scheduler.busy("compare");
        status.classList.toggle("busy", busy);
        status.textContent = busy
            ? "Drawing..."
            : `${total.toLocaleString("en-US")} ${total === 1 ? "icon" : "icons"}`;
    };
    const renderSoon = (): void => {
        if (framed) return;
        framed = true;
        requestAnimationFrame(render);
    };

    worker.addEventListener("message", (e: MessageEvent) => {
        const r = scheduler.receive(e.data);
        if (r === null) return;
        if ("key" in r) (r.channel === "main" ? drawings : compared).set(r.key, r);
        renderSoon();
    });
    worker.addEventListener("error", (e) => {
        notify(`Drawing worker failed: ${e.message || "could not load"}.`);
    });

    const svgUrl = (pack: string, name: string): string =>
        `api/svg/${encodeURIComponent(pack)}/${encodeURIComponent(name)}${revisionQuery(initial)}`;
    const staleView = (e: unknown): void => {
        if (statusOf(e) === 409)
            notify("The project's config reloaded elsewhere. Reload this page.");
    };

    const svgOf = (icon: IconRef): Promise<string> => {
        const key = `${icon.pack}/${icon.name}`;
        let p = svgs.get(key);
        if (p === undefined) {
            p = getText(svgUrl(icon.pack, icon.name));
            svgs.set(key, p);
            p.catch((e: unknown) => {
                svgs.delete(key);
                staleView(e);
            });
        }
        return p;
    };

    const iconOf = (key: string): IconRef | null => {
        const at = key.indexOf("/");
        const pack = packs.find((p) => p.id === key.slice(0, at));
        return at < 0 || pack === undefined ? null : { pack: pack.id, name: key.slice(at + 1) };
    };

    const draw = async (which: "all" | "compare"): Promise<void> => {
        const all = viewIcons(state.view, state.payload.icons, state.custom, sets, packs);
        const page = pageOf(all, state.view.page);
        if (page.page !== state.view.page)
            state = { ...state, view: { ...state.view, page: page.page } };
        shown = page.icons;
        total = all.length;
        const wanted = [...shown];
        const focus = state.view.focus === null ? null : iconOf(state.view.focus);
        if (focus !== null && !wanted.some((i) => i.pack === focus.pack && i.name === focus.name))
            wanted.push(focus);
        const keys = new Set(wanted.map((i) => `${i.pack}/${i.name}`));
        for (const map of [drawings, compared])
            for (const key of map.keys()) if (!keys.has(key)) map.delete(key);
        pager(page.more, total);
        const id = which === "all" ? scheduler.begin("main") : null;
        if (id !== null) latest = id;
        const compare = state.view.compare;
        let cid: number | null = null;
        let sig = "";
        if (compare.kind === "none") {
            if (comparing) scheduler.cancel("compare");
            comparing = false;
            compared.clear();
            track.off();
        } else {
            comparing = true;
            sig = compareSignature(state.payload, compare, keys);
            if (track.needs(sig)) {
                cid = scheduler.begin("compare");
                track.begun(cid);
            }
        }
        renderSoon();
        if (id === null && cid === null) return;
        const got = await jobIcons(
            id ?? cid ?? 0,
            wanted,
            svgOf,
            () => (id !== null && id === latest) || (cid !== null && track.isLatest(cid)),
        );
        if (got === null) return;
        const { icons, failed } = got;
        const job: Omit<DrawJob, "id"> = {
            channel: "main",
            style: state.payload.style,
            settings: state.payload.settings,
            seed: state.payload.seed,
            idPrefix: initial.idPrefix,
            overrides: initial.overrides,
            icons,
        };
        if (state.payload.sizes !== undefined) job.sizes = state.payload.sizes;
        if (state.payload.animate !== undefined) job.animate = state.payload.animate;
        if (id !== null && id === latest && scheduler.send(id, job))
            for (const f of failed) drawings.set(f.key, { ...f, id });
        const other = compareJob(job, compare);
        if (cid !== null && track.isLatest(cid) && other !== null && scheduler.send(cid, other)) {
            track.sent(cid, sig, failed.length === 0);
            for (const f of failed) compared.set(f.key, { ...f, id: cid, channel: "compare" });
        }
        renderSoon();
    };

    // ---- the settings panel
    const panel = createPanel(el("panel"), {
        change(payload) {
            state = withPayload(state, payload);
            update(true);
        },
        compare(c) {
            setView({ compare: c }, "compare");
        },
        playAll(on) {
            setPlayAll(on);
        },
    });
    wirePlayback(document);

    // ---- the selection: the config's icons and the custom ones (in memory only)
    const selection = (): Selection => ({ icons: state.payload.icons, custom: state.custom });
    const namesOf = (pack: string): string[] => packs.find((p) => p.id === pack)?.names ?? [];
    const select = (next: Selection): void => {
        state = { ...state, payload: { ...state.payload, icons: next.icons }, custom: next.custom };
        update(state.view.set === "selection" ? true : false);
    };
    const viewSelectable = (): IconRef[] =>
        viewIcons(state.view, state.payload.icons, state.custom, sets, packs).filter(
            (i) => i.pack !== "custom" || initial.customDir !== null,
        );
    const selectView = el<HTMLButtonElement>("select-view");
    const clearView = el<HTMLButtonElement>("clear-view");
    const wholePack = el<HTMLButtonElement>("whole-pack");
    const strayBox = el("stray");
    selectView.addEventListener("click", () => select(addAll(selection(), viewSelectable())));
    clearView.addEventListener("click", () =>
        select(removeAll(selection(), viewSelectable(), packs)),
    );
    const viewedPack = (): Exclude<IconRef["pack"], "custom"> | null => {
        const id = state.view.set.startsWith("pack:") ? state.view.set.slice(5) : "";
        return id === "lucide" || id === "tabler" || id === "tabler-filled" ? id : null;
    };
    wholePack.addEventListener("click", () => {
        const pack = viewedPack();
        if (pack !== null)
            select(setWholePack(selection(), pack, state.payload.icons[pack] !== "*"));
    });
    grid.addEventListener("change", (e) => {
        const box = e.target;
        if (!(box instanceof HTMLInputElement) || !box.classList.contains("pick")) return;
        const key = box.closest<HTMLElement>(".cell")?.dataset.key;
        const icon = key === undefined ? null : iconOf(key);
        if (icon !== null) select(toggle(selection(), icon.pack, icon.name, namesOf(icon.pack)));
    });
    const strays = (): string[] => strayOverrides(selection(), initial.overrides, packs);
    const showSelection = (): void => {
        const sel = selection();
        const count = selectedIcons(sel, packs).icons.length;
        setPicker.patchOption("selection", { meta: String(count) });

        const visible = viewSelectable();
        const n = visible.length;
        let pickedInView = 0;
        for (const icon of visible) if (isSelected(sel, icon.pack, icon.name)) pickedInView++;

        const filtered = state.view.filter.trim() !== "";
        selectView.textContent = filtered ? `Select ${n}` : "Select all";
        clearView.textContent = "Clear";
        selectView.disabled = n === 0 || pickedInView === n;
        clearView.disabled = pickedInView === 0;

        const pack = viewedPack();
        wholePack.hidden = pack === null;
        if (pack !== null) {
            const allOn = state.payload.icons[pack] === "*";
            wholePack.classList.toggle("active", allOn);
            wholePack.setAttribute("aria-pressed", String(allOn));
            wholePack.replaceChildren(
                ...(allOn ? [glyph("check", 12)] : []),
                document.createTextNode(`All ${pack}`),
            );
            wholePack.title = allOn
                ? `Unselect the whole ${pack} pack`
                : `Include every icon in ${pack} as "*"`;
        }

        const stray = strays();
        strayBox.hidden = stray.length === 0;
        strayBox.replaceChildren();
        if (stray.length > 0) {
            const p = make("p", {
                textContent:
                    "These icons have overrides in your config but are unselected. Re-select them or remove their overrides:",
            });
            const list = make("ul");
            for (const key of stray) list.append(make("li", { textContent: key }));
            strayBox.append(p, list);
        }
    };

    // ---- downloads (their own worker, one per download, so drawing goes on)
    const saveFile = (name: string, content: string | Uint8Array, type: string): void => {
        const blob = new Blob([content as BlobPart], { type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    const packMeta: PackMeta[] = packs
        .filter((p) => p.error === null)
        .map(({ id, version, license }) => ({
            id,
            version,
            license,
        }));
    let running: { cancel(): void } | null = null;
    let progressText = "";
    let lastResult: DownloadResult | null = null;
    const outputs = createOutputsPanel(el("outputs"), {
        targets(t) {
            setView({ targets: t }, false);
        },
        downloadAll() {
            if (running !== null) return;
            let config: ReturnType<typeof pageConfig>;
            try {
                config = pageConfig(state, initial);
            } catch (e) {
                lastResult = { saved: false, failed: [], warnings: [], error: message(e) };
                showOutputs();
                return;
            }
            lastResult = null;
            progressText = "Starting...";
            const run = downloadAll(
                selectedIcons(selection(), packs),
                config,
                packMeta,
                initial.generator,
                {
                    fetchSvg: (pack, name, signal) => getText(svgUrl(pack, name), signal),
                    startWorker() {
                        const w = new Worker("bundle-worker.js", { type: "module" });
                        return {
                            post: (r) => w.postMessage(r),
                            onReply: (f) =>
                                w.addEventListener("message", (e: MessageEvent<BundleReply>) =>
                                    f(e.data),
                                ),
                            onError: (f) =>
                                w.addEventListener("error", (e) =>
                                    f(`Download worker failed: ${e.message || "could not load"}`),
                                ),
                            terminate: () => w.terminate(),
                        };
                    },
                    save: (name, bytes) => saveFile(name, bytes, "application/zip"),
                },
                (text) => {
                    progressText = text;
                    showOutputs();
                },
            );
            running = run;
            showOutputs();
            void run.done.then((r) => {
                running = null;
                lastResult = r.saved || r.error !== null ? r : null;
                showOutputs();
            });
        },
        cancel() {
            running?.cancel();
        },
        downloadConfig() {
            if (strays().length > 0) return;
            if (initial.canSave) {
                void postJson<ConfigText>("api/config-text", {
                    payload: state.payload,
                    custom: state.custom,
                    revision: current,
                })
                    .then((res) =>
                        saveFile(fileName ?? "pen-icons.config.ts", res.text, "text/plain"),
                    )
                    .catch((e: unknown) => notify(`Cannot write config: ${message(e)}`));
                return;
            }
            try {
                const file = configDownload(pageConfig(state, initial));
                saveFile(file.name, file.text, "text/plain");
            } catch (e) {
                notify(`Cannot write config: ${message(e)}`);
            }
        },
    });
    const blockedReason = (): string | null => {
        if (state.view.targets.length === 0) return "Pick at least one format.";
        if (strays().length > 0) return "Resolve the unselected overrides above first.";
        const sel = selectedIcons(selection(), packs);
        if (sel.icons.length === 0 && sel.unavailable.length === 0)
            return "Select icons to export.";
        return null;
    };
    function showOutputs(): void {
        outputs.show({
            targets: state.view.targets,
            count: selectedIcons(selection(), packs).icons.length,
            blocked: blockedReason(),
            configBlocked:
                strays().length > 0 ? "Resolve the unselected overrides above first." : null,
            running: running === null ? null : progressText,
            result: lastResult,
        });
    }

    // ---- saving under tune (hidden elsewhere)
    const saveBox = el("save-box");
    saveBox.hidden = !initial.canSave;
    let fileName = initial.file?.name ?? null;
    let saveOutcome: SaveOutcome = { kind: "none" };
    let mustReload = false;
    const saveDeps: SaveDeps = {
        configText: (req) => postJson("api/config-text", req),
        save: (req) => postJson("api/save", req),
    };
    const reloadFromFile = async (): Promise<void> => {
        try {
            const fresh = await getJson<TuneInitial>("api/initial");
            state = {
                ...withPayload(state, fresh.payload),
                custom: fresh.custom,
                base: fresh.file?.revision ?? "",
            };
            urlWriter.set(encodeFragment(state));
            urlWriter.flush();
            location.reload();
        } catch (e) {
            saveOutcome = { kind: "error", message: `Cannot reload: ${message(e)}` };
            showSave();
        }
    };
    const saveUi = createSaveUi(saveBox, el<HTMLDialogElement>("save-dialog"), {
        preview() {
            const revision = state.base;
            if (revision === null) return;
            saveOutcome = { kind: "busy", text: "Preparing diff..." };
            showSave();
            const request = {
                payload: state.payload,
                custom: initial.customDir === null ? [] : state.custom,
                revision,
            };
            void previewSave(request, saveDeps).then((p) => {
                saveOutcome =
                    p.kind === "preview" ? { kind: "none" } : { kind: p.kind, message: p.message };
                showSave();
                if (p.kind === "preview") saveUi.open(p);
            });
        },
        confirm(p) {
            saveOutcome = { kind: "busy", text: "Saving..." };
            showSave();
            const draft = draftId;
            void confirmSave(p, saveDeps).then((r) => {
                const next = afterSave(r, {
                    base: state.base,
                    sameDraft: draftId === draft,
                    current,
                });
                current = next.current;
                mustReload ||= next.mustReload;
                state = { ...state, base: next.base };
                if (r.kind !== "saved") saveOutcome = r;
                else {
                    saveOutcome = next.mustReload
                        ? { kind: "saved-unread", path: r.path, backup: r.backup }
                        : { kind: "saved", path: r.path, backup: r.backup };
                    fileName ??= r.path.slice(r.path.lastIndexOf("/") + 1);
                }
                checkBase();
                update(false);
            });
        },
        reload() {
            void reloadFromFile();
        },
        done() {
            void postEmpty("api/done")
                .then(() => {
                    clearToken();
                    saveOutcome = { kind: "done" };
                })
                .catch((e: unknown) => {
                    saveOutcome = { kind: "error", message: `Cannot stop tune: ${message(e)}` };
                })
                .finally(showSave);
        },
    });
    const saveBlocked = (): string | null => {
        if (mustReload) return "Reload from file before saving again.";
        if (state.base === null || state.base !== current)
            return 'Choose "Load file" or "Keep draft" above first.';
        if (strays().length > 0) return "Resolve the unselected overrides above first.";
        return null;
    };
    function showSave(): void {
        if (!initial.canSave) return;
        saveUi.show({ file: fileName, blocked: saveBlocked(), outcome: saveOutcome });
    }

    // ---- controls
    const setPicker = createDropdown(el("set-host"), {
        id: "set",
        ariaLabel: "Icon set",
        onChange(v) {
            setView({ set: v, filter: "", page: 0 }, true);
        },
    });
    const search = el<HTMLInputElement>("search");
    const themeGroup = el("theme-group");
    const setOptions: DropdownOption[] = [{ value: "selection", label: "Selected", meta: "0" }];
    for (const s of sets)
        setOptions.push({
            value: s.id,
            label: s.label,
            meta: String(s.icons.length),
            group: "Sets",
        });
    for (const p of packs)
        if (p.id !== "custom" || p.names.length > 0)
            setOptions.push({
                value: `pack:${p.id}`,
                label: p.id,
                meta: p.error === null ? p.names.length.toLocaleString("en-US") : p.error,
                group: "Packs",
                disabled: p.error !== null,
            });
    setPicker.setOptions(setOptions);

    const THEME_LABEL: Record<Theme, string> = { both: "Both", light: "Light", dark: "Dark" };
    const themeButtons = new Map<Theme, HTMLButtonElement>();
    for (const t of THEMES) {
        const btn = make("button", { type: "button", textContent: THEME_LABEL[t] });
        btn.addEventListener("click", () => setView({ theme: t }, false));
        themeButtons.set(t, btn);
        themeGroup.append(btn);
    }

    const pagerBar = el("pager");
    const pageLabel = el("page");
    const prev = el<HTMLButtonElement>("prev");
    const next = el<HTMLButtonElement>("next");
    const pagerTop = el("pager-top");
    const pageTopLabel = el("page-top");
    const prevTop = el<HTMLButtonElement>("prev-top");
    const nextTop = el<HTMLButtonElement>("next-top");
    prev.prepend(glyph("chev-left", 14));
    next.append(glyph("chev-right", 14));
    prevTop.append(glyph("chev-left", 13));
    nextTop.append(glyph("chev-right", 13));
    function pager(more: boolean, count: number): void {
        const multiPage = state.view.page > 0 || more;
        pagerBar.hidden = !multiPage;
        pagerTop.hidden = !multiPage;
        if (!multiPage) return;
        const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
        const atFirst = state.view.page === 0;
        prev.disabled = prevTop.disabled = atFirst;
        next.disabled = nextTop.disabled = !more;
        pageLabel.textContent = `Page ${state.view.page + 1} of ${pages}`;
        pageTopLabel.textContent = `${state.view.page + 1} / ${pages}`;
    }

    const setView = (change: Partial<View>, redraw: boolean | "compare"): void => {
        state = { ...state, view: { ...state.view, ...change } };
        update(redraw);
    };

    function update(redraw: boolean | "compare", replaced = false): void {
        urlWriter.set(encodeFragment(state));
        panel.show(state.payload, state.view.compare, replaced);
        setPicker.setValue(state.view.set);
        for (const [t, btn] of themeButtons) {
            const active = t === state.view.theme;
            btn.classList.toggle("active", active);
            btn.setAttribute("aria-pressed", String(active));
        }
        if (search.value !== state.view.filter) search.value = state.view.filter;
        showSelection();
        showOutputs();
        showSave();
        if (redraw !== false)
            void draw(redraw === true ? "all" : "compare").catch((e: unknown) =>
                notify(message(e)),
            );
        else renderSoon();
    }

    search.addEventListener("input", () => setView({ filter: search.value, page: 0 }, true));
    const goPrev = (scroll: boolean): void => {
        setView({ page: Math.max(0, state.view.page - 1) }, true);
        if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const goNext = (scroll: boolean): void => {
        setView({ page: state.view.page + 1 }, true);
        if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    };
    prev.addEventListener("click", () => goPrev(true));
    next.addEventListener("click", () => goNext(true));
    prevTop.addEventListener("click", () => goPrev(false));
    nextTop.addEventListener("click", () => goNext(false));

    const applyFragment = (hash: string): void => {
        urlWriter.known(hash.startsWith("#") ? hash.slice(1) : hash);
        const decoded = decodeFragment(hash, { ...fromFile, custom: state.custom });
        state = decoded.state;
        draftId++;
        const problems = decoded.error === null ? [] : [decoded.error];
        const set = state.view.set;
        if (!setPicker.hasEnabled(set)) {
            problems.push(`Set ${JSON.stringify(set)} is unavailable here; showing Selected.`);
            state = { ...state, view: { ...state.view, set: "selection", page: 0 } };
        }
        const focus = state.view.focus;
        const focusPack =
            focus === null
                ? undefined
                : packs.find((p) => p.id === focus.slice(0, focus.indexOf("/")));
        if (focus !== null && (focusPack === undefined || focusPack.error !== null)) {
            problems.push(`Icon ${JSON.stringify(focus)} is unavailable here.`);
            state = { ...state, view: { ...state.view, focus: null } };
        }
        notify(problems.length === 0 ? null : problems.join(" "));
        checkBase();
        update(true, true);
    };

    // ---- focus: a cell clicked (or Enter on it) opens it enlarged; Escape closes it
    const openFocus = (target: EventTarget | null): void => {
        if (target instanceof HTMLInputElement) return;
        const cell = target instanceof Element ? target.closest<HTMLElement>(".cell") : null;
        const key = cell?.dataset.key;
        if (key === undefined || key === state.view.focus) return;
        focusClose = true;
        const band = BANDS.find((b) => cell?.closest(`.band.${b.id}`))?.id ?? "light";
        openedBand = band;
        stageBand = band;
        setView({ focus: key }, !drawings.has(key));
    };
    narrow.addEventListener("change", () => syncSide());
    grid.addEventListener("click", (e) => openFocus(e.target));
    grid.addEventListener("keydown", (e) => {
        if (e.key === "Enter") openFocus(e.target);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (state.view.focus !== null) closeFocus();
            else if (sideOpen && narrow.matches) setSideOpen(false);
        }
    });
    // A click outside the sheet closes it. Another cell switches it (the grid's handler above); the settings panel,
    // menus and dialogs keep it open, so tuning while watching the enlarged icon still works. A target the click
    // itself re-rendered away (a button inside the sheet) is no longer in the page and is ignored.
    document.addEventListener("click", (e) => {
        if (state.view.focus === null) return;
        const t = e.target;
        if (!(t instanceof Element) || !t.isConnected) return;
        if (t.closest("#focus, #side, .dd-menu, dialog, .cell") !== null) return;
        closeFocus();
    });

    window.addEventListener("hashchange", () => {
        if (location.hash.slice(1) === encodeFragment(state)) return;
        applyFragment(location.hash);
    });

    applyFragment(location.hash);
}

startScheme();
trackTop();
void start().catch((e: unknown) => notify(message(e)));
