// `node build.mjs` builds the production web bundle into dist/ with esbuild and pen-icons/esbuild; `node build.mjs
// node` the Node bundle into dist-node/. Writes modules.json (the metafile's inputs) for the web build; exits 1 on
// errors.
import { writeFileSync } from "node:fs";
import { build } from "esbuild";
import { options } from "./config.mjs";

const node = process.argv.includes("node");
try {
    const result = await build(options({ target: node ? "node" : "web" }));
    if (!node) writeFileSync("modules.json", JSON.stringify(Object.keys(result.metafile.inputs)));
} catch (e) {
    console.error(e?.errors?.map((x) => x.text).join("\n") ?? e);
    process.exit(1);
}
