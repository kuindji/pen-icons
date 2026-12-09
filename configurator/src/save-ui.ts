// The save block under `tune` (hidden elsewhere): "Save to <file>" / "Create pen-icons.config.ts", the diff dialog
// with its replaces warning, the outcome (saved, changed with "Reload from file", an error), and "Done".

import type { DiffLine } from "./diff.js";
import { type Preview, REPLACES_MESSAGE } from "./save.js";

export interface SaveUiHooks {
    /** Save clicked: preview the text for the draft. */
    preview(): void;
    /** Confirm clicked in the dialog. */
    confirm(p: Extract<Preview, { kind: "preview" }>): void;
    reload(): void;
    done(): void;
}

export type SaveOutcome =
    | { kind: "none" }
    | { kind: "busy"; text: string }
    | { kind: "saved"; path: string; backup: string | null }
    | { kind: "saved-unread"; path: string; backup: string | null }
    | { kind: "changed"; message: string }
    | { kind: "error"; message: string }
    | { kind: "done" };

export interface SaveUiView {
    /** The file's name, or null when there is none (the button creates pen-icons.config.ts). */
    file: string | null;
    /** Why Save is off; null when it can run. */
    blocked: string | null;
    outcome: SaveOutcome;
}

export interface SaveUi {
    show(v: SaveUiView): void;
    /** Opens the dialog for a preview. */
    open(p: Extract<Preview, { kind: "preview" }>): void;
}

const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

const SIGN = { same: " ", add: "+", del: "-" } as const;

function diffView(lines: DiffLine[]): HTMLElement {
    const pre = make("pre", { className: "diff" });
    for (const l of lines)
        pre.append(make("span", { className: l.kind, textContent: `${SIGN[l.kind]} ${l.text}\n` }));
    return pre;
}

export function createSaveUi(
    root: HTMLElement,
    dialog: HTMLDialogElement,
    hooks: SaveUiHooks,
): SaveUi {
    const save = make("button", { type: "button", id: "save" });
    const done = make("button", { type: "button", textContent: "Done" });
    done.title = "Stop pen-icons tune; this tab can then be closed";
    const why = make("p", { className: "why", hidden: true });
    const outcome = make("div", { className: "outcome" });
    save.addEventListener("click", () => hooks.preview());
    done.addEventListener("click", () => hooks.done());
    const row = make("div", { className: "field" });
    row.append(save, done);
    root.replaceChildren(
        make("h3", { className: "group", textContent: "Config file" }),
        row,
        why,
        outcome,
    );

    let previewed: Extract<Preview, { kind: "preview" }> | null = null;
    const title = make("h2");
    const warning = make("p", { className: "warning", textContent: REPLACES_MESSAGE });
    const body = make("div", { className: "diff-box" });
    const confirm = make("button", { type: "button", textContent: "Confirm and save" });
    const cancel = make("button", { type: "button", textContent: "Cancel" });
    confirm.addEventListener("click", () => {
        const p = previewed;
        dialog.close();
        if (p !== null) hooks.confirm(p);
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
        previewed = null;
    });
    const buttons = make("div", { className: "field" });
    buttons.append(confirm, cancel);
    dialog.replaceChildren(title, warning, body, buttons);

    return {
        show(v) {
            const finished = v.outcome.kind === "done";
            save.textContent = v.file === null ? "Create pen-icons.config.ts" : `Save to ${v.file}`;
            save.disabled = finished || v.blocked !== null || v.outcome.kind === "busy";
            done.disabled = finished;
            why.hidden = v.blocked === null || finished;
            why.textContent = v.blocked ?? "";
            outcome.replaceChildren();
            const o = v.outcome;
            const line = (text: string, className = ""): HTMLElement =>
                make("p", { className, textContent: text });
            const reload = (): HTMLButtonElement => {
                const b = make("button", { type: "button", textContent: "Reload from file" });
                b.addEventListener("click", () => hooks.reload());
                return b;
            };
            switch (o.kind) {
                case "busy":
                    outcome.append(line(o.text));
                    break;
                case "saved":
                    outcome.append(
                        line(`Saved ${o.path}.`),
                        ...(o.backup === null
                            ? []
                            : [line(`The previous file is kept as ${o.backup}.`)]),
                    );
                    break;
                case "saved-unread":
                    outcome.append(
                        line(`Saved ${o.path}; reload to keep editing.`),
                        ...(o.backup === null
                            ? []
                            : [line(`The previous file is kept as ${o.backup}.`)]),
                        reload(),
                    );
                    break;
                case "changed":
                    outcome.append(line(o.message, "error"), reload());
                    break;
                case "error":
                    outcome.append(line(o.message, "error"));
                    break;
                case "done":
                    outcome.append(
                        line("Done: pen-icons tune has stopped. You can close this tab."),
                    );
                    break;
                case "none":
                    break;
            }
        },
        open(p) {
            previewed = p;
            title.textContent =
                p.old === null ? "Create pen-icons.config.ts" : "Save the config file";
            warning.hidden = !p.replaces;
            body.replaceChildren(diffView(p.diff));
            dialog.showModal();
        },
    };
}
