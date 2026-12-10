// The hosted configurator (pen-icons.bearingkind.com): dist-site/ holds the built page and, under api/, the answers
// the page asks for, written as static files from the bench's context in hosted mode (this repo's installed packs,
// the fixture and the samples, the config's defaults; no saving). `_headers` gives the extensionless answers their
// types; licences/ holds the packs' licences. Deployed by `bun run site:deploy` (Cloudflare, wrangler.jsonc).

import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { devContext } from "../configurator/dev-context.js";
import type { PackInfo } from "../src/index.js";
import { handleApi } from "../src/node.js";
import { buildConfigurator } from "./build-configurator.js";

const repo = resolve(import.meta.dir, "..");
const out = join(repo, "dist-site");

const HEADERS = `/api/*
  Cache-Control: no-cache
  X-Content-Type-Options: nosniff
/api/initial
  Content-Type: application/json; charset=utf-8
/api/packs
  Content-Type: application/json; charset=utf-8
/api/sets
  Content-Type: application/json; charset=utf-8
/api/svg/*
  Content-Type: text/plain; charset=utf-8
`;

const LICENCES: { file: string; from: string }[] = [
    { file: "licences/lucide-static.txt", from: "node_modules/lucide-static/LICENSE" },
    { file: "licences/tabler-icons.txt", from: "node_modules/@tabler/icons/LICENSE" },
];

const ctx = devContext(repo, { hosted: true });

/** The page's request `path` answered as the bench answers it; a refusal stops the build. */
async function answer(path: string): Promise<string> {
    const r = await handleApi(ctx, "GET", path, "");
    if (r.status !== 200) throw new Error(`${path}: ${r.status} ${r.body}`);
    return r.body;
}

function write(rel: string, content: string): void {
    const file = join(out, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
}

await buildConfigurator(out);
for (const route of ["initial", "packs", "sets"])
    write(`api/${route}`, await answer(`/api/${route}`));
const packs = JSON.parse(await answer("/api/packs")) as PackInfo[];
let icons = 0;
for (const p of packs) {
    if (p.error !== null) throw new Error(`pack ${p.id}: ${p.error}`);
    for (const name of p.names) {
        // the page asks for encodeURIComponent(name); a static file answers only when that is the name itself
        if (encodeURIComponent(name) !== name)
            throw new Error(`${p.id}/${name}: not a plain file name`);
        write(`api/svg/${p.id}/${name}`, await answer(`/api/svg/${p.id}/${name}`));
        icons++;
    }
}
for (const l of LICENCES) {
    mkdirSync(dirname(join(out, l.file)), { recursive: true });
    copyFileSync(join(repo, l.from), join(out, l.file));
}
write("_headers", HEADERS);
console.log(`${relative(repo, out)}/: the page, ${packs.length} packs, ${icons} icons`);
