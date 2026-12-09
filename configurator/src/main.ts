// The page: loads the context, keeps its state in the fragment, and draws the viewed icons through the worker.

import type { IconSet, PackInfo, TuneInitial } from "../../src/index.js";
import { getJson, getText } from "./api.js";
import type { DrawJob } from "./draw-job.js";
import { decodeFragment, encodeFragment } from "./fragment.js";
import { type Drawn, renderGrid } from "./grid.js";
import { createScheduler } from "./scheduler.js";
import { type IconRef, pageOf, viewIcons } from "./sets.js";
import { type PageState, stateFromInitial, THEMES, type View } from "./state.js";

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
    const decoded = decodeFragment(location.hash, fromFile);
    let state: PageState = decoded.state;
    notify(decoded.error);

    // ---- the fragment
    const writeFragment = (): void => {
        const url = new URL(location.href);
        url.hash = encodeFragment(state);
        history.replaceState(history.state, "", url.href);
    };

    // ---- the draft's base against the file as it is now
    const current = initial.file?.revision ?? "";
    if (initial.canSave && state.base !== current) {
        const box = el("changed");
        box.hidden = false;
        el("load-file").addEventListener("click", () => {
            state = { ...fromFile, view: state.view };
            box.hidden = true;
            update(true);
        });
        el("keep-draft").addEventListener("click", () => {
            box.hidden = true;
        });
    }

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
        if (!("done" in r)) drawings.set(r.key, r);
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
        const fetched = await Promise.allSettled(wanted.map(svgOf));
        const icons: DrawJob["icons"] = [];
        fetched.forEach((f, i) => {
            const icon = wanted[i];
            if (icon === undefined) return;
            if (f.status === "fulfilled") icons.push({ ...icon, svg: f.value });
            else
                drawings.set(`${icon.pack}/${icon.name}`, {
                    id,
                    channel: "main",
                    key: `${icon.pack}/${icon.name}`,
                    icon: null,
                    error: `cannot load the icon: ${message(f.reason)}`,
                    markup: [],
                    work: [],
                });
        });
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
        writeFragment();
        setPicker.value = state.view.set;
        themePicker.value = state.view.theme;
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
    // a fragment edited by hand (or a link pasted over this page) is read again
    window.addEventListener("hashchange", () => {
        if (location.hash.slice(1) === encodeFragment(state)) return;
        const again = decodeFragment(location.hash, fromFile);
        state = { ...again.state, view: { ...again.state.view } };
        notify(again.error);
        search.value = "";
        update(true);
    });

    if (!setPicker.querySelector(`option[value="${CSS.escape(state.view.set)}"]`))
        setView({ set: "selection" }, false);
    update(true);
}

start().catch((e: unknown) => notify(`The configurator could not start: ${message(e)}`));
