// The page: loads the context, keeps its state in the fragment, and draws the viewed icons through the worker.

import type { IconSet, PackInfo, TuneInitial } from "../../src/index.js";
import { getJson, getText } from "./api.js";
import type { DrawJob, Drawn } from "./draw-job.js";
import { decodeFragment, encodeFragment } from "./fragment.js";
import { renderGrid } from "./grid.js";
import { jobIcons } from "./job-icons.js";
import { createPanel } from "./panel.js";
import { createScheduler } from "./scheduler.js";
import { type IconRef, pageOf, viewIcons } from "./sets.js";
import { type PageState, stateFromInitial, THEMES, type View } from "./state.js";
import { createUrlWriter } from "./url-writer.js";

const el = <T extends HTMLElement>(id: string): T => {
    const found = document.getElementById(id);
    if (found === null) throw new Error(`the page has no #${id}`);
    return found as T;
};

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function notify(text: string | null): void {
    const box = el("notice");
    box.hidden = text === null;
    box.textContent = text ?? "";
}

async function start(): Promise<void> {
    const [initial, packs, sets] = await Promise.all([
        getJson<TuneInitial>("api/initial"),
        getJson<PackInfo[]>("api/packs"),
        getJson<IconSet[]>("api/sets"),
    ]);
    const fromFile = stateFromInitial(initial);
    let state: PageState = fromFile;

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

    // ---- the draft's base against the file as it is now
    const current = initial.file?.revision ?? "";
    const changed = el("changed");
    /** Shows the warning when this draft did not start from the file as it is now. */
    const checkBase = (): void => {
        changed.hidden = !(initial.canSave && state.base !== current);
    };
    el("load-file").addEventListener("click", () => {
        state = { ...fromFile, view: state.view };
        checkBase();
        update(true);
    });
    el("keep-draft").addEventListener("click", () => {
        changed.hidden = true;
    });

    // ---- drawing
    const worker = new Worker("worker.js", { type: "module" });
    const scheduler = createScheduler(
        (m) => worker.postMessage(m),
        (fn) => requestAnimationFrame(() => fn()),
    );
    const drawings = new Map<string, Drawn>();
    const svgs = new Map<string, Promise<string>>();
    let latest = 0;
    let shown: IconRef[] = [];
    let total = 0;
    let framed = false;
    const grid = el("grid");
    const status = el("status");

    const render = (): void => {
        framed = false;
        renderGrid(grid, shown, drawings, state.view.theme, latest, state.view.focus);
        const busy = scheduler.busy("main");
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
        if ("key" in r) drawings.set(r.key, r);
        renderSoon();
    });
    worker.addEventListener("error", (e) => {
        notify(`The drawing worker failed: ${e.message || "it could not be loaded"}.`);
    });

    const svgOf = (icon: IconRef): Promise<string> => {
        const key = `${icon.pack}/${icon.name}`;
        let p = svgs.get(key);
        if (p === undefined) {
            p = getText(
                `api/svg/${encodeURIComponent(icon.pack)}/${encodeURIComponent(icon.name)}`,
            );
            svgs.set(key, p);
            // a failure is tried again next time
            p.catch(() => svgs.delete(key));
        }
        return p;
    };

    const iconOf = (key: string): IconRef | null => {
        const at = key.indexOf("/");
        const pack = packs.find((p) => p.id === key.slice(0, at));
        return at < 0 || pack === undefined ? null : { pack: pack.id, name: key.slice(at + 1) };
    };

    /** Draws what the view shows (and the focused icon), as one main-channel job. */
    const draw = async (): Promise<void> => {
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
        for (const key of drawings.keys()) if (!keys.has(key)) drawings.delete(key);
        pager(page.more);
        const id = scheduler.begin("main");
        latest = id;
        renderSoon();
        const got = await jobIcons(id, wanted, svgOf, (i) => i === latest);
        // a newer view or setting began while these were fetched
        if (got === null) return;
        const { icons, failed } = got;
        for (const f of failed) drawings.set(f.key, f);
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
        scheduler.send(id, job);
        renderSoon();
    };

    // ---- the settings panel
    const panel = createPanel(el("panel"), {
        change(payload, o) {
            // another style: the compare column starts over
            const view = o.styleChanged
                ? { ...state.view, compare: { kind: "none" as const } }
                : state.view;
            state = { ...state, payload, view };
            update(true);
        },
    });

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
    const setView = (change: Partial<View>, redraw: boolean): void => {
        state = { ...state, view: { ...state.view, ...change } };
        update(redraw);
    };
    function update(redraw: boolean): void {
        urlWriter.set(encodeFragment(state));
        panel.show(state.payload);
        setPicker.value = state.view.set;
        themePicker.value = state.view.theme;
        if (search.value !== state.view.filter) search.value = state.view.filter;
        if (redraw) void draw().catch((e: unknown) => notify(message(e)));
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
        const decoded = decodeFragment(hash, fromFile);
        state = decoded.state;
        const problems = decoded.error === null ? [] : [decoded.error];
        // a set this context does not have (an edited link, a pack not installed here) shows the selection
        const set = state.view.set;
        if (![...setPicker.options].some((o) => o.value === set && !o.disabled)) {
            problems.push(
                `The link's icon set ${JSON.stringify(set)} is not available here; showing the config's icons.`,
            );
            state = { ...state, view: { ...state.view, set: "selection", page: 0 } };
        }
        notify(problems.length === 0 ? null : problems.join(" "));
        checkBase();
        update(true);
    };
    // a fragment edited by hand (or a link pasted over this page) is read again
    window.addEventListener("hashchange", () => {
        if (location.hash.slice(1) === encodeFragment(state)) return;
        applyFragment(location.hash);
    });

    applyFragment(location.hash);
}

start().catch((e: unknown) => notify(`The configurator could not start: ${message(e)}`));
