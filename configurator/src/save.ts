// Saving under `tune`: preview the text a save would write (with its diff), then save exactly what was previewed.
// Both requests carry the draft's one revision; a changed file, from either, is the "changed" answer.

import type { ConfigText, ConfigTextRequest, SaveRequest, SaveResult } from "../../src/index.js";
import { type DiffLine, lineDiff } from "./diff.js";

export const CHANGED_MESSAGE =
    "The config file, or a file it imports, changed since this page loaded.";
export const REPLACES_MESSAGE =
    "This rewrites the file: its comments and any code beyond plain settings are replaced.";

export interface SaveDeps {
    /** POST api/config-text; rejects with an error carrying `status` (409: the config changed). */
    configText(req: ConfigTextRequest): Promise<ConfigText>;
    /** POST api/save; answers a SaveResult whatever its status. */
    save(req: SaveRequest): Promise<SaveResult>;
}

export type Preview =
    | {
          kind: "preview";
          /** What the dialog shows and Confirm posts: a copy, so tuning on behind the dialog changes nothing. */
          request: ConfigTextRequest;
          text: string;
          old: string | null;
          replaces: boolean;
          diff: DiffLine[];
      }
    | { kind: "changed"; message: string }
    | { kind: "error"; message: string };

export type Saved =
    | { kind: "saved"; path: string; backup: string | null; revision: string | null }
    | { kind: "changed"; message: string }
    | { kind: "error"; message: string };

const statusOf = (e: unknown): number | undefined => {
    const s: unknown =
        typeof e === "object" && e !== null ? (e as { status?: unknown }).status : undefined;
    return typeof s === "number" ? s : undefined;
};

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function previewSave(req: ConfigTextRequest, deps: SaveDeps): Promise<Preview> {
    const request = structuredClone(req);
    try {
        const t = await deps.configText(request);
        return {
            kind: "preview",
            request,
            text: t.text,
            old: t.old,
            replaces: t.replaces,
            diff: lineDiff(t.old ?? "", t.text),
        };
    } catch (e) {
        if (statusOf(e) === 409) return { kind: "changed", message: CHANGED_MESSAGE };
        return { kind: "error", message: message(e) };
    }
}

/** Posts the previewed payload, custom selection, revision and text, exactly. */
export async function confirmSave(
    p: Extract<Preview, { kind: "preview" }>,
    deps: SaveDeps,
): Promise<Saved> {
    try {
        const r = await deps.save({ ...structuredClone(p.request), text: p.text });
        if (r.ok) return { kind: "saved", path: r.path, backup: r.backup, revision: r.revision };
        if (r.reason === "changed") return { kind: "changed", message: CHANGED_MESSAGE };
        return { kind: "error", message: r.message };
    } catch (e) {
        if (statusOf(e) === 409) return { kind: "changed", message: CHANGED_MESSAGE };
        return { kind: "error", message: message(e) };
    }
}
