// The dev bench's TuneContext: this repository's packs, the fixture and the samples; saving is off. With `hosted`, the
// same context for the public site (scripts/build-site.ts): the config's defaults, no custom icons.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXTURE_ICONS, FIXTURE_SEED, FIXTURE_SIZES } from "../scripts/fixture.js";
import {
    configSource,
    type IconSet,
    PACK_IDS,
    type PackId,
    type PackInfo,
    resolveConfig,
    tunePayload,
    withTuned,
} from "../src/index.js";
import { ApiError, openPack, type Pack, PACKAGE_VERSION, type TuneContext } from "../src/node.js";

const CUSTOM_DIR = "tests/fixtures/custom";

const SAMPLES: { id: string; label: string; pack: PackId; file: string }[] = [
    { id: "sample-lucide", label: "Lucide sample", pack: "lucide", file: "samples/lucide.json" },
    { id: "sample-tabler", label: "Tabler sample", pack: "tabler", file: "samples/tabler.json" },
    {
        id: "sample-tabler-filled",
        label: "Tabler filled sample",
        pack: "tabler-filled",
        file: "samples/tabler-filled.json",
    },
];

const packIdOf = (pack: string): PackId => {
    const id = PACK_IDS.find((p) => p === pack);
    if (id === undefined) throw new Error(`unknown pack ${pack}`);
    return id;
};

const FIXTURE: IconSet["icons"] = FIXTURE_ICONS.map((i) => ({
    pack: packIdOf(i.pack),
    name: i.name,
}));

function namesIn(file: string): string[] {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(raw) || !raw.every((n) => typeof n === "string"))
        throw new Error(`${file} is not a list of icon names`);
    return raw;
}

/**
 * The bench in `repo`: Pen over the fixture; packs from the repo's node_modules. The bench uses the fixture's seed and
 * sizes and this repo's custom test icons; `hosted` uses the config's defaults and no custom pack.
 */
export function devContext(repo: string, opts: { hosted?: boolean } = {}): TuneContext {
    const hosted = opts.hosted === true;
    const fixture = hosted ? FIXTURE.filter((i) => i.pack !== "custom") : FIXTURE;
    const lists: Record<string, string[]> = {};
    for (const { pack, name } of fixture) (lists[pack] ??= []).push(name);
    // the bench's config: what initial() reports and what config-text writes over
    const base = resolveConfig(
        hosted
            ? { icons: lists }
            : {
                  seed: FIXTURE_SEED,
                  sizes: FIXTURE_SIZES,
                  icons: lists,
                  custom: { dir: CUSTOM_DIR },
              },
    );
    const customDir = hosted ? undefined : CUSTOM_DIR;
    const packIds = PACK_IDS.filter((id) => !(hosted && id === "custom"));
    const opened = new Map<PackId, Promise<Pack>>();
    const pack = (id: PackId): Promise<Pack> => {
        let p = opened.get(id);
        if (p === undefined) {
            p = openPack(
                id,
                customDir === undefined ? { baseDir: repo } : { baseDir: repo, customDir },
            );
            opened.set(id, p);
        }
        return p;
    };
    return {
        async initial() {
            return {
                payload: tunePayload(base),
                custom: base.icons?.custom ?? [],
                customDir: customDir ?? null,
                overrides: {},
                idPrefix: base.out.idPrefix,
                targets: ["svg"],
                file: null,
                canSave: false,
                generator: `pen-icons@${PACKAGE_VERSION}`,
            };
        },
        async packs() {
            const out: PackInfo[] = [];
            for (const id of packIds) {
                const p = await pack(id);
                out.push({
                    id,
                    version: p.version,
                    license: p.license,
                    names: await p.list(),
                    error: null,
                });
            }
            return out;
        },
        async sets() {
            return [
                { id: "fixture", label: "Fixture", icons: fixture },
                ...SAMPLES.map((s) => ({
                    id: s.id,
                    label: s.label,
                    icons: namesIn(join(repo, s.file)).map((name) => ({ pack: s.pack, name })),
                })),
            ];
        },
        async svg(id, name) {
            return (await pack(id)).read(name);
        },
        async configText(req) {
            if (req.revision !== "")
                throw new ApiError(
                    409,
                    "the dev bench has no config file (revision must be empty)",
                );
            return {
                text: configSource(withTuned(base, req.payload, req.custom), "ts"),
                old: null,
                replaces: false,
            };
        },
        async save() {
            return { ok: false, reason: "invalid", message: "saving is off on the dev bench" };
        },
    };
}
