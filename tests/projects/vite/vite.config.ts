import { writeFileSync } from "node:fs";
import penIcons from "pen-icons/vite";
import { defineConfig, type Plugin } from "vite";

/** Writes the client build's module ids to modules.json (the harness counts Pen Icons modules there). */
const moduleList: Plugin = {
    name: "module-list",
    apply: (_config, env) => env.command === "build" && env.isSsrBuild !== true,
    generateBundle(_options, bundle) {
        const ids = Object.values(bundle).flatMap((f) =>
            f.type === "chunk" ? Object.keys(f.modules) : [],
        );
        writeFileSync("modules.json", JSON.stringify(ids));
    },
};

export default defineConfig({
    plugins: [penIcons(), moduleList],
    build: {
        // Vite drops every asset of an SSR build without it, Pen Icons' ones included
        ssrEmitAssets: true,
        // Rolldown-based Vite (8+) drops legal comments when minifying unless told to keep them (README); Vite 6
        // ignores this key and keeps them by default
        rolldownOptions: { output: { comments: { legal: true } } },
    },
});
