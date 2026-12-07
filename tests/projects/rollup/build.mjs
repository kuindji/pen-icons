// `node build.mjs` builds the production web bundle into dist/ with Rollup and pen-icons/rollup; `node build.mjs
// node` the Node bundle into dist-node/. Writes modules.json (the chunks' module ids) for the web build; exits 1 on
// errors.
import { writeFileSync } from "node:fs";
import { rollup } from "rollup";
import { options } from "./config.mjs";

const node = process.argv.includes("node");
try {
    const config = options({ target: node ? "node" : "web" });
    const bundle = await rollup(config);
    const { output } = await bundle.write(config.output);
    await bundle.close();
    if (!node)
        writeFileSync(
            "modules.json",
            JSON.stringify(
                output.flatMap((o) => (o.type === "chunk" ? Object.keys(o.modules) : [])),
            ),
        );
} catch (e) {
    console.error(e?.message ?? e);
    process.exit(1);
}
