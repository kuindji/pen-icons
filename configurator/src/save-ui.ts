// The save section under `tune` (hidden elsewhere): "Save to <file>" / "Create config", the diff dialog
// with its replaces warning, the outcome (saved, changed with "Reload file", an error), and "Done".

import type { DiffLine } from "./diff.js";
import { type Preview, REPLACES_MESSAGE } from "./save.js";
import { make } from "./dom.js";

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

const SIGN = { same: " ", add: "+", del: "-" } as const;

function diffView(lines: DiffLine[]): HTMLElement {
    const pre = make("pre", { className: "diff" });
    for (const l of lines)
        pre.append(make("span", { className: l.kind, textContent: `${SIGN[l.kind]} ${l.text}` }));
    return pre;
}

export function createSaveUi(
    root: HTMLElement,
    dialog: HTMLDialogElement,
    hooks: SaveUiHooks,
): SaveUi {
    const save = make("button", { type: "button", id: "save", className: "primary" });
    const done = make("button", { type: "button", className: "ghost-btn", textContent: "Done" });
    done.title = "Stop pen-icons tune so you can close this tab";
    const why = make("p", { className: "why", hidden: true });
    const outcome = make("div", { className: "outcome" });
    save.addEventListener("click", () => hooks.preview());
    done.addEventListener("click", () => hooks.done());
    const row = make("div", { className: "action-row" });
    row.append(save, done);
    root.replaceChildren(
        make("h3", { className: "section-title", textContent: "Config file" }),
        row,
        why,
        outcome,
    );

    let previewed: Extract<Preview, { kind: "preview" }> | null = null;
    const title = make("h2");
    const warning = make("p", { className: "warning", textContent: REPLACES_MESSAGE });
    const body = make("div", { className: "diff-box" });
    const confirm = make("button", {
        type: "button",
        textContent: "Save changes",
        className: "primary",
    });
    const cancel = make("button", { type: "button", className: "ghost-btn", textContent: "Cancel" });
    confirm.addEventListener("click", () => {
        const p = previewed;
        dialog.close();
        if (p !== null) hooks.confirm(p);
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
        previewed = null;
    });
    const buttons = make("div", { className: "dialog-actions" });
    buttons.append(cancel, confirm);
    dialog.replaceChildren(title, warning, body, buttons);

    return {
        show(v) {
            const finished = v.outcome.kind === "done";
            save.textContent = v.file === null ? "Create config" : `Save to ${v.file}`;
            save.disabled = finished || v.blocked !== null || v.outcome.kind === "busy";
            done.disabled = finished;
            why.hidden = v.blocked === null || finished;
            why.textContent = v.blocked ?? "";
            outcome.replaceChildren();
            const o = v.outcome;
            const line = (text: string, className = ""): HTMLElement =>
                make("p", { className, textContent: text });
            const reload = (): HTMLButtonElement => {
                const b = make("button", {
                    type: "button",
                    className: "small-btn",
                    textContent: "Reload file",
                });
                b.addEventListener("click", () => hooks.reload());
                return b;
            };
            switch (o.kind) {
                case "busy":
                    outcome.append(line(o.text, "muted"));
                    break;
                case "saved":
                    outcome.append(
                        line(`Saved ${o.path}.`, "saved-note"),
                        ...(o.backup === null ? [] : [line(`Backup: ${o.backup}`, "muted")]),
                    );
                    break;
                case "saved-unread":
                    outcome.append(
                        line(`Saved ${o.path}. Reload to continue editing.`),
                        ...(o.backup === null ? [] : [line(`Backup: ${o.backup}`, "muted")]),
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
                    outcome.append(line("Tune stopped. You can close this tab.", "muted"));
                    break;
                case "none":
                    break;
            }
        },
        open(p) {
            previewed = p;
            title.textContent = p.old === null ? "Create pen-icons.config.ts" : "Save config";
            confirm.textContent = p.old === null ? "Create file" : "Save changes";
            warning.hidden = !p.replaces;
            body.replaceChildren(diffView(p.diff));
            dialog.showModal();
        },
    };
}
