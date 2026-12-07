// The project's Rspack config, in CommonJS as many projects keep theirs: the production web build. Its `make`
// builds the other configs the scripts use (a Node build, other entries, plugin options, watch mode).
const rspack = require("@rspack/core");
const penIcons = require("pen-icons/rspack");

const make = require("./config.cjs")({
    penIcons,
    cache: (name) => ({ type: "persistent", name }),
    // Rspack's minimizer drops legal comments by default; this keeps them, in main.js.LICENSE.txt as webpack does
    optimization: {
        minimizer: [new rspack.SwcJsMinimizerRspackPlugin({ extractComments: true })],
    },
    tsxRule: {
        test: /\.tsx?$/,
        loader: "builtin:swc-loader",
        options: {
            jsc: {
                parser: { syntax: "typescript", tsx: true },
                transform: { react: { runtime: "automatic" } },
            },
        },
    },
});

module.exports = make();
Object.defineProperty(module.exports, "make", { value: make });
Object.defineProperty(module.exports, "bundler", { value: { name: "rspack", api: rspack } });
