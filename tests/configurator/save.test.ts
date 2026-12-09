import { describe, expect, test } from "bun:test";
import {
    afterSave,
    CHANGED_MESSAGE,
    confirmSave,
    previewSave,
} from "../../configurator/src/save.js";
import type { ConfigText, ConfigTextRequest, SaveRequest, SaveResult } from "../../src/index.js";

const REV = "a".repeat(64);
const request: ConfigTextRequest = {
    payload: { style: "pen", settings: {}, seed: "s", icons: { lucide: ["bell"] } },
    custom: ["ring"],
    revision: REV,
};

/** An API failure as api.ts throws it: a status and the server's message. */
const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

function deps(o: { text?: ConfigText | Error; save?: SaveResult | Error } = {}) {
    const calls: { configText: ConfigTextRequest[]; save: SaveRequest[] } = {
        configText: [],
        save: [],
    };
    return {
        calls,
        deps: {
            async configText(r: ConfigTextRequest): Promise<ConfigText> {
                calls.configText.push(r);
                if (o.text instanceof Error) throw o.text;
                return o.text ?? { text: "new\n", old: "old\n", replaces: true };
            },
            async save(r: SaveRequest): Promise<SaveResult> {
                calls.save.push(r);
                if (o.save instanceof Error) throw o.save;
                return (
                    o.save ?? {
                        ok: true,
                        path: "/p/pen-icons.config.ts",
                        backup: "/p/pen-icons.config.ts.bak",
                        revision: "b".repeat(64),
                    }
                );
            },
        },
    };
}

describe("previewSave / confirmSave", () => {
    test("the preview carries the request it was made for, the text, the diff and the replaces warning", async () => {
        const d = deps();
        const p = await previewSave(request, d.deps);
        if (p.kind !== "preview") throw new Error(p.kind);
        expect(p.request).toEqual(request);
        expect(p.text).toBe("new\n");
        expect(p.replaces).toBe(true);
        expect(p.diff).toEqual([
            { kind: "del", text: "old" },
            { kind: "add", text: "new" },
        ]);
        expect(d.calls.configText).toEqual([request]);
    });

    test("confirm posts exactly what the preview showed, whatever changed behind the dialog", async () => {
        const d = deps();
        const p = await previewSave(request, d.deps);
        if (p.kind !== "preview") throw new Error(p.kind);
        // tuning on behind the dialog mutates nothing the preview holds
        (request.payload as { seed: string }).seed = "changed later";
        const r = await confirmSave(p, d.deps);
        expect(d.calls.save).toEqual([
            {
                payload: { ...p.request.payload, seed: "s" },
                custom: ["ring"],
                revision: REV,
                text: "new\n",
            },
        ]);
        expect(r).toEqual({
            kind: "saved",
            path: "/p/pen-icons.config.ts",
            backup: "/p/pen-icons.config.ts.bak",
            revision: "b".repeat(64),
        });
        (request.payload as { seed: string }).seed = "s";
    });

    test("a changed file, from either request, is the changed answer", async () => {
        const a = await previewSave(
            request,
            deps({ text: failure(409, "the config changed") }).deps,
        );
        expect(a).toEqual({ kind: "changed", message: CHANGED_MESSAGE });
        const d = deps({
            save: { ok: false, reason: "changed", message: "the file changed on disk" },
        });
        const p = await previewSave(request, d.deps);
        if (p.kind !== "preview") throw new Error(p.kind);
        expect(await confirmSave(p, d.deps)).toEqual({ kind: "changed", message: CHANGED_MESSAGE });
    });

    test("other failures are errors with the server's message", async () => {
        expect(
            await previewSave(
                request,
                deps({ text: failure(400, "custom.dir: is required") }).deps,
            ),
        ).toEqual({
            kind: "error",
            message: "custom.dir: is required",
        });
        const d = deps({
            save: { ok: false, reason: "invalid", message: "the text is not what was previewed" },
        });
        const p = await previewSave(request, d.deps);
        if (p.kind !== "preview") throw new Error(p.kind);
        expect(await confirmSave(p, d.deps)).toEqual({
            kind: "error",
            message: "the text is not what was previewed",
        });
    });

    test("a save whose read-back failed has no revision", async () => {
        const d = deps({ save: { ok: true, path: "/p/x", backup: null, revision: null } });
        const p = await previewSave(request, d.deps);
        if (p.kind !== "preview") throw new Error(p.kind);
        expect(await confirmSave(p, d.deps)).toEqual({
            kind: "saved",
            path: "/p/x",
            backup: null,
            revision: null,
        });
    });
});

describe("afterSave", () => {
    const NEW = "b".repeat(64);
    const saved = { kind: "saved", path: "/p/x", backup: null, revision: NEW } as const;

    test("the draft that saved is bound to the new revision", () => {
        expect(afterSave(saved, { base: REV, sameDraft: true, current: REV })).toEqual({
            current: NEW,
            base: NEW,
            mustReload: false,
        });
    });

    test("a draft that replaced it meanwhile (a pasted link) keeps its base; the file moved on regardless", () => {
        expect(afterSave(saved, { base: null, sameDraft: false, current: REV })).toEqual({
            current: NEW,
            base: null,
            mustReload: false,
        });
        expect(afterSave(saved, { base: REV, sameDraft: false, current: REV })).toEqual({
            current: NEW,
            base: REV,
            mustReload: false,
        });
    });

    test("saved, but the new revision is unknown: Save waits for a reload", () => {
        expect(
            afterSave({ ...saved, revision: null }, { base: REV, sameDraft: true, current: REV }),
        ).toEqual({ current: REV, base: REV, mustReload: true });
    });

    test("changed or an error changes nothing", () => {
        const at = { base: REV, sameDraft: true, current: REV };
        expect(afterSave({ kind: "changed", message: "m" }, at)).toEqual({
            current: REV,
            base: REV,
            mustReload: false,
        });
        expect(afterSave({ kind: "error", message: "m" }, at)).toEqual({
            current: REV,
            base: REV,
            mustReload: false,
        });
    });
});
