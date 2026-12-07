// Running this project's bundler from scripts: one build, a watch session, and the build's module list.
const { make } = require("./bundler.cjs");
const { name, api } = require("./bundler.cjs").bundler;

/**
 * Every module of a build, once each (a concatenated module's parts, not itself), Pen Icons' virtual ids decoded;
 * `cached` when the persistent cache restored it.
 */
function moduleList(stats) {
    const json = stats.toJson({
        all: false,
        modules: true,
        nestedModules: true,
        cachedModules: true,
        orphanModules: true,
        modulesSpace: Infinity,
        nestedModulesSpace: Infinity,
    });
    const seen = new Map();
    const walk = (modules) => {
        for (const m of modules ?? []) {
            if (m.modules !== undefined && m.modules.length > 0) walk(m.modules);
            else if (typeof m.identifier === "string" && m.identifier !== "") {
                let id = m.identifier;
                try {
                    id = decodeURIComponent(id);
                } catch {}
                if (!seen.has(id)) seen.set(id, { id, cached: m.cached === true });
            }
        }
    };
    walk(json.modules);
    return [...seen.values()];
}

/** The build's errors as text. */
const errorsOf = (stats) =>
    stats
        .toJson({ all: false, errors: true })
        .errors.map((e) => e.message)
        .join("\n");

/** Runs one build of `config`; resolves with its stats (failed builds included). */
function compile(config) {
    return new Promise((resolve, reject) => {
        const compiler = api(config);
        compiler.run((err, stats) => {
            compiler.close((closeErr) => {
                if (err || closeErr) reject(err ?? closeErr);
                else resolve(stats);
            });
        });
    });
}

/** Starts a watch session; `onBuild(stats)` after each build. Resolves with `{ close() }`. */
function watch(config, onBuild, watchOptions = {}) {
    const compiler = api(config);
    const watching = compiler.watch({ aggregateTimeout: 50, ...watchOptions }, (err, stats) => {
        if (err) onBuild(undefined, err);
        else onBuild(stats);
    });
    return {
        close: () => new Promise((resolve) => watching.close(() => resolve())),
    };
}

module.exports = { name, make, compile, watch, moduleList, errorsOf };
