// `bun build.mjs` builds the production web bundle into dist/ with Bun.build and pen-icons/bun; `bun build.mjs node`
// the Node bundle into dist-node/. Writes modules.json (the metafile's inputs) for the web build; exits 1 on errors.
import { writeFileSync } from "node:fs";
import penIcons from "pen-icons/bun";

const node = process.argv.includes("node");
let result;
try {
    result = await Bun.build({
        entrypoints: ["./src/main.mjs"],
        outdir: node ? "dist-node" : "dist",
        target: node ? "node" : "browser",
        minify: !node,
        metafile: true,
        plugins: [penIcons()],
    });
} catch (e) {
    console.error(e?.errors?.map((x) => x.message).join("\n") ?? e);
    process.exit(1);
}
if (!result.success) {
    console.error(result.logs.map((l) => l.message).join("\n"));
    process.exit(1);
}
if (!node) writeFileSync("modules.json", JSON.stringify(Object.keys(result.metafile.inputs)));
