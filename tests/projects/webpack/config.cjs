// The webpack/Rspack config both projects build with: `make(options)` for a production web build into dist/ (the
// default), a Node build into dist-node/, another entry, root or output folder, asset names, plugin options, mode,
// optimization settings or cache (a persistent one, named so that copies of the project never share one).
const path = require("node:path");

module.exports = (bundler) =>
    function make({
        target = "web",
        entry = "./src/main.mjs",
        root = __dirname,
        outDir,
        mode = "production",
        plugin = {},
        cache = true,
        cacheName = `${target}-${mode}`,
        clean = false,
        assetModuleFilename,
        optimization,
    } = {}) {
        return {
            name: target,
            context: root,
            mode,
            target,
            entry: { main: entry },
            output: {
                path: path.resolve(root, outDir ?? (target === "node" ? "dist-node" : "dist")),
                filename: "[name].js",
                clean,
                ...(assetModuleFilename === undefined ? {} : { assetModuleFilename }),
                // the Node build's URLs are relative to its output folder
                ...(target === "node" ? { publicPath: "" } : {}),
            },
            devtool: false,
            cache: cache ? bundler.cache(cacheName) : false,
            resolve: { extensions: [".tsx", ".ts", ".mjs", ".js", ".json"] },
            module: { rules: [bundler.tsxRule] },
            plugins: [bundler.penIcons(plugin)],
            ...(bundler.optimization === undefined && optimization === undefined
                ? {}
                : { optimization: { ...bundler.optimization, ...optimization } }),
            infrastructureLogging: { level: "warn" },
        };
    };
