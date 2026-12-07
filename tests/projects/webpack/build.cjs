// `node build.cjs` builds the production web bundle into dist/; `node build.cjs node` the Node bundle into
// dist-node/ (`--config <file>` passes the plugin another config file). Writes modules.json (every module id of the
// build) and cached-modules.json (those restored from the persistent cache, not built), and exits 1 on errors.
const { writeFileSync } = require("node:fs");
const { compile, errorsOf, make, moduleList } = require("./lib.cjs");

const args = process.argv.slice(2);
const target = args.includes("node") ? "node" : "web";
const at = args.indexOf("--config");
const plugin = at === -1 ? {} : { config: args[at + 1] };

compile(make({ target, plugin })).then(
    (stats) => {
        if (stats.hasErrors()) {
            console.error(errorsOf(stats));
            process.exit(1);
        }
        const modules = moduleList(stats);
        if (target === "web") {
            writeFileSync("modules.json", JSON.stringify(modules.map((m) => m.id)));
            writeFileSync(
                "cached-modules.json",
                JSON.stringify(modules.filter((m) => m.cached).map((m) => m.id)),
            );
        }
    },
    (e) => {
        console.error(e);
        process.exit(1);
    },
);
