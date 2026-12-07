// A production iOS bundle with Metro.runBuild: `node bundle.mjs [entry] [out] [--reset]`. Writes the module paths
// Metro serialized to modules.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import Metro from "metro";
import { mergeConfig } from "metro-config";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const [entry = "index.js", out = "dist/main.js"] = args;
mkdirSync(dirname(out), { recursive: true });
const config = await Metro.loadConfig({ resetCache: process.argv.includes("--reset") });
// Metro calls the filter more than once per module: its path is its identity
const modules = new Set();
const filter = config.serializer.processModuleFilter;
const recording = mergeConfig(config, {
    serializer: {
        processModuleFilter: (m) => {
            modules.add(m.path);
            return filter(m);
        },
    },
});
try {
    await Metro.runBuild(recording, {
        entry,
        out,
        platform: "ios",
        minify: true,
        dev: false,
        sourceMap: false,
    });
} catch (e) {
    console.error(`BUILD FAILED: ${e?.message ?? e}`);
    process.exit(1);
}
writeFileSync("modules.json", JSON.stringify([...modules]));
