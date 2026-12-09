// The outputs block: download targets, "Download all" with progress and Cancel, what a download left out, and the
// config file. It reports clicks; the page runs them.

import { TARGETS, type Target } from "../../src/index.js";
import { make } from "./dom.js";

export interface OutputsHooks {
    targets(t: Target[]): void;
    downloadAll(): void;
    cancel(): void;
    downloadConfig(): void;
}

export interface OutputsView {
    targets: Target[];
    /** Why "Download all" is off (no target, stray overrides, nothing selected); null when it can run. */
    blocked: string | null;
    /** A download is running: its progress text. */
    running: string | null;
    /** The last download's outcome: an error, or what it left out. */
    result: {
        error: string | null;
        failed: { key: string; error: string }[];
        saved: boolean;
    } | null;
}

export interface OutputsPanel {
    show(v: OutputsView): void;
}

export function createOutputsPanel(root: HTMLElement, hooks: OutputsHooks): OutputsPanel {
    const boxes = new Map<Target, HTMLInputElement>();
    const targets = make("fieldset", { className: "targets" });
    targets.append(make("legend", { textContent: "Download as" }));
    for (const t of TARGETS) {
        const box = make("input", { type: "checkbox", value: t, id: `target-${t}` });
        box.addEventListener("change", () =>
            hooks.targets(TARGETS.filter((k) => boxes.get(k)?.checked === true)),
        );
        boxes.set(t, box);
        // the box inside its label, so the pair never wraps apart
        const label = make("label", { className: "check" });
        label.append(box, t);
        targets.append(label);
    }
    const all = make("button", {
        type: "button",
        id: "download-all",
        textContent: "Download all",
        className: "primary",
    });
    const cancel = make("button", { type: "button", textContent: "Cancel", hidden: true });
    const config = make("button", { type: "button", textContent: "Config" });
    config.title = "Download pen-icons.config.ts for these settings and this selection";
    const why = make("p", { className: "why", hidden: true });
    const progress = make("span", { className: "progress" });
    const result = make("div", { className: "result", hidden: true });
    all.addEventListener("click", () => hooks.downloadAll());
    cancel.addEventListener("click", () => hooks.cancel());
    config.addEventListener("click", () => hooks.downloadConfig());
    const row = make("div", { className: "field" });
    row.append(all, cancel, config, progress);
    root.replaceChildren(
        make("h3", { className: "group", textContent: "Download" }),
        targets,
        row,
        why,
        result,
    );

    return {
        show(v) {
            for (const [t, box] of boxes) box.checked = v.targets.includes(t);
            const running = v.running !== null;
            all.disabled = running || v.blocked !== null;
            cancel.hidden = !running;
            for (const box of boxes.values()) box.disabled = running;
            progress.textContent = v.running ?? "";
            why.hidden = v.blocked === null || running;
            why.textContent = v.blocked ?? "";
            result.hidden = v.result === null || running;
            result.replaceChildren();
            if (v.result === null || running) return;
            if (v.result.error !== null)
                result.append(make("p", { className: "error", textContent: v.result.error }));
            else if (v.result.saved)
                result.append(make("p", { textContent: "Saved pen-icons.zip." }));
            if (v.result.failed.length > 0) {
                const details = make("details");
                details.append(
                    make("summary", {
                        textContent: `${v.result.failed.length} left out (could not be fetched or drawn)`,
                    }),
                );
                const list = make("ul");
                for (const f of v.result.failed)
                    list.append(make("li", { textContent: `${f.key}: ${f.error}` }));
                details.append(list);
                result.append(details);
            }
        },
    };
}
