// The page: loads the context, keeps its state in the fragment, and draws the viewed icons through the worker.

import { canonicalJson, type IconSet, type PackInfo, type TuneInitial } from "../../src/index.js";
import { clearToken, getJson, getText, postEmpty, postJson } from "./api.js";
import { type BundleReply, configDownload, iconFile, type PackMeta, pageConfig } from "./bundle.js";
import { type DownloadResult, downloadAll } from "./download.js";
import type { DrawJob, Drawn } from "./draw-job.js";
import { renderFocus } from "./focus.js";
import { decodeFragment, encodeFragment } from "./fragment.js";
import { BANDS, renderGrid } from "./grid.js";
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
import { type IconRef, pageOf, viewIcons } from "./sets.js";
import {
    type Compare,
    type PageState,
    stateFromInitial,
    THEMES,
    type View,
    withPayload,
} from "./state.js";
import { compareJob } from "./stats.js";
import { createUrlWriter } from "./url-writer.js";
import { message, statusOf } from "./errors.js";
import { applyScheme, nextScheme, schemeLabel, storedScheme } from "./scheme.js";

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

/** The scheme toggle: the system's, light or dark, kept across visits. */
function startScheme(): void {
    const button = el<HTMLButtonElement>("scheme");
    let scheme = storedScheme();
    const show = (): void => {
        button.textContent = schemeLabel(scheme);
        button.title = "Switch the page between the system's colours, light and dark";
    };
    applyScheme(scheme, false);
    show();
    button.addEventListener("click", () => {
        scheme = nextScheme(scheme);
        applyScheme(scheme, true);
        show();
    });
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
    for (let attempt = 1; ; attempt++) {
        const initial = await getJson<TuneInitial>("api/initial");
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
    const fromFile = stateFromInitial(initial);
    let state: PageState = fromFile;
    /** Bumped whenever a link replaces the draft, so a save that finishes later binds only its own draft. */
    let draftId = 0;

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
        // the file as it is now (not as it was when the page loaded) over this view
        void reloadFromFile();
    });
    el("keep-draft").addEventListener("click", () => {
        // the draft is bound to the file as it is now: a save previews against it, and the diff shows everything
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
                return `${state.payload.style} defaults`;
            case "style":
                return `${c.style} defaults`;
            case "pinned":
                return "pinned settings";
        }
    };
    // at narrow widths the drawer covers everything below the top block: what it covers is inert while it is open
    const narrow = matchMedia("(max-width: 760px)");
    const side = el("side");
    const work = el("work");
    const cover = (on: boolean): void => {
        side.inert = on;
        work.inert = on;
    };
    /** Set by a click or Enter on a cell: the drawer's close button takes keyboard focus once it is shown. */
    let focusClose = false;
    /** The enlarged icon's key as the drawer closes: keyboard focus goes back to its cell once the grid is drawn. */
    let returnTo: string | null = null;
    /** The band (`light` or `dark`) the drawer was opened from, so focus returns to the same cell. */
    let openedBand = "";
    const closeFocus = (): void => {
        returnTo = state.view.focus;
        setView({ focus: null }, false);
    };

    const render = (): void => {
        framed = false;
        renderGrid(grid, shown, drawings, state.view.theme, {
            latest,
            focus: state.view.focus,
            compare: comparing ? compared : null,
            compareLatest: track.latest(),
            picked: (icon) =>
                icon.pack === "custom" && initial.customDir === null
                    ? null
                    : isSelected(selection(), icon.pack, icon.name),
        });
        const key = state.view.focus;
        const main = key === null ? undefined : drawings.get(key);
        const other = key === null ? undefined : compared.get(key);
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
                  },
            closeFocus,
            (icon, size) => {
                const file = iconFile(icon, size);
                saveFile(file.name, file.text, "image/svg+xml");
            },
        );
        cover(state.view.focus !== null && narrow.matches);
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
        status.textContent = busy ? "drawing…" : `${total} icon${total === 1 ? "" : "s"}`;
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
        notify(`The drawing worker failed: ${e.message || "it could not be loaded"}.`);
    });

    /**
     * An icon's SVG URL. Under `tune` it names the revision the server loaded this page's packs for, so a page left
     * behind by another tab's reload (another custom folder, say) gets a 409 instead of the other config's icons.
     */
    const svgUrl = (pack: string, name: string): string =>
        `api/svg/${encodeURIComponent(pack)}/${encodeURIComponent(name)}${revisionQuery(initial)}`;
    const staleView = (e: unknown): void => {
        if (statusOf(e) === 409)
            notify(
                "The project's config was loaded again (in another tab, or it changed): reload this page.",
            );
    };

    const svgOf = (icon: IconRef): Promise<string> => {
        const key = `${icon.pack}/${icon.name}`;
        let p = svgs.get(key);
        if (p === undefined) {
            p = getText(svgUrl(icon.pack, icon.name));
            svgs.set(key, p);
            // a failure is tried again next time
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

    /**
     * Draws what the view shows (and the focused icon): one main-channel job (unless `which` is "compare"), and the
     * compare column's job when compare is on and what it would draw changed.
     */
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
        pager(page.more);
        const id = which === "all" ? scheduler.begin("main") : null;
        if (id !== null) latest = id;
        // the compare column: off, unchanged (its last job stands), or a new job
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
            sig = canonicalJson({
                compare,
                style: state.payload.style,
                seed: state.payload.seed,
                sizes: state.payload.sizes ?? null,
                keys: [...keys],
            });
            if (track.needs(sig)) {
                cid = scheduler.begin("compare");
                track.begun(cid);
            }
        }
        renderSoon();
        if (id === null && cid === null) return;
        // dropped when neither channel still wants it (a newer view or setting came in during the fetches)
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
        // each only while still its channel's latest (a newer view or setting, or compare turned off, came in while
        // these were fetched); fetch failures are shown only for a job that was taken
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
            // another style: the compare column starts over
            state = withPayload(state, payload);
            update(true);
        },
        compare(c) {
            setView({ compare: c }, "compare");
        },
    });

    // ---- the selection: the config's icons and the custom ones (in memory only)
    const selection = (): Selection => ({ icons: state.payload.icons, custom: state.custom });
    const namesOf = (pack: string): string[] => packs.find((p) => p.id === pack)?.names ?? [];
    /** Takes `next` as the selection; the selection view's icons change with it. */
    const select = (next: Selection): void => {
        state = { ...state, payload: { ...state.payload, icons: next.icons }, custom: next.custom };
        update(state.view.set === "selection" ? true : false);
    };
    /** The selectable icons of the whole view (every page): custom ones only with a custom folder. */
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
    /** The pack the view shows, when it is a whole listed pack. */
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
    /** Overrides of icons that are not selected: generate refuses them, so save and download wait. */
    const strays = (): string[] => strayOverrides(selection(), initial.overrides, packs);
    const showSelection = (): void => {
        const count = selectedIcons(selection(), packs).icons.length;
        const first = setPicker.options[0];
        if (first !== undefined) first.textContent = `The config's icons (${count})`;
        const n = viewSelectable().length;
        selectView.textContent = `Select these ${n}`;
        clearView.textContent = `Clear these ${n}`;
        selectView.disabled = clearView.disabled = n === 0;
        const pack = viewedPack();
        wholePack.hidden = pack === null;
        if (pack !== null)
            wholePack.textContent =
                state.payload.icons[pack] === "*"
                    ? `Unselect the whole ${pack} pack`
                    : `Select the whole ${pack} pack`;
        const stray = strays();
        strayBox.hidden = stray.length === 0;
        strayBox.replaceChildren();
        if (stray.length > 0) {
            const p = document.createElement("p");
            p.textContent =
                "Each of these has an override but is not selected; generate refuses this. Select them again, or edit the overrides in the config file:";
            const list = document.createElement("ul");
            for (const key of stray) {
                const li = document.createElement("li");
                li.textContent = key;
                list.append(li);
            }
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
    // the packs that opened: generate names each one the config lists, whatever was drawn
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
                lastResult = { saved: false, failed: [], error: message(e) };
                showOutputs();
                return;
            }
            lastResult = null;
            progressText = "starting…";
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
                                    f(
                                        `The download worker failed: ${e.message || "it could not be loaded"}`,
                                    ),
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
                // a cancel shows nothing
                lastResult = r.saved || r.error !== null ? r : null;
                showOutputs();
            });
        },
        cancel() {
            running?.cancel();
        },
        downloadConfig() {
            try {
                const file = configDownload(pageConfig(state, initial));
                saveFile(file.name, file.text, "text/plain");
            } catch (e) {
                notify(`The config cannot be written: ${message(e)}`);
            }
        },
    });
    /** Why "Download all" cannot run now; null when it can. */
    const blockedReason = (): string | null => {
        if (state.view.targets.length === 0) return "Pick at least one target.";
        if (strays().length > 0)
            return "Some overrides name icons that are not selected (listed above); generate would refuse this.";
        const sel = selectedIcons(selection(), packs);
        if (sel.icons.length === 0 && sel.unavailable.length === 0)
            return "Select some icons first.";
        return null;
    };
    function showOutputs(): void {
        outputs.show({
            targets: state.view.targets,
            blocked: blockedReason(),
            running: running === null ? null : progressText,
            result: lastResult,
        });
    }

    // ---- saving under tune (hidden elsewhere)
    const saveBox = el("save-box");
    saveBox.hidden = !initial.canSave;
    let fileName = initial.file?.name ?? null;
    let saveOutcome: SaveOutcome = { kind: "none" };
    /** Set when a save's new revision is unknown: only a reload can bind the draft again. */
    let mustReload = false;
    const saveDeps: SaveDeps = {
        configText: (req) => postJson("api/config-text", req),
        save: (req) => postJson("api/save", req),
    };
    /** Re-reads the context: the file's state over this view, then a fresh page (SVG cache and packs too). */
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
            saveOutcome = { kind: "busy", text: "Preparing the new file…" };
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
            saveOutcome = { kind: "busy", text: "Saving…" };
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
    /** Why Save cannot run now; null when it can. */
    const saveBlocked = (): string | null => {
        if (mustReload)
            return "The file was saved but could not be read back: reload from file first.";
        if (state.base === null || state.base !== current)
            return "Choose “Load from file” or “Keep my draft” above first.";
        if (strays().length > 0)
            return "Some overrides name icons that are not selected (listed above); generate would refuse this.";
        return null;
    };
    function showSave(): void {
        if (!initial.canSave) return;
        saveUi.show({ file: fileName, blocked: saveBlocked(), outcome: saveOutcome });
    }

    // ---- controls
    const setPicker = el<HTMLSelectElement>("set");
    const search = el<HTMLInputElement>("search");
    const themePicker = el<HTMLSelectElement>("theme");
    const option = (value: string, label: string, disabled = false): HTMLOptionElement => {
        const o = document.createElement("option");
        o.value = value;
        o.textContent = label;
        o.disabled = disabled;
        return o;
    };
    setPicker.append(option("selection", "The config's icons"));
    for (const s of sets) setPicker.append(option(s.id, s.label));
    for (const p of packs)
        if (p.id !== "custom" || p.names.length > 0)
            setPicker.append(
                option(
                    `pack:${p.id}`,
                    p.error === null
                        ? `Pack: ${p.id} (${p.names.length})`
                        : `Pack: ${p.id} (${p.error})`,
                    p.error !== null,
                ),
            );
    for (const t of THEMES) themePicker.append(option(t, t === "both" ? "Light and dark" : t));

    const pageLabel = el("page");
    const prev = el<HTMLButtonElement>("prev");
    const next = el<HTMLButtonElement>("next");
    function pager(more: boolean): void {
        prev.disabled = state.view.page === 0;
        next.disabled = !more;
        pageLabel.textContent = `page ${state.view.page + 1}`;
    }

    /** Applies a view change: the set or filter going back to page 0 is the caller's. */
    const setView = (change: Partial<View>, redraw: boolean | "compare"): void => {
        state = { ...state, view: { ...state.view, ...change } };
        update(redraw);
    };
    /**
     * Writes the fragment, shows the state in the controls, and redraws: everything, the compare column, or nothing.
     * `replaced`: the state came from elsewhere (a link, the file), so even a field being typed in shows it.
     */
    function update(redraw: boolean | "compare", replaced = false): void {
        urlWriter.set(encodeFragment(state));
        panel.show(state.payload, state.view.compare, replaced);
        setPicker.value = state.view.set;
        themePicker.value = state.view.theme;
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

    setPicker.addEventListener("change", () =>
        setView({ set: setPicker.value, filter: "", page: 0 }, true),
    );
    search.addEventListener("input", () => setView({ filter: search.value, page: 0 }, true));
    themePicker.addEventListener("change", () => {
        const t = THEMES.find((k) => k === themePicker.value);
        if (t !== undefined) setView({ theme: t }, false);
    });
    prev.addEventListener("click", () => setView({ page: Math.max(0, state.view.page - 1) }, true));
    next.addEventListener("click", () => setView({ page: state.view.page + 1 }, true));
    /** Takes the state in `hash` over the file's; says what could not be used. */
    const applyFragment = (hash: string): void => {
        urlWriter.known(hash.startsWith("#") ? hash.slice(1) : hash);
        // the custom selection never travels in a link: the one picked here stays
        const decoded = decodeFragment(hash, { ...fromFile, custom: state.custom });
        state = decoded.state;
        draftId++;
        const problems = decoded.error === null ? [] : [decoded.error];
        // a set this context does not have (an edited link, a pack not installed here) shows the selection
        const set = state.view.set;
        if (![...setPicker.options].some((o) => o.value === set && !o.disabled)) {
            problems.push(
                `The link's icon set ${JSON.stringify(set)} is not available here; showing the config's icons.`,
            );
            state = { ...state, view: { ...state.view, set: "selection", page: 0 } };
        }
        // an enlarged icon from a pack this context does not have (or cannot open) could never be drawn
        const focus = state.view.focus;
        const focusPack =
            focus === null
                ? undefined
                : packs.find((p) => p.id === focus.slice(0, focus.indexOf("/")));
        if (focus !== null && (focusPack === undefined || focusPack.error !== null)) {
            problems.push(
                `The link's enlarged icon ${JSON.stringify(focus)} is not available here.`,
            );
            state = { ...state, view: { ...state.view, focus: null } };
        }
        notify(problems.length === 0 ? null : problems.join(" "));
        checkBase();
        update(true, true);
    };
    // ---- focus: a cell clicked (or Enter on it) opens it enlarged; Escape closes it
    const openFocus = (target: EventTarget | null): void => {
        // the selection checkbox is not a request to enlarge
        if (target instanceof HTMLInputElement) return;
        const cell = target instanceof Element ? target.closest<HTMLElement>(".cell") : null;
        const key = cell?.dataset.key;
        if (key === undefined || key === state.view.focus) return;
        focusClose = true;
        openedBand = BANDS.find((b) => cell?.closest(`.band.${b.id}`))?.id ?? "";
        // drawn already when it is in view; otherwise it is fetched and drawn
        setView({ focus: key }, !drawings.has(key));
    };
    narrow.addEventListener("change", () => cover(state.view.focus !== null && narrow.matches));
    grid.addEventListener("click", (e) => openFocus(e.target));
    grid.addEventListener("keydown", (e) => {
        if (e.key === "Enter") openFocus(e.target);
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && state.view.focus !== null) closeFocus();
    });

    // a fragment edited by hand (or a link pasted over this page) is read again
    window.addEventListener("hashchange", () => {
        if (location.hash.slice(1) === encodeFragment(state)) return;
        applyFragment(location.hash);
    });

    applyFragment(location.hash);
}

startScheme();
trackTop();
start().catch((e: unknown) => notify(`The configurator could not start: ${message(e)}`));
