// The Next test project's config: `withPenIcons` over a function-form config. check.mjs varies it per build through
// the environment: PI_DIST (distDir), PI_NEXT (more Next config, JSON) and PI_OPTIONS (withPenIcons's options, JSON).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withPenIcons } from "pen-icons/next";

const here = fileURLToPath(new URL(".", import.meta.url));
const json = (name) =>
    process.env[name] === undefined ? undefined : JSON.parse(process.env[name]);

/** Writes each webpack compiler's module ids to pi-modules/<distDir>-<compiler>.json: the build's module list. */
class ModuleList {
    constructor(dist) {
        this.dist = dist;
    }
    apply(compiler) {
        compiler.hooks.done.tap("module-list", (stats) => {
            const json = stats.toJson({
                all: false,
                modules: true,
                nestedModules: true,
                orphanModules: true,
                modulesSpace: Infinity,
                nestedModulesSpace: Infinity,
            });
            const ids = new Set();
            const walk = (modules) => {
                for (const m of modules ?? []) {
                    if (m.modules !== undefined && m.modules.length > 0) walk(m.modules);
                    else if (typeof m.identifier === "string") {
                        let id = m.identifier;
                        try {
                            id = decodeURIComponent(id);
                        } catch {}
                        ids.add(id);
                    }
                }
            };
            walk(json.modules);
            mkdirSync(join(here, "pi-modules"), { recursive: true });
            writeFileSync(
                join(here, "pi-modules", `${this.dist.replaceAll("/", "_")}-${compiler.name}.json`),
                JSON.stringify([...ids]),
            );
        });
    }
}

export default withPenIcons(
    async () => {
        const distDir = process.env.PI_DIST ?? ".next";
        return {
            distDir,
            ...json("PI_NEXT"),
            experimental: {
                webpackBuildWorker: true,
                // Next's minifiers drop /*! licence comments: the server output keeps them without minification
                // (and, under Turbopack, without scope hoisting)
                serverMinification: false,
                turbopackMinify: { server: false },
                turbopackScopeHoisting: false,
            },
            webpack(config) {
                config.plugins.push(new ModuleList(distDir));
                return config;
            },
            compiler: {
                // a user's own hook, which Pen Icons' notice hook runs after
                async runAfterProductionCompile({ distDir: dir }) {
                    writeFileSync(join(here, "pi-user-hook.txt"), dir);
                },
            },
        };
    },
    json("PI_OPTIONS") ?? {},
);
