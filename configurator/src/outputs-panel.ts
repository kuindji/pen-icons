// The export section: target format chips, "Download zip" with progress and Cancel, "Config", and the skipped icons
// report. Reports clicks; the page runs them.

import { TARGETS, type Target } from "../../src/index.js";
import { make } from "./dom.js";
import { glyph } from "./icons.js";

const TARGET_LABEL: Record<Target, string> = {
    svg: "SVG",
    react: "React",
    "react-native": "React Native",
};

export interface OutputsHooks {
    targets(t: Target[]): void;
    downloadAll(): void;
    cancel(): void;
    downloadConfig(): void;
}

export interface OutputsView {
    targets: Target[];
    /** Selected icon count, shown on the download button. */
    count: number;
    /** Why download is off (no target, stray overrides, nothing selected); null when it can run. */
    blocked: string | null;
    /** Why config download is off (stray overrides); null when it can run. */
    configBlocked: string | null;
    /** A download is running: its progress text. */
    running: string | null;
    /** The last download's outcome: an error, or what it left out. */
    result: {
        error: string | null;
        failed: { key: string; error: string }[];
        warnings: string[];
        saved: boolean;
    } | null;
}

export interface OutputsPanel {
    show(v: OutputsView): void;
}

export function createOutputsPanel(root: HTMLElement, hooks: OutputsHooks): OutputsPanel {
    const boxes = new Map<Target, { input: HTMLInputElement; label: HTMLLabelElement }>();
    const targets = make("fieldset", { className: "targets" });
    const legend = make("legend", { className: "sr-only", textContent: "Export formats" });
    targets.append(legend);
    for (const t of TARGETS) {
        const input = make("input", { type: "checkbox", value: t, id: `target-${t}` });
        input.addEventListener("change", () =>
            hooks.targets(TARGETS.filter((k) => boxes.get(k)?.input.checked === true)),
        );
        const label = make("label", { className: "target-chip" });
        label.append(input, make("span", { textContent: TARGET_LABEL[t] }));
        boxes.set(t, { input, label });
        targets.append(label);
    }

    const all = make("button", {
        type: "button",
        id: "download-all",
        className: "primary",
    });
    const allLabel = make("span", { textContent: "Download zip" });
    all.append(glyph("download", 14), allLabel);

    const cancel = make("button", { type: "button", textContent: "Cancel", hidden: true });
    const config = make("button", {
        type: "button",
        className: "ghost-btn",
        textContent: "Config",
    });
    config.title = "Download pen-icons.config.ts";
    const why = make("p", { className: "why", hidden: true });
    const progress = make("p", { className: "progress", hidden: true });
    const result = make("div", { className: "result", hidden: true });

    all.addEventListener("click", () => hooks.downloadAll());
    cancel.addEventListener("click", () => hooks.cancel());
    config.addEventListener("click", () => hooks.downloadConfig());

    const row = make("div", { className: "action-row" });
    row.append(all, cancel, config);
    root.replaceChildren(
        make("h3", { className: "section-title", textContent: "Export" }),
        targets,
        row,
        progress,
        why,
        result,
    );

    return {
        show(v) {
            for (const [t, { input, label }] of boxes) {
                const checked = v.targets.includes(t);
                input.checked = checked;
                label.classList.toggle("active", checked);
            }
            const running = v.running !== null;
            allLabel.textContent = v.count > 0 ? `Download zip (${v.count})` : "Download zip";
            all.disabled = running || v.blocked !== null;
            config.disabled = v.configBlocked !== null;
            config.title = v.configBlocked ?? "Download pen-icons.config.ts";
            cancel.hidden = !running;
            for (const { input } of boxes.values()) input.disabled = running;
            progress.hidden = !running;
            progress.textContent = v.running ?? "";
            why.hidden = v.blocked === null || running;
            why.textContent = v.blocked ?? "";
            result.hidden = v.result === null || running;
            result.replaceChildren();
            if (v.result === null || running) return;
            if (v.result.error !== null)
                result.append(make("p", { className: "error", textContent: v.result.error }));
            else if (v.result.saved)
                result.append(
                    make("p", { className: "saved-note", textContent: "Saved pen-icons.zip." }),
                );
            if (v.result.failed.length > 0) {
                const details = make("details");
                details.append(
                    make("summary", {
                        textContent: `${v.result.failed.length} skipped`,
                    }),
                );
                const list = make("ul");
                for (const f of v.result.failed)
                    list.append(make("li", { textContent: `${f.key}: ${f.error}` }));
                details.append(list);
                result.append(details);
            }
            if (v.result.warnings.length > 0) {
                const details = make("details");
                details.append(
                    make("summary", {
                        textContent: `${v.result.warnings.length} without animation`,
                    }),
                );
                const list = make("ul");
                for (const w of v.result.warnings) list.append(make("li", { textContent: w }));
                details.append(list);
                result.append(details);
            }
        },
    };
}
